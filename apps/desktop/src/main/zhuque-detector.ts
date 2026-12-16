import { BrowserWindow, WebContentsView, shell, type Rectangle } from "electron";
import { IPC_CHANNELS, type DshUiOpenResult, type ZhuqueReadResult } from "@mochen/contracts";
import { handleTrusted } from "./ipc-guard.js";
import { isZhuqueNavigationAllowed, ZHUQUE_DETECTOR_URL } from "./zhuque-navigation.js";
import { ZHUQUE_PROBE_SCRIPT, zhuqueReadResultOf } from "./zhuque-read.js";
import { rememberZhuqueReading } from "./zhuque-reading.js";
import { installRemoteWindowGuards } from "./window-guards.js";

/**
 * 内置的朱雀 AI 文本检测（2026-12-13 首版为独立窗；2026-12-16 改为嵌在主窗口里）。
 *
 * 【用户要什么】查正文的「AI 味」时不想再切浏览器，也不想另开一扇窗：点左栏
 * 「扩展 · AI 味检测」，朱雀那一页直接长在主窗口的面板里，测完关掉就回到稿子上。
 *
 * 【为什么现在是 `WebContentsView`，不是 `<iframe>` / `<webview>`】
 * 那一页是腾讯的远程站点（要扫码登录、会跳自己的域名）。iframe 载不进来（对方带
 * X-Frame-Options），本仓的 `webviewTag` 又是关着的。`WebContentsView` 挂在主窗口的
 * `contentView` 下，是主窗口里的一块原生视图——与 DSH 界面内嵌（`dsh-ui-view.ts`）同一套。
 * 位置由渲染层量出来（`getBoundingClientRect`）报给主进程，主进程按窗口内容区夹一遍再摆。
 *
 * 【这页的安全口径（与独立窗时代一致）】
 * - `nodeIntegration: false` + `contextIsolation: true` + `sandbox: true`，且**不给 preload**：
 *   远程页面拿不到 `window.mochen`，也进不了 IPC 来源白名单；
 * - 独立分区 `persist:zhuque`：登录态自己留，不污染主窗口的 session（权限拒绝也只作用在这页）；
 * - 导航闸收口在 `window-guards.ts`：`setWindowOpenHandler` 一律 deny，同域跳转在本视图消化，
 *   站外 http/https 交给系统浏览器，其余协议直接丢弃；`will-navigate` 走 `isZhuqueNavigationAllowed`；
 * - 权限请求（摄像头/麦克风/通知/剪贴板读）一律拒——检测工具要这些没有正当理由。
 *
 * 【为什么不收 URL】地址写死在 `zhuque-navigation.ts`（`zhuque:ui-open` 只收一块矩形），
 * 与 `dsh-ui-view.ts` 同一口径：渲染层只递「摆在哪」，地址一个字都递不进来。
 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/** 这块区域至少这么大才值得摆出来：再小连检测页的输入框都放不下。 */
const MIN_SIDE = 120;

/** 独立分区：朱雀的登录态自己留，不污染主窗口的 session。 */
const PARTITION = "persist:zhuque";

let view: WebContentsView | null = null;
let parent: BrowserWindow | null = null;
/** 最近一次摆好的位置：窗口缩放时先用它夹一遍，等渲染层重报再精确对齐。 */
let lastRect: Rectangle | null = null;

/**
 * 渲染层量出来的矩形 → 窗口内容区里的一块矩形。
 *
 * 不是数字、或小到没意义时给 `null`（那时宁可不动，也不摆一块 1×1 的残片）。
 * 越界只夹不扩：渲染层量的是 DOM，窗口这一侧才是真的边界。
 */
function fit(raw: unknown, win: BrowserWindow): Rectangle | null {
  const box = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const value = (input: unknown): number =>
    typeof input === "number" && Number.isFinite(input) ? Math.round(input) : Number.NaN;
  const x = value(box.x);
  const y = value(box.y);
  const width = value(box.width);
  const height = value(box.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return null;
  }
  if (width < MIN_SIDE || height < MIN_SIDE) return null;
  const size = win.getContentSize();
  const winWidth = size[0] ?? 0;
  const winHeight = size[1] ?? 0;
  const left = Math.min(Math.max(x, 0), Math.max(winWidth - MIN_SIDE, 0));
  const top = Math.min(Math.max(y, 0), Math.max(winHeight - MIN_SIDE, 0));
  return {
    x: left,
    y: top,
    width: Math.min(width, winWidth - left),
    height: Math.min(height, winHeight - top)
  };
}

/** 收掉视图（幂等）。窗口先一步销毁时那两下都成了空操作，不会抛。 */
function destroy(): void {
  const current = view;
  view = null;
  lastRect = null;
  if (current === null) return;
  const owner = parent;
  if (owner !== null && !owner.isDestroyed()) owner.contentView.removeChildView(current);
  try {
    current.webContents.close();
  } catch {
    /* 已经关掉了：没有副作用。 */
  }
}

/** 造（或复用）视图，并把它挂到主窗口的 contentView 上。首次创建时载入检测页。 */
function ensureView(win: BrowserWindow): WebContentsView {
  const existing = view;
  if (existing !== null && !existing.webContents.isDestroyed()) return existing;
  const created = new WebContentsView({
    webPreferences: {
      // 远程页面：**不配 preload**、不开 node、开沙箱，它拿不到 window.mochen。
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: PARTITION
    }
  });
  created.setBackgroundColor("#ffffff");
  win.contentView.addChildView(created);
  // 导航闸只许有一处（`ipc-guard-coverage.test.ts` 钉着）：动作与 DSH 内嵌视图同款，
  // 判据是朱雀那一页自己的域名白名单（tencent.com / qq.com）。
  installRemoteWindowGuards(
    {
      onWillNavigate: (handler) => created.webContents.on("will-navigate", handler),
      setWindowOpenHandler: (handler) => created.webContents.setWindowOpenHandler(handler),
      openExternal: (url) => {
        void shell.openExternal(url);
      },
      loadInWindow: (url) => {
        void created.webContents.loadURL(url);
      }
    },
    isZhuqueNavigationAllowed
  );
  created.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  created.webContents.on("did-fail-load", (_event, code, description, url) => {
    console.error(`[朱雀] 检测页没载入（${String(code)} ${description}）：${url}`);
  });
  void created.webContents.loadURL(ZHUQUE_DETECTOR_URL).catch((error: unknown) => {
    console.error(`[朱雀] 检测页没打开：${error instanceof Error ? error.message : String(error)}`);
  });
  view = created;
  return created;
}

/**
 * 四条通道：打开（带矩形）/ 挪位置（带矩形）/ 收起（无参）/ 读检测结果（无参）。只注册这几条，不碰任何 store。
 *
 * 为什么 open 直接返回回执：检测页在主进程里就能 loadURL（不像 DSH 界面要等内核起 web 服务），
 * 所以「已摆好」当场可知；载入失败另有 `did-fail-load` 日志，不假装成功。
 *
 * 为什么读检测结果在主进程：检测页是远程页面、不给 preload，渲染层读不到它；只有主进程能
 * 在视图里执行定死的只读探测脚本（`zhuque-read.ts`），把结果洗干净再递回渲染层。
 */
export function installZhuqueDetectorIpc(handle: Handler, win: BrowserWindow): void {
  parent = win;
  // 窗口关掉 / 页面整页重载（HMR、崩溃后自动重载）之后，DOM 里那块面板已经没了：
  // 视图不能自己继续飘在界面上，跟着收掉。
  win.on("closed", () => destroy());
  win.webContents.on("did-navigate", () => destroy());
  win.on("resize", () => {
    const current = view;
    const rect = lastRect;
    if (current === null || rect === null) return;
    const box = fit(rect, win);
    if (box !== null) current.setBounds(box);
  });

  handleTrusted(
    handle,
    IPC_CHANNELS.zhuqueUiOpen,
    async (_event, raw): Promise<DshUiOpenResult> => {
      const box = fit(raw, win);
      if (box === null) {
        return { ok: false, message: "那块区域还没排出来：先把面板打开，稍等一下再点一次。" };
      }
      const target = ensureView(win);
      target.setBounds(box);
      lastRect = box;
      return { ok: true, message: "" };
    }
  );

  handleTrusted(handle, IPC_CHANNELS.zhuqueUiMove, async (_event, raw): Promise<void> => {
    const current = view;
    if (current === null) return;
    const box = fit(raw, win);
    if (box === null) return;
    lastRect = box;
    current.setBounds(box);
  });

  handleTrusted(handle, IPC_CHANNELS.zhuqueUiClose, async (): Promise<void> => {
    destroy();
  });

  handleTrusted(handle, IPC_CHANNELS.zhuqueUiRead, async (): Promise<ZhuqueReadResult> => {
    const current = view;
    if (current === null || current.webContents.isDestroyed()) {
      return { ok: false, message: "检测页还没打开：先把面板打开，再读检测结果。", report: null };
    }
    try {
      const raw: unknown = await current.webContents.executeJavaScript(ZHUQUE_PROBE_SCRIPT);
      const result = zhuqueReadResultOf(raw);
      // 可用的读数留给对话：面板收起后系统提示仍能读到这份结果（示例文本 / 没测完的不收，
      // 按书根分账住在 zhuque-reading.ts）。
      if (result.ok && result.report !== null) {
        rememberZhuqueReading(result.report, new Date().toISOString());
      }
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ok: false, message: `没读出朱雀检测结果：${reason}`, report: null };
    }
  });
}

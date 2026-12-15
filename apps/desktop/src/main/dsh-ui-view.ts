/**
 * DSH 界面在主窗口里的那一块（2026-12-14）。
 *
 * 【用户要什么】DSH 插件的前端半身（滑条、挂饰那一类）直接出现在「墨宸 AI」的窗口里，
 * 不另开窗口、也不用切到 DSH 去。插件页里点「打开 DSH 界面」，这块内容就长在页面上。
 *
 * 【为什么是 `WebContentsView` 而不是 iframe】
 * DSH 的页面用 `SameSite=Strict` 的会话 cookie 认人。iframe 从 `file://`（打包版）或
 * `localhost`（开发态）去嵌 `127.0.0.1` 是跨站上下文，cookie 既写不进也不随请求带上，
 * 载进去只会是一页 401。`WebContentsView` 是顶层导航，cookie 与普通浏览一致；
 * 它挂在主窗口的 `contentView` 下，所以位置在主窗口里面，不是第二扇窗。
 *
 * 【位置谁定】视图浮在页面之上、不参与 CSS 布局，所以由渲染层量出那块区域的矩形
 * （`getBoundingClientRect`）报过来，主进程按窗口内容区夹一遍再摆——那条通道收不了 URL，
 * 地址是主进程从内核里取的（带一次性 token）。
 *
 * 【安全口径】与朱雀窗同一档：不给 preload、`nodeIntegration:false`、`sandbox:true`，
 * 独立分区 `persist:dsh-ui`（cookie/本地存储自己留）；导航只许停在 `loadURL` 那一次的源上，
 * 站外 http/https 交给系统浏览器，权限请求一律拒。这页拿不到 `window.mochen`，进不了 IPC。
 */
import { BrowserWindow, WebContentsView, shell, type Rectangle } from "electron";
import { IPC_CHANNELS, type DshUiOpenResult } from "@mochen/contracts";
import type { DshHost } from "@mochen/dsh-host";
import { handleTrusted } from "./ipc-guard.js";
import { installRemoteWindowGuards } from "./window-guards.js";

/** 与 `dsh-plugin-ipc.ts` 同款：只用来登记通道，不直接依赖 electron 之外的东西。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/** 这块区域至少这么大才值得摆出来：再小连 DSH 的侧栏都放不下。 */
const MIN_SIDE = 120;

/** 独立分区：DSH 那一页的 cookie 与本地存储自己留，不污染主窗口的 session。 */
const PARTITION = "persist:dsh-ui";

let view: WebContentsView | null = null;
let parent: BrowserWindow | null = null;
/** 最近一次摆好的位置：窗口缩放时先用它夹一遍，等渲染层重报再精确对齐。 */
let lastRect: Rectangle | null = null;
/** 这一轮视图允许停在哪一个源上（`loadURL` 之前定下来，导航闸只认它）。 */
let allowedOrigin = "";

function safeOriginOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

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
  allowedOrigin = "";
  if (current === null) return;
  const owner = parent;
  if (owner !== null && !owner.isDestroyed()) owner.contentView.removeChildView(current);
  try {
    current.webContents.close();
  } catch {
    /* 已经关掉了：没有副作用。 */
  }
}

/**
 * 收起内嵌视图（幂等）。给「免费模型」开关关掉内核时用：那棵树停了，这页也连不回去了。
 */
export function closeDshUiView(): void {
  destroy();
}

/** 造（或复用）视图，并把它挂到主窗口的 contentView 上。 */
function ensureView(win: BrowserWindow): WebContentsView {
  const existing = view;
  if (existing !== null && !existing.webContents.isDestroyed()) return existing;
  const created = new WebContentsView({
    webPreferences: {
      // 本机 HTTP 页面：不给 preload、不开 node、开沙箱——它拿不到 window.mochen。
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: PARTITION
    }
  });
  created.setBackgroundColor("#ffffff");
  win.contentView.addChildView(created);
  // 导航闸只许有一处（`ipc-guard-coverage.test.ts` 钉着）：动作与朱雀窗同款，
  // 判据换成「只停在这一轮的那个源上」。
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
    (url) => allowedOrigin !== "" && safeOriginOf(url) === allowedOrigin
  );
  created.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  created.webContents.on("did-fail-load", (_event, code, description, url) => {
    console.error(`[DSH] 界面没载入（${String(code)} ${description}）：${url}`);
  });
  view = created;
  return created;
}

/**
 * 三条通道：打开（带矩形）/ 挪位置（带矩形）/ 收起（无参）。
 *
 * 【为什么打开是异步的】地址要等内核的 web 服务 listen 完、connection 服务挂上才拿得到
 * （`host.webUrl()` 会轮询等）；拿不到就回一句中文，不摆一块空白的白板。
 */
export function installDshUiIpc(handle: Handler, win: BrowserWindow, host: DshHost | null): void {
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

  handleTrusted(handle, IPC_CHANNELS.dshUiOpen, async (_event, raw): Promise<DshUiOpenResult> => {
    const box = fit(raw, win);
    if (box === null)
      return { ok: false, message: "那块区域还没排出来：先把插件页打开，再点一次。" };
    if (host === null) {
      return { ok: false, message: "DSH 内核没装配起来（原因见日志里 [DSH] 那几行）。" };
    }
    // 内核可能被「免费模型」开关关着：DSH 界面本来就要用这棵树，按需拉起来（已起时是空操作）。
    await host.start();
    const url = await host.webUrl();
    if (url === null) {
      return {
        ok: false,
        message: "DSH 的 web 界面还没起来：内核还在启动，或 profile 里缺 web 这一层。稍等再点。"
      };
    }
    const origin = safeOriginOf(url);
    // 内核重启会换端口：旧视图的导航闸认的是旧源，留着一页连不回去的界面没有意义。
    if (origin !== allowedOrigin) destroy();
    allowedOrigin = origin;
    const target = ensureView(win);
    target.setBounds(box);
    lastRect = box;
    target.webContents.loadURL(url).catch((error: unknown) => {
      console.error(`[DSH] 界面没打开：${error instanceof Error ? error.message : String(error)}`);
    });
    return { ok: true, message: "" };
  });

  handleTrusted(handle, IPC_CHANNELS.dshUiMove, async (_event, raw): Promise<void> => {
    const current = view;
    if (current === null) return;
    const box = fit(raw, win);
    if (box === null) return;
    lastRect = box;
    current.setBounds(box);
  });

  handleTrusted(handle, IPC_CHANNELS.dshUiClose, async (): Promise<void> => {
    destroy();
  });
}

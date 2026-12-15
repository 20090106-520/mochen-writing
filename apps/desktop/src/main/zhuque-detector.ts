import { BrowserWindow, shell } from "electron";
import { IPC_CHANNELS } from "@mochen/contracts";
import { handleTrusted } from "./ipc-guard.js";
import { isZhuqueNavigationAllowed, ZHUQUE_DETECTOR_URL } from "./zhuque-navigation.js";
import { installRemoteWindowGuards } from "./window-guards.js";

/**
 * 内置的朱雀 AI 文本检测窗口（2026-12-13，用户要求）。
 *
 * 【用户要什么】查正文的「AI 味」时不想再切浏览器：点左栏「扩展 · AI 味检测」，
 * 朱雀那一页直接在软件里打开，测完关掉就回到稿子上。
 *
 * 【为什么是一扇独立的 BrowserWindow，不是主界面里的一格】
 * 那一页是腾讯的远程站点（要扫码登录、会跳自己的域名）：
 * - 塞进主界面只能走 `<webview>`（本仓 `webviewTag` 是关的，开了等于把整个 Chromium 的
 *   嵌入能力交回渲染层）或 iframe（对方带 X-Frame-Options，根本载不进来）；
 * - 开一扇**不带 preload** 的窗，远程页面拿不到 `window.mochen`，也进不了 IPC 来源白名单，
 *   边界比「在主界面里给它让一块地」干净得多。
 *
 * 【这扇窗的安全口径】
 * - `nodeIntegration: false` + `contextIsolation: true` + `sandbox: true`，且**不给 preload**；
 * - 独立分区 `persist:zhuque`：登录态自己留，不污染主窗口的 session（也让权限拒绝只作用在这扇窗）；
 * - `setWindowOpenHandler` 一律 deny：同域跳转在本窗内消化，站外 http/https 交给系统浏览器，
 *   其余协议（file/javascript/data）直接丢弃；
 * - `will-navigate` 同一条域名白名单，挡掉远程页面把窗口导航去别处；
 * - 权限请求（摄像头/麦克风/通知/剪贴板读）一律拒——检测工具要这些没有正当理由。
 *
 * 【为什么不收 URL】地址写死在 `zhuque-navigation.ts`（`app:open-zhuque-detector` 零参数），
 * 渲染层只递「打开」这一个动作，与密钥页 `app:open-external` 同一口径：
 * 能递 URL 的通道本仓只留 `app:open-web-source` 一条，不为这扇窗再开第二条。
 *
 * 【白名单为什么是 tencent.com / qq.com】检测页本体在 matrix.tencent.com，
 * 扫码登录与静态资源会走 qq.com 一系的域名。站外链接不留在窗里，转给系统浏览器——
 * 这扇窗的职责只有「测这一页」，不是第二个浏览器。判据住在 `zhuque-navigation.ts`（纯函数，可测）。
 */

/** 同一时刻只留一扇：再点一次就是把已有那扇叫到前面。 */
let current: BrowserWindow | null = null;

/** 打开（或前置）朱雀检测窗。返回 true 表示窗口已就绪。 */
export function openZhuqueWindow(parent: BrowserWindow | null): boolean {
  if (current !== null && !current.isDestroyed()) {
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
    return true;
  }

  const win = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 860,
    minHeight: 600,
    ...(parent === null ? {} : { parent }),
    title: "朱雀 AI 文本检测",
    autoHideMenuBar: true,
    show: false,
    backgroundColor: "#ffffff",
    webPreferences: {
      // 远程页面：**不配 preload**、不开 node、开沙箱，它拿不到 window.mochen。
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // 独立分区：登录态自己留，权限拒绝也只作用在这扇窗上。
      partition: "persist:zhuque"
    }
  });
  win.once("ready-to-show", () => win.show());

  const contents = win.webContents;
  // 导航闸与「新窗口一律 deny」收口在 window-guards.ts（全仓只许一处 preventDefault）；
  // 这里只递「哪些地址算这扇窗自己人」这一条判据。
  installRemoteWindowGuards(
    {
      onWillNavigate: (handler) => contents.on("will-navigate", handler),
      setWindowOpenHandler: (handler) => contents.setWindowOpenHandler(handler),
      openExternal: (url) => {
        void shell.openExternal(url);
      },
      loadInWindow: (url) => {
        void contents.loadURL(url);
      }
    },
    isZhuqueNavigationAllowed
  );
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });

  void contents.loadURL(ZHUQUE_DETECTOR_URL);

  current = win;
  win.on("closed", () => {
    if (current === win) current = null;
  });
  return true;
}

/** 只注册这一条通道；它不碰任何 store，纯粹是开窗动作。 */
export function installZhuqueDetectorIpc(
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void,
  parent: BrowserWindow
): void {
  handleTrusted(handle, IPC_CHANNELS.appOpenZhuqueDetector, async () => openZhuqueWindow(parent));
}

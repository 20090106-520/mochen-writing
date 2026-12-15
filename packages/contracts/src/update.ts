/**
 * 应用更新两条通道的返回（2026-10-10 检查；2026-12-12 补「下载并安装」）。
 *
 * 为什么单独住一份：ipc.ts 那张契约总表贴着 800 行硬预算，而这两个形状只与「关于」页那颗
 * 按钮有关，与别的通道不共享任何字段——与 `trash-deny.ts` 从 ipc-guard.ts 拆出同一条理由。
 */

/**
 * app:update-check 的返回（2026-10-10）。逐档如实分报，不压成布尔：
 * - `dev`：开发版不检查；
 * - `disabled`：没配更新源（常态，不是故障）；
 * - `up-to-date` / `available`：远端 latest 与当前版本比对的结果；
 * - `error`：网络/解析失败，`note` 带一句能照着做的中文。
 * 检查这一条只「说」不下载：真下载与安装走 `app:update-install`（同日补的那条），
 * 点不点那颗按钮是用户的决定。
 */
export interface UpdateCheckResult {
  status: "dev" | "disabled" | "up-to-date" | "available" | "error";
  version: string;
  latestVersion: string | null;
  note: string;
}

/**
 * app:update-install 的返回（2026-12-12）。与上面那条的分工：
 * 检查只「说」，这条才真的把安装包拉下来——`downloaded` 之后主进程直接走正常退出路径，
 * 装的动作由 electron-updater 的退出钩子在进程结束之后接手（先落盘、再换文件）。
 * - `dev` / `disabled` / `up-to-date` / `error`：同 UpdateCheckResult，一字不改地报；
 * - `downloaded`：新版本已下完，正在退出安装。
 */
export interface UpdateInstallResult {
  status: "dev" | "disabled" | "up-to-date" | "downloaded" | "error";
  version: string;
  latestVersion: string | null;
  note: string;
}

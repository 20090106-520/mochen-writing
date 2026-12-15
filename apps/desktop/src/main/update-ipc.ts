import { IPC_CHANNELS } from "@mochen/contracts";
import { handleTrusted } from "./ipc-guard.js";
import {
  createAutoUpdateService,
  type AutoUpdateService,
  type UpdaterLike
} from "./auto-update.js";

/**
 * 更新两条通道的装配（2026-12-12，为行数预算从 main/index.ts 拆出）。
 *
 * 分工：判定、文案、下载顺序全在 `auto-update.ts`；这里只把两条通道接上，
 * 并回答「下载完之后谁去退出」——那个动作要碰 Electron（`app.quit()`），
 * 所以由装配层以 `requestQuit` 递进来，本文件不 import electron。
 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

export interface UpdateIpcDeps {
  handle: Handler;
  /** electron-updater 真身的适配件（`app/index.ts` 里那份 `UpdaterLike`）。 */
  updater: UpdaterLike;
  isPackaged: boolean;
  /** 更新源（放 latest.yml 的目录）；空串表示不查（`check()` 会回 disabled）。 */
  feedUrl: string;
  log: (line: string) => void;
  /**
   * 下载完成后的退出动作。真身是 `app.quit()`（装配层延几百毫秒再调：让上面那条回话先落到
   * 渲染层，画面能显示「正在退出安装」）。走的是正常退出路径——窗口 close / before-quit 的
   * 落盘握手照跑，装的动作由 electron-updater 的退出钩子在进程结束之后接手。
   */
  requestQuit: () => void;
}

/** 装上两条通道，并把 service 交回装配层（启动自检要用同一个实例）。 */
export function registerUpdateIpc(deps: UpdateIpcDeps): AutoUpdateService {
  const service = createAutoUpdateService({
    updater: deps.updater,
    isPackaged: deps.isPackaged,
    feedUrl: deps.feedUrl,
    autoDownload: false,
    log: deps.log
  });
  handleTrusted(deps.handle, IPC_CHANNELS.updateCheck, () => service.check());
  handleTrusted(deps.handle, IPC_CHANNELS.updateInstall, async () => {
    const result = await service.install();
    if (result.status === "downloaded") deps.requestQuit();
    return result;
  });
  return service;
}

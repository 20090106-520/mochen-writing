import path from "node:path";
import { ipcMain, nativeImage, type BrowserWindow } from "electron";
import { fileDialogFor } from "./file-dialog.js";
import { createWallpaperService, registerWallpaperIpc } from "./wallpaper-service.js";

/**
 * 壁纸三条通道的装配（2026-12-14）。
 *
 * 【为什么单开一份，而不是写在 index.ts 里】
 * 装配层贴着 800 行预算，而这里没有一件是"判据"：目录拼法、弹框适配、解码器接线，
 * 全是把 Electron 的三个对象接到已经写完且已单测过的 `wallpaper-service` 上。
 * 搬出来之后 `index.ts` 只剩一次调用（同一种合并的先例见 `wireSkillFiles` / `registerUpdateIpc`）。
 *
 * 【它与 skill-file-wiring.ts 的一个差别：这一份顶层 import 了 electron】
 * 那一份被用例直接 import（它是"读 / 列 / 拼"的真身），所以只收窄接口、让装配层把 electron 递进来。
 * 这里没有可测的逻辑——判据全在 `wallpaper-service.ts`（那一份收的就是窄接口，已有 15 条用例）。
 * 于是这里可以直接拿 electron，把"怎么把窗口接到弹框上"这类只有装配层才知道的事一次写完。
 *
 * 【落点】`<应用数据目录>/wallpaper/`，不在书里：
 * 壁纸与"当前打开哪本书"无关，换书不该换壁纸，它也不进任何备份包。
 */
export function wireWallpaper(win: BrowserWindow, activeDir: string): void {
  const service = createWallpaperService({
    dir: () => path.join(activeDir, "wallpaper"),
    // 选图框的适配与「上传到素材库」共用同一份（file-dialog.ts）——同一件事不抄两遍。
    dialog: fileDialogFor(win),
    // 解码用 Electron 自带的 nativeImage：它认 png / jpg / webp / bmp，且能直接 toJPEG。
    // 引一个图像库只为这件事，不值当（多一个原生依赖就多一份打包与签名风险）。
    imageFrom: (filePath) => nativeImage.createFromPath(filePath)
  });
  registerWallpaperIpc((channel, fn) => ipcMain.handle(channel, fn), service);
}

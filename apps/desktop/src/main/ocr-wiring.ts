import { ipcMain, type BrowserWindow } from "electron";
import { fileDialogFor } from "./file-dialog.js";
import { createOcrService, registerOcrIpc } from "./ocr-service.js";
import { runWindowsOcr } from "./winrt-ocr.js";

/**
 * 参考图 OCR 通道的装配（2026-12-15）。
 *
 * 与 `wallpaper-wiring.ts` 同一种合并：这里没有判据，只是把 Electron 的弹框适配、
 * Windows OCR 真引擎接到已经单测过的 `ocr-service` 上；`index.ts` 只留一次调用。
 */
export function wireOcr(win: BrowserWindow): void {
  const service = createOcrService({
    // 选图框适配与「上传素材」「选壁纸」共用同一份（file-dialog.ts）。
    dialog: fileDialogFor(win),
    run: (imagePath) => runWindowsOcr(imagePath)
  });
  registerOcrIpc((channel, fn) => ipcMain.handle(channel, fn), service);
}

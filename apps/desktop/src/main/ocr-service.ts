/**
 * 参考图 OCR 服务（2026-12-15）。一条通道，**没有参数**。
 *
 * 【为什么选图与识别都在主进程】与 `wallpaper-service` / `material-upload` 同一条规矩：
 * 渲染层连一个路径都递不进来，也就不存在「让页面指一个磁盘任意位置的文件去读」这条路。
 * 选图框由主进程弹，用户点出来的那一个路径只在这里出现一次。
 *
 * 【为什么 OCR 引擎是可注入的】真引擎要调 Windows 自带的 `Windows.Media.Ocr`（经 `winrt-ocr.ts`），
 * 那一步在单测里跑不起来；判据（扩展名、大小、截断、空结果、引擎不可用要说清）全在这一份里，
 * 注入一个假的 `run` 就能把每条岔路都验一遍——与 `wallpaper-service` 注入假解码器同源。
 */
import { stat } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  OCR_MAX_SOURCE_BYTES,
  OCR_SOURCE_EXTS,
  clipOcrText,
  ocrRejectMessage,
  ocrSourceAccepted,
  type OcrPickResult
} from "@mochen/contracts";
import { handleTrusted, type IpcRegistrar } from "./ipc-guard.js";

export interface OcrDialogLike {
  showOpenDialog(options: {
    title: string;
    filters?: { name: string; extensions: string[] }[];
    properties: string[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

/** 识别器交回来的三种结局：认出来了 / 系统没引擎 / 跑出错。 */
export type OcrRunOutcome =
  | { ok: true; text: string; engine: string }
  | { ok: false; code: "unavailable" | "failed"; message: string };

export interface OcrServiceDeps {
  dialog: OcrDialogLike;
  /** 真引擎传 `runWindowsOcr`；单测传假的。 */
  run: (imagePath: string) => Promise<OcrRunOutcome>;
  /** 文件大小；不传就用 `fs.stat`。 */
  sizeOf?: (filePath: string) => Promise<number>;
}

export interface OcrService {
  pick(): Promise<OcrPickResult>;
}

async function defaultSizeOf(filePath: string): Promise<number> {
  return (await stat(filePath)).size;
}

export function createOcrService(deps: OcrServiceDeps): OcrService {
  const sizeOf = deps.sizeOf ?? defaultSizeOf;
  return {
    async pick(): Promise<OcrPickResult> {
      const picked = await deps.dialog.showOpenDialog({
        title: "选一张参考图",
        filters: [{ name: "图片", extensions: [...OCR_SOURCE_EXTS] }],
        properties: ["openFile"]
      });
      if (picked.canceled || picked.filePaths.length === 0) return { status: "canceled" };
      const filePath = picked.filePaths[0]!;
      const sourceName = path.basename(filePath);
      if (!ocrSourceAccepted(sourceName)) {
        return {
          status: "rejected",
          reason: "unsupported",
          message: ocrRejectMessage("unsupported")
        };
      }
      let bytes: number;
      try {
        bytes = await sizeOf(filePath);
      } catch {
        return {
          status: "rejected",
          reason: "unreadable",
          message: ocrRejectMessage("unreadable")
        };
      }
      if (bytes <= 0) {
        return {
          status: "rejected",
          reason: "unreadable",
          message: ocrRejectMessage("unreadable")
        };
      }
      if (bytes > OCR_MAX_SOURCE_BYTES) {
        return {
          status: "rejected",
          reason: "too-large",
          message: ocrRejectMessage("too-large")
        };
      }
      let outcome: OcrRunOutcome;
      try {
        outcome = await deps.run(filePath);
      } catch (err) {
        outcome = {
          ok: false,
          code: "failed",
          message: err instanceof Error && err.message !== "" ? err.message : String(err)
        };
      }
      if (!outcome.ok) {
        return {
          status: "rejected",
          reason: outcome.code,
          message: ocrRejectMessage(outcome.code, outcome.message)
        };
      }
      const clipped = clipOcrText(outcome.text);
      if (clipped.text.trim() === "") {
        return { status: "rejected", reason: "empty", message: ocrRejectMessage("empty") };
      }
      return {
        status: "ok",
        text: clipped.text,
        lineCount: clipped.lineCount,
        truncated: clipped.truncated,
        sourceName,
        engine: outcome.engine
      };
    }
  };
}

export function registerOcrIpc(register: IpcRegistrar, service: OcrService): void {
  // 只有一条、无参：选图框、读图与识别都在主进程。
  handleTrusted(register, IPC_CHANNELS.imageOcrPick, () => service.pick());
}

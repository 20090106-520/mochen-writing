import { describe, expect, it, vi } from "vitest";
import {
  IPC_CHANNELS,
  OCR_MAX_LINES,
  OCR_MAX_SOURCE_BYTES,
  ocrRejectMessage
} from "@mochen/contracts";
import {
  createOcrService,
  registerOcrIpc,
  type OcrDialogLike,
  type OcrRunOutcome
} from "./ocr-service.js";

/** 参考图 OCR 服务用例（2026-12-15）：真鉴权与真文件大小判定，弹框与识别器是假的。 */

function dialogPicking(filePaths: string[], canceled = false): OcrDialogLike {
  return { showOpenDialog: async () => ({ canceled, filePaths }) };
}

const OK_RUN = async (): Promise<OcrRunOutcome> => ({
  ok: true,
  text: "林 青\n码 头 旧 仓 库",
  engine: "Windows.Media.Ocr · zh-Hans-CN"
});

describe("取消与拒绝：每种没成都得说得出口", () => {
  it("用户关掉选图框 → canceled，识别器一次都不叫", async () => {
    const run = vi.fn(OK_RUN);
    const service = createOcrService({ dialog: dialogPicking([], true), run });
    await expect(service.pick()).resolves.toEqual({ status: "canceled" });
    expect(run).not.toHaveBeenCalled();
  });

  it("扩展名不在名单里 → unsupported，且不去碰文件", async () => {
    const run = vi.fn(OK_RUN);
    const sizeOf = vi.fn(async () => 100);
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/notes.docx"]),
      run,
      sizeOf
    });
    const result = await service.pick();
    expect(result).toEqual({
      status: "rejected",
      reason: "unsupported",
      message: ocrRejectMessage("unsupported")
    });
    expect(run).not.toHaveBeenCalled();
    expect(sizeOf).not.toHaveBeenCalled();
  });

  it("文件读不到或大小为零 → unreadable", async () => {
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/ref.png"]),
      run: OK_RUN,
      sizeOf: async () => Promise.reject(new Error("ENOENT"))
    });
    const result = await service.pick();
    expect(result.status === "rejected" && result.reason).toBe("unreadable");

    const zero = createOcrService({
      dialog: dialogPicking(["/tmp/ref.png"]),
      run: OK_RUN,
      sizeOf: async () => 0
    });
    const zeroResult = await zero.pick();
    expect(zeroResult.status === "rejected" && zeroResult.reason).toBe("unreadable");
  });

  it("超过上限 → too-large，识别器不跑", async () => {
    const run = vi.fn(OK_RUN);
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/big.png"]),
      run,
      sizeOf: async () => OCR_MAX_SOURCE_BYTES + 1
    });
    const result = await service.pick();
    expect(result.status === "rejected" && result.reason).toBe("too-large");
    expect(run).not.toHaveBeenCalled();
  });

  it("系统没 OCR 引擎 → unavailable，理由原样带出来", async () => {
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/ref.jpg"]),
      run: async () => ({
        ok: false,
        code: "unavailable",
        message: "系统没有可用的中文 OCR 语言包"
      }),
      sizeOf: async () => 1024
    });
    const result = await service.pick();
    expect(result).toEqual({
      status: "rejected",
      reason: "unavailable",
      message: ocrRejectMessage("unavailable", "系统没有可用的中文 OCR 语言包")
    });
    expect(result.status === "rejected" && result.message).toContain("贴到下面");
  });

  it("识别器抛错 → failed，报错原文带出来", async () => {
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/ref.jpg"]),
      run: async () => Promise.reject(new Error("boom")),
      sizeOf: async () => 1024
    });
    const result = await service.pick();
    expect(result.status === "rejected" && result.reason).toBe("failed");
    expect(result.status === "rejected" && result.message).toContain("boom");
  });

  it("认出来全是空白 → empty，不能说成功给个空设定", async () => {
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/blank.png"]),
      run: async () => ({ ok: true, text: "  \n\n ", engine: "Windows.Media.Ocr · zh-Hans-CN" }),
      sizeOf: async () => 1024
    });
    const result = await service.pick();
    expect(result.status === "rejected" && result.reason).toBe("empty");
  });
});

describe("成功一路：原文与元信息都交回渲染层", () => {
  it("ok 回传原文、行数、来源文件名与引擎标签", async () => {
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/我的参考图.png"]),
      run: OK_RUN,
      sizeOf: async () => 2048
    });
    const result = await service.pick();
    expect(result).toEqual({
      status: "ok",
      text: "林 青\n码 头 旧 仓 库",
      lineCount: 2,
      truncated: false,
      sourceName: "我的参考图.png",
      engine: "Windows.Media.Ocr · zh-Hans-CN"
    });
  });

  it("行数超过上限时截断并明说 truncated，不悄悄丢尾巴", async () => {
    const lines = Array.from({ length: OCR_MAX_LINES + 25 }, (_, i) => `第${i}行`).join("\n");
    const service = createOcrService({
      dialog: dialogPicking(["/tmp/long.png"]),
      run: async () => ({ ok: true, text: lines, engine: "Windows.Media.Ocr · zh-Hans-CN" }),
      sizeOf: async () => 2048
    });
    const result = await service.pick();
    if (result.status !== "ok") throw new Error("应当成功");
    expect(result.truncated).toBe(true);
    expect(result.lineCount).toBe(OCR_MAX_LINES);
    expect(result.text).not.toContain(`第${OCR_MAX_LINES + 1}行`);
  });
});

describe("注册：只有一条无参通道", () => {
  it("handleTrusted 挂到 ocr:pick，回调就是 service.pick", async () => {
    const registered = new Map<string, (...args: unknown[]) => unknown>();
    const service = createOcrService({
      dialog: dialogPicking([], true),
      run: OK_RUN
    });
    registerOcrIpc((channel, fn) => registered.set(channel, fn), service);
    expect([...registered.keys()]).toEqual([IPC_CHANNELS.imageOcrPick]);
    // 没装来源信任时被来源闸挡下，回话必须是可判别的 `rejected`（面板据此把那句说给用户听）。
    const reply = await Promise.resolve(registered.get(IPC_CHANNELS.imageOcrPick)!(null));
    expect(reply).toMatchObject({ status: "rejected", reason: "failed" });
  });
});

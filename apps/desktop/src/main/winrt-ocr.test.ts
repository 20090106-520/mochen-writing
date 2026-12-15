import { describe, expect, it } from "vitest";
import { encodePowerShell, parseOcrTranscript } from "./winrt-ocr.js";

/** Windows OCR 调用壳的纯逻辑用例（2026-12-15）：编码方向与结果解析，不真起 PowerShell。 */

describe("encodePowerShell：-EncodedCommand 要 UTF-16LE 的 base64", () => {
  it("解回来逐字一致（方向写反会解成乱码）", () => {
    const script = "$x = 1\r\necho $x";
    const encoded = encodePowerShell(script);
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toBe(script);
  });
});

describe("parseOcrTranscript：结果文件的三种结局", () => {
  it("OK: 第一行是引擎标签，其后是原文（CRLF 归一）", () => {
    expect(parseOcrTranscript("OK:Windows.Media.Ocr · zh-Hans-CN\r\n林青\r\n码头")).toEqual({
      ok: true,
      text: "林青\n码头",
      engine: "Windows.Media.Ocr · zh-Hans-CN"
    });
  });

  it("OK: 只有引擎标签没有正文 → 空文本（服务层会判 empty）", () => {
    expect(parseOcrTranscript("OK:Windows.Media.Ocr · zh-Hans-CN\n")).toEqual({
      ok: true,
      text: "",
      engine: "Windows.Media.Ocr · zh-Hans-CN"
    });
  });

  it("NO_OCR_ENGINE / NO_WINRT_BRIDGE 归 unavailable，其它 ERR 归 failed", () => {
    expect(parseOcrTranscript("ERR:NO_OCR_ENGINE")).toEqual({
      ok: false,
      code: "unavailable",
      message: "系统没有可用的中文 OCR 语言包"
    });
    expect(parseOcrTranscript("ERR:NO_WINRT_BRIDGE")).toEqual({
      ok: false,
      code: "unavailable",
      message: "WinRT 运行时没加载起来"
    });
    expect(parseOcrTranscript("ERR:图像太小")).toEqual({
      ok: false,
      code: "failed",
      message: "图像太小"
    });
  });

  it("不认得的回话（或 BOM 后跟 OK:）按情况解析，脏文件归 failed 而不是当成功", () => {
    expect(parseOcrTranscript("\uFEFFOK:engine\n正文")).toEqual({
      ok: true,
      text: "正文",
      engine: "engine"
    });
    expect(parseOcrTranscript("something else")).toEqual({
      ok: false,
      code: "failed",
      message: "识别结果读不出来"
    });
  });
});

import { describe, expect, it } from "vitest";
import { summarizeError } from "./error-summary";

describe("失败条的人话摘要", () => {
  it("普通模型错误收敛成一句带状态码的话", () => {
    expect(summarizeError("模型服务端返回 503：上游繁忙，请稍后再试")).toBe(
      "模型服务暂时不可用（503）"
    );
    expect(summarizeError("模型服务端返回 400：assistant 消息的 tool_calls 形状不对。")).toBe(
      "模型服务暂时不可用（400）"
    );
  });

  it("免费额度用完了：给出恢复时刻与下一步，而不是一段英文原文", () => {
    const iso = "2026-12-17T06:10:10.529Z";
    const at = new Date(iso);
    const clock = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
    expect(
      summarizeError(
        `模型服务端在流里回了错误：the OpenCode free quota window is open on this egress: Free usage limit reached — retry after ${iso}, or switch the lane's exit proxy`
      )
    ).toBe(`免费模型额度用完了：${clock} 后再试，或在模型选择里换一个模型`);
    // 车道锁那一条也带 `it lifts at …`，同样收敛到同一句。
    expect(
      summarizeError(
        `模型服务端在流里回了错误：our free model is holding this lane shut locally: a quota 429 … it lifts at ${iso}; use "解除车道锁定"`
      )
    ).toContain("免费模型额度用完了");
  });

  it("限流但没给恢复时刻：仍给出「稍后再试 / 换模型」的下一步", () => {
    expect(
      summarizeError(
        "模型服务端在流里回了错误：Provider returned error: z-ai/glm-5.3:free is temporarily rate-limited upstream."
      )
    ).toBe("免费模型额度用完了：稍后再试，或在模型选择里换一个模型");
  });

  it("429 也走额度那一句，不把恢复时刻丢掉", () => {
    const iso = "2026-12-17T06:10:10Z";
    const at = new Date(iso);
    const clock = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
    expect(summarizeError(`模型服务端返回 429：retry after ${iso}`)).toBe(
      `免费模型额度用完了：${clock} 后再试，或在模型选择里换一个模型`
    );
  });

  it("非模型错误原样保留，只擦掉 request id 那段噪音", () => {
    expect(summarizeError("无法连接模型服务端：连不上这个 API 地址。")).toBe(
      "无法连接模型服务端：连不上这个 API 地址。"
    );
    expect(summarizeError("连接失败（request id: abc-123）")).toBe("连接失败");
  });
});

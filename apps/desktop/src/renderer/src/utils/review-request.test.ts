import { describe, expect, it } from "vitest";
import { AI_RECHECK_REQUEST, reviewVerdictOf } from "./review-request";

/**
 * 自动修订的停机判据只认独立一行的结论：模型顺口说「通过了」不算，
 * 否则「大部分通过了，但仍需处理两处」会被误判成通过，循环提前收口。
 */
describe("reviewVerdictOf · 自动修订的结论行", () => {
  it("标准两行都认", () => {
    expect(reviewVerdictOf("改动完成。\n结论：通过")).toBe("pass");
    expect(reviewVerdictOf("还剩一处断点。\n结论：仍需处理")).toBe("revise");
  });

  it("全角冒号、粗体、前导空格、句末句号都不挡", () => {
    expect(reviewVerdictOf("**结论：通过**")).toBe("pass");
    expect(reviewVerdictOf("  结论: 仍需处理。")).toBe("revise");
  });

  it("多行结论取最后一行：模型改口后，最后那行才算", () => {
    expect(reviewVerdictOf("结论：仍需处理\n复看后已经补齐。\n结论：通过")).toBe("pass");
  });

  it("混在句子里的「通过」不算", () => {
    expect(reviewVerdictOf("这一章基本通过了，但结论：仍需处理")).toBeNull();
    expect(reviewVerdictOf("整体通过，只有两处小问题。")).toBeNull();
  });

  it("没有结论行返回 null：宁可停下，也不替作者猜", () => {
    expect(reviewVerdictOf("看起来还行，可以把那两处顺一下。")).toBeNull();
    expect(reviewVerdictOf("")).toBeNull();
  });
});

describe("AI_RECHECK_REQUEST · 结论行必须是可解析的固定格式", () => {
  it("指令里点名两种唯一写法，并说明自动修订只认这一行", () => {
    expect(AI_RECHECK_REQUEST).toContain("结论：通过");
    expect(AI_RECHECK_REQUEST).toContain("结论：仍需处理");
    expect(AI_RECHECK_REQUEST).toContain("自动修订只认这一行");
  });
});

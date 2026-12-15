import { describe, expect, it } from "vitest";
import { selfRepeatSentence } from "./prompt-self-repeat.js";

/**
 * 写前提醒的装配（2026-12-05）：短语统计本身在 contracts 测，这里只管
 * 「少于两条不注入、两条以上写成一句提醒」。
 */
function assembled(chapters: string[], active = "") {
  const items = chapters.map((text, index) => ({
    kind: "chapter" as const,
    relPath: `chapters/0${index + 1}.md`,
    title: `第${index + 1}章`,
    text,
    chars: text.length,
    active: false
  }));
  if (active !== "") {
    items.push({
      kind: "chapter" as const,
      relPath: "chapters/99.md",
      title: "草稿",
      text: active,
      chars: active.length,
      active: true
    });
  }
  const chars = items.reduce((sum, item) => sum + item.chars, 0);
  return { items, chars, approxTokens: chars };
}

describe("selfRepeatSentence", () => {
  it("少于两条不注入；两条以上写成一句提醒", () => {
    const one = selfRepeatSentence(assembled(["风从北边来。风从北边来。", "风从北边来。"]));
    expect(one).toBe("");
    const text = selfRepeatSentence(
      assembled(
        ["风从北边来。雨落在瓦上。", "风从北边来。雨落在瓦上。", "风从北边来。雨落在瓦上。"].map(
          (line) => `${line}${line}`
        )
      )
    );
    expect(text).toContain("本书近几章反复出现的说法");
    expect(text).toContain("风从北边来");
    expect(text).toContain("雨落在瓦上");
    expect(text).toContain("不是禁词");
  });
});

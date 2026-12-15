import { describe, expect, it } from "vitest";
import { frequentPhrases, overlappingPhrases } from "../src/repetition.js";

/**
 * 跨章短语统计（2026-12-05）：主进程写前提醒与渲染层写后扫描共用这一份。
 * 这里钉三件事：跨章才算、长短语吃掉子串、写后扫描只报当前章也出现的。
 */
describe("frequentPhrases", () => {
  it("同一短语在两章各出现两次 ⇒ 报出来，长短语吃掉子串", () => {
    const phrases = frequentPhrases([
      "雨落在瓦上。雨落在瓦上。",
      "雨落在瓦上，他抬头。雨落在瓦上。"
    ]);
    expect(phrases[0]?.text).toBe("雨落在瓦上");
    expect(phrases[0]?.count).toBe(4);
    expect(phrases[0]?.chapters).toBe(2);
    expect(phrases.some((phrase) => phrase.text === "雨落在")).toBe(false);
  });

  it("只在一章里反复出现 ⇒ 不算跨章", () => {
    expect(frequentPhrases(["雨落在瓦上。雨落在瓦上。雨落在瓦上。"])).toEqual([]);
  });

  it("全虚词片段与叠字拟声不进报告", () => {
    const phrases = frequentPhrases([
      "的时候他说。的时候他说。",
      "哈哈哈哈。哈哈哈哈。",
      "风从北边来。风从北边来。",
      "风从北边来。风从北边来。"
    ]);
    const texts = phrases.map((phrase) => phrase.text);
    expect(texts).not.toContain("的时候他");
    expect(texts).not.toContain("哈哈哈哈");
    expect(texts).toContain("风从北边来");
  });
});

describe("overlappingPhrases（写后扫描）", () => {
  it("只报当前章里出现、且近几章也用过的短语", () => {
    const phrases = overlappingPhrases("雨落在瓦上，她没回头。", [
      "雨落在瓦上，他抬头。",
      "风从北边来。"
    ]);
    expect(phrases.map((phrase) => phrase.text)).toContain("雨落在瓦上");
    expect(phrases.map((phrase) => phrase.text)).not.toContain("风从北边来");
  });

  it("当前章独有的短语不算跨章；只出现一次但跨两章也算（写后门槛更低）", () => {
    expect(overlappingPhrases("她忽然想起那封信。", ["雨落在瓦上。"])).toEqual([]);
    const onceEach = overlappingPhrases("雨落在瓦上。", ["雨落在瓦上。"]);
    expect(onceEach[0]?.text).toBe("雨落在瓦上");
    expect(onceEach[0]?.chapters).toBe(2);
  });

  it("没有前文时返回空（第一章没有跨章可言）", () => {
    expect(overlappingPhrases("雨落在瓦上。", [])).toEqual([]);
  });
});

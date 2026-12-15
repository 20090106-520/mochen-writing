import { describe, expect, it } from "vitest";
import {
  aiFlavorGate,
  dialogueVoiceOf,
  quotedWrittenPerThousand,
  sentenceLengthGap
} from "../src/index.js";

/**
 * 对白声音代理指标（2026-12-05）：对白与叙述的句长差 + 对白里的书面连接词密度。
 *
 * 这里钉三类事：
 * ① 两枚读数的手算值与 null 边界（越界就是编数）；
 * ② 两处**口径边界**——只量引号内的字（叙述里的书面连接词不算）、
 *    句长差的两枚平均句长都现取 `sentenceRhythmOf`（任一侧不足 10 句即 null）；
 * ③ 与已有判据**不重复计数**——essay 类已收的「与此同时／换句话说」不收，口语的「所以／然后／接着」也不收。
 */

/** 叙述 10 句各 8 字 ＋ 对白 10 句各 2 字：句长差 = 2 − 8 = −6（对白明显更短）。 */
const SHORT_DIALOGUE = [
  ...Array.from({ length: 10 }, () => "他慢慢走过来了。"),
  ...Array.from({ length: 10 }, () => "「走。」")
].join("\n");

describe("sentenceLengthGap · 对白与叙述的句长差", () => {
  it("手算：对白平均句长 − 叙述平均句长（人写的对白更短 ⇒ 负数）", () => {
    expect(sentenceLengthGap(SHORT_DIALOGUE)).toBe(-6);
  });

  it("任一侧不足 10 句 ⇒ null（门槛随 sentenceRhythmOf 的真身，不另定一条）", () => {
    const thin = [
      ...Array.from({ length: 10 }, () => "他慢慢走过来了。"),
      "「走。」",
      "「等等。」"
    ].join("\n");
    expect(sentenceLengthGap(thin)).toBeNull();
  });

  it("没有对白 ⇒ null（对白一侧算不出）", () => {
    expect(
      sentenceLengthGap(Array.from({ length: 10 }, () => "他慢慢走过来了。").join("\n"))
    ).toBeNull();
  });

  it("空串 ⇒ null", () => {
    expect(sentenceLengthGap("")).toBeNull();
  });
});

describe("quotedWrittenPerThousand · 对白里的书面连接词密度", () => {
  it("手算：命中处数 ÷ 引号内字数 × 1000", () => {
    // 「于是他走了。」引号内 6 字，命中「于是」1 处 ⇒ 166.67
    expect(quotedWrittenPerThousand("「于是他走了。」")).toBe(166.67);
  });

  it("「紧接着」算一处，不拆成两遍", () => {
    // 「他紧接着走了。」引号内 7 字 ⇒ 142.86
    expect(quotedWrittenPerThousand("「他紧接着走了。」")).toBe(142.86);
  });

  it("口语连接词不收：所以／然后／接着是活人说话的样子", () => {
    expect(quotedWrittenPerThousand("「所以他走了。」")).toBe(0);
    expect(quotedWrittenPerThousand("「然后呢？」")).toBe(0);
    expect(quotedWrittenPerThousand("「接着说。」")).toBe(0);
  });

  it("词表已收的同族词不重复计：与此同时／换句话说", () => {
    expect(quotedWrittenPerThousand("「与此同时，他走了。」")).toBe(0);
    expect(quotedWrittenPerThousand("「换句话说，他走了。」")).toBe(0);
  });

  it("叙述里的书面连接词不计：只量引号内的字", () => {
    expect(quotedWrittenPerThousand("于是他走了。")).toBeNull();
  });

  it("没有对白 ⇒ null（不在边界上编数）", () => {
    expect(quotedWrittenPerThousand("他来了。")).toBeNull();
    expect(quotedWrittenPerThousand("")).toBeNull();
  });
});

describe("dialogueVoiceOf · 两枚读数装一起", () => {
  it("字数口径与退稿闸同一份（charCount === text.length）", () => {
    const text = "「走。」他慢慢走过来了。";
    expect(dialogueVoiceOf(text).charCount).toBe(text.length);
    expect(dialogueVoiceOf(text).charCount).toBe(aiFlavorGate(text).charCount);
  });

  it("分母是引号内的字数，引号外的字另记一枚", () => {
    const reading = dialogueVoiceOf("「走。」他慢慢走过来了。");
    expect(reading.quotedChars).toBe(2);
    expect(reading.narrationChars).toBe(8);
  });

  it("单枚函数与装在一起的读数逐字一致（引号只扫一遍）", () => {
    const reading = dialogueVoiceOf(SHORT_DIALOGUE);
    expect(reading.sentenceLengthGap).toBe(sentenceLengthGap(SHORT_DIALOGUE));
    expect(reading.quotedWrittenPerThousand).toBe(quotedWrittenPerThousand(SHORT_DIALOGUE));
  });

  it("空串：两枚全 null，字数 0", () => {
    expect(dialogueVoiceOf("")).toEqual({
      charCount: 0,
      quotedChars: 0,
      narrationChars: 0,
      sentenceLengthGap: null,
      quotedWrittenPerThousand: null
    });
  });
});

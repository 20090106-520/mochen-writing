import { describe, expect, it } from "vitest";
import {
  aiFlavorGate,
  anchorPerThousand,
  paragraphBurstiness,
  SENTENCE_SPREAD_MIN_SENTENCES,
  textureOf,
  vaguePerThousand
} from "../src/index.js";

/**
 * 文本质感代理指标（2026-12-05）：段落错落 + 具体性。
 *
 * 这里钉两类事：
 * ① 三枚读数的手算值与 null 边界（越界就是编数）；
 * ② 两处**口径边界**——段落按非空行切、样本门槛沿用句长节奏那一枚；
 *    明喻标记（仿佛／好像／宛如）不重复计入模糊词（那三枚已由明喻密度单独计）。
 */

/** 10 段**段段等长**（各 6 字）：spread = 0 ⇒ 突发度必须是 −1。 */
const FLAT = Array.from({ length: 10 }, () => "他走过来。").join("\n");

/** 长短交替（3 字 / 9 字）：均值 6、σ 3、spread 0.5 ⇒ 突发度 = (0.5−1)/(0.5+1) = −0.33。 */
const VARIED = Array.from({ length: 10 }, (_, i) =>
  i % 2 === 0 ? "他走。" : "他慢慢地走过来了。"
).join("\n");

describe("paragraphBurstiness · 段落长度突发度", () => {
  it("段段等长 ⇒ −1（σ = 0 的端点）", () => {
    expect(paragraphBurstiness(FLAT)).toBe(-1);
  });

  it("长短交替 ⇒ 手算 −0.33（公式与句长突发度同一个）", () => {
    expect(paragraphBurstiness(VARIED)).toBe(-0.33);
  });

  it("段落按非空行切：空行不算段，读数不变", () => {
    expect(paragraphBurstiness(`${FLAT}\n\n\n`)).toBe(-1);
    expect(paragraphBurstiness(VARIED.split("\n").join("\n\n"))).toBe(-0.33);
  });

  it("不足门槛 ⇒ null（沿用句长节奏那一枚，不另定一条）", () => {
    expect(SENTENCE_SPREAD_MIN_SENTENCES).toBe(10);
    expect(paragraphBurstiness("他走。\n她笑了。")).toBeNull();
    expect(paragraphBurstiness("他一走。")).toBeNull();
    expect(paragraphBurstiness("")).toBeNull();
  });
});

describe("vaguePerThousand · 模糊限定词密度", () => {
  it("手算：命中数 ÷ 字数 × 1000", () => {
    // 「他有一种说不出的感觉」10 字，命中「一种」「说不出的」两处 ⇒ 200
    expect(vaguePerThousand("他有一种说不出的感觉")).toBe(200);
  });

  it("明喻标记不重复计：仿佛／好像／宛如 已由明喻密度单独计", () => {
    expect(vaguePerThousand("他仿佛看见她。")).toBe(0);
    expect(vaguePerThousand("好像有人来过。")).toBe(0);
  });

  it("无字 ⇒ null（不在边界上编数）", () => {
    expect(vaguePerThousand("")).toBeNull();
  });
});

describe("anchorPerThousand · 身体与数字锚点密度", () => {
  it("手算：身体单字命中 + 数字串处数，÷ 字数 × 1000", () => {
    // 「他抬手，手腕上有3道疤」11 字：手×2、腕×1、数字串「3」×1 ⇒ 4 ⇒ 363.64
    expect(anchorPerThousand("他抬手，手腕上有3道疤")).toBe(363.64);
  });

  it("数字一串算一处，全角数字同样认", () => {
    expect(anchorPerThousand("１２３")).toBe(333.33);
    expect(anchorPerThousand("12")).toBe(500);
  });

  it("中文数字不认（只认阿拉伯与全角数字）——这是清单的边界，不是漏数", () => {
    expect(anchorPerThousand("三道疤")).toBe(0);
  });

  it("无字 ⇒ null", () => {
    expect(anchorPerThousand("")).toBeNull();
  });
});

describe("textureOf · 三枚读数装一起", () => {
  it("字数口径与退稿闸同一份（charCount === text.length）", () => {
    const text = "他抬手，手腕上有3道疤。\n她没抬头。";
    expect(textureOf(text).charCount).toBe(text.length);
    expect(textureOf(text).charCount).toBe(aiFlavorGate(text).charCount);
  });

  it("短文：段落突发度算不出、两枚密度有值（三项各算各的，互不牵连）", () => {
    const reading = textureOf("他一走。");
    expect(reading.paragraphBurstiness).toBeNull();
    expect(reading.vaguePerThousand).toBe(0);
    expect(reading.anchorPerThousand).toBe(0);
  });

  it("足够长的正文：三项齐", () => {
    const reading = textureOf(VARIED);
    expect(reading.paragraphBurstiness).toBe(-0.33);
    expect(reading.vaguePerThousand).not.toBeNull();
    expect(reading.anchorPerThousand).not.toBeNull();
  });

  it("空串：三枚全 null，字数 0", () => {
    expect(textureOf("")).toEqual({
      charCount: 0,
      paragraphBurstiness: null,
      vaguePerThousand: null,
      anchorPerThousand: null
    });
  });
});

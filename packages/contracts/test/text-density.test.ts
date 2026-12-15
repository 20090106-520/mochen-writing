import { describe, expect, it } from "vitest";
import {
  aiFlavorGate,
  connectivePerThousand,
  densityOf,
  explanatoryPerThousand
} from "../src/index.js";

/**
 * 信息密度代理指标（2026-12-05）：解释性起手密度 + 交代性连接词密度。
 *
 * 这里钉三类事：
 * ① 两枚读数的手算值与 null 边界（越界就是编数）；
 * ② 两处**口径边界**——只量引号外的叙述（对白里「所以／然后」是活人说话的样子）、
 *    解释性起手只认句首（句中的同款词不计）；
 * ③ 与词表**不重复计数**——essay 类已收的「换句话说／归根结底」与明喻三枚都不收，「其实」刻意不收。
 */

describe("explanatoryPerThousand · 解释性起手密度", () => {
  it("手算：句首命中数 ÷ 叙述字数 × 1000", () => {
    // 「也就是说，他早就知道。」11 字，句首命中 1 处 ⇒ 90.91
    expect(explanatoryPerThousand("也就是说，他早就知道。")).toBe(90.91);
  });

  it("只认句首：句中的「也就是说，」不计（召回边界，不是漏数）", () => {
    expect(explanatoryPerThousand("他早就知道，也就是说，他一直在等。")).toBe(0);
  });

  it("句首的前置标点剥掉再判（与句首趋同同一口径）", () => {
    // 「——也就是说，他早就知道。」13 字，命中 1 处 ⇒ 76.92
    expect(explanatoryPerThousand("——也就是说，他早就知道。")).toBe(76.92);
  });

  it("对白里的解释起手不计：只量引号外的叙述", () => {
    // 引号内 11 字全是对白，叙述只剩「他没抬头。」5 字，命中 0 ⇒ 0
    expect(explanatoryPerThousand("「也就是说，你早就知道。」他没抬头。")).toBe(0);
  });

  it("词表已收的同族词不重复计：换句话说／归根结底／总而言之", () => {
    expect(explanatoryPerThousand("换句话说，他早就知道。")).toBe(0);
    expect(explanatoryPerThousand("归根结底，他早就知道。")).toBe(0);
    expect(explanatoryPerThousand("总而言之，他早就知道。")).toBe(0);
  });

  it("「其实」刻意不收（人写的叙述里也常见，方向说不清）", () => {
    expect(explanatoryPerThousand("其实，他早就知道。")).toBe(0);
  });

  it("叙述为空 ⇒ null（不在边界上编数）", () => {
    expect(explanatoryPerThousand("「他来了。」")).toBeNull();
    expect(explanatoryPerThousand("")).toBeNull();
  });
});

describe("connectivePerThousand · 交代性连接词密度", () => {
  it("手算：命中处数 ÷ 叙述字数 × 1000", () => {
    // 「他站起来，于是走了。」10 字，命中「于是」1 处 ⇒ 100
    expect(connectivePerThousand("他站起来，于是走了。")).toBe(100);
  });

  it("「紧接着」算一处，不拆成「紧」＋「接着」数两遍", () => {
    // 「他紧接着走了。」7 字，命中 1 处 ⇒ 142.86
    expect(connectivePerThousand("他紧接着走了。")).toBe(142.86);
  });

  it("对白里的连接词不计：只量引号外的叙述", () => {
    // 叙述只剩「他问。」3 字，命中 0 ⇒ 0
    expect(connectivePerThousand("「然后呢？」他问。")).toBe(0);
  });

  it("虚词清单里那八枚连词与 essay 类的「与此同时」不重复计", () => {
    expect(connectivePerThousand("他来了，而她没有来。")).toBe(0);
    expect(connectivePerThousand("与此同时，他走了。")).toBe(0);
  });

  it("叙述为空 ⇒ null", () => {
    expect(connectivePerThousand("「他来了。」")).toBeNull();
    expect(connectivePerThousand("")).toBeNull();
  });
});

describe("densityOf · 两枚读数装一起", () => {
  it("字数口径与退稿闸同一份（charCount === text.length）", () => {
    const text = "他站起来，于是走了。\n她没抬头。";
    expect(densityOf(text).charCount).toBe(text.length);
    expect(densityOf(text).charCount).toBe(aiFlavorGate(text).charCount);
  });

  it("分母是引号外的叙述字数，不是全文", () => {
    const text = "「然后呢？」他问。";
    const reading = densityOf(text);
    expect(reading.narrationChars).toBe(3);
    expect(reading.narrationChars).toBeLessThan(reading.charCount);
  });

  it("单枚函数与装在一起的读数逐字一致（叙述只取一遍，不各扫一趟）", () => {
    const text = "也就是说，他早就知道。他站起来，于是走了。";
    const reading = densityOf(text);
    expect(reading.explanatoryPerThousand).toBe(explanatoryPerThousand(text));
    expect(reading.connectivePerThousand).toBe(connectivePerThousand(text));
  });

  it("空串：两枚全 null，字数 0", () => {
    expect(densityOf("")).toEqual({
      charCount: 0,
      narrationChars: 0,
      explanatoryPerThousand: null,
      connectivePerThousand: null
    });
  });
});

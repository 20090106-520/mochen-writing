/**
 * 等待轮播旁白纯函数的单测（2026-12-15）。
 *
 * 纯函数这一族容易出的错是「时间边界差一毫秒」：门槛前就露字、换句时多停一帧、
 * 打字机打不完就被切走。所以时间轴上的每个拐点都取左闭右开两侧各钉一次。
 */
import { describe, expect, it } from "vitest";
import {
  pickRotatorOffset,
  ROTATOR_PHRASE_HOLD_MS,
  ROTATOR_START_AFTER_MS,
  ROTATOR_TYPE_STEP_MS,
  THINKING_ROTATOR_PHRASES,
  thinkingRotatorIndex,
  thinkingRotatorPhrase,
  thinkingRotatorText
} from "./thinking-rotator";

describe("文案库", () => {
  it("48 句、互不重复、长度 8~14 字、不带句末标点", () => {
    expect(THINKING_ROTATOR_PHRASES).toHaveLength(48);
    expect(new Set(THINKING_ROTATOR_PHRASES).size).toBe(THINKING_ROTATOR_PHRASES.length);
    for (const phrase of THINKING_ROTATOR_PHRASES) {
      expect(phrase.length, phrase).toBeGreaterThanOrEqual(8);
      expect(phrase.length, phrase).toBeLessThanOrEqual(14);
      expect(phrase, `${phrase} 不该带省略号（模板统一不加）`).not.toContain("…");
      expect(phrase, `${phrase} 不该带句末标点`).not.toMatch(/[。！？，、；：.!?,;:]$/);
      expect(phrase, `${phrase} 该以「在」起头`).toMatch(/^在/);
    }
  });

  it("每一句都能在停留时间内打完（否则后半句永远露不全就被换走）", () => {
    const longest = Math.max(...THINKING_ROTATOR_PHRASES.map((p) => p.length));
    expect(longest * ROTATOR_TYPE_STEP_MS).toBeLessThan(ROTATOR_PHRASE_HOLD_MS);
  });

  it("门槛与间隔都是正数，且门槛早于第一句换句", () => {
    expect(ROTATOR_START_AFTER_MS).toBeGreaterThan(0);
    expect(ROTATOR_PHRASE_HOLD_MS).toBeGreaterThan(0);
    expect(ROTATOR_TYPE_STEP_MS).toBeGreaterThan(0);
    expect(ROTATOR_START_AFTER_MS).toBeLessThan(ROTATOR_PHRASE_HOLD_MS);
  });
});

describe("时间轴", () => {
  const first = THINKING_ROTATOR_PHRASES[0]!;

  it("门槛前：没有下标、没有整句、没有可显示的字", () => {
    for (const t of [0, 1, 999, ROTATOR_START_AFTER_MS - 1]) {
      expect(thinkingRotatorIndex(t)).toBe(-1);
      expect(thinkingRotatorPhrase(t)).toBe("");
      expect(thinkingRotatorText(t)).toBe("");
    }
  });

  it("门槛那一刻：第一句的第一个字出现（下标 0）", () => {
    expect(thinkingRotatorIndex(ROTATOR_START_AFTER_MS)).toBe(0);
    expect(thinkingRotatorPhrase(ROTATOR_START_AFTER_MS)).toBe(first);
    expect(thinkingRotatorText(ROTATOR_START_AFTER_MS)).toBe(first.slice(0, 1));
  });

  it("打字机每步多露一个字，打完后停在整句不越界", () => {
    const at = (chars: number): number =>
      ROTATOR_START_AFTER_MS + (chars - 1) * ROTATOR_TYPE_STEP_MS;
    expect(thinkingRotatorText(at(2))).toBe(first.slice(0, 2));
    expect(thinkingRotatorText(at(5))).toBe(first.slice(0, 5));
    expect(thinkingRotatorText(at(first.length))).toBe(first);
    expect(thinkingRotatorText(at(first.length) + ROTATOR_TYPE_STEP_MS), "打完后不许继续切短").toBe(
      first
    );
    expect(thinkingRotatorText(ROTATOR_START_AFTER_MS + ROTATOR_PHRASE_HOLD_MS - 1)).toBe(first);
  });

  it("到点换下一句，并从第一个字重新长出来", () => {
    const nextStart = ROTATOR_START_AFTER_MS + ROTATOR_PHRASE_HOLD_MS;
    const second = THINKING_ROTATOR_PHRASES[1]!;
    expect(thinkingRotatorIndex(nextStart)).toBe(1);
    expect(thinkingRotatorPhrase(nextStart)).toBe(second);
    expect(thinkingRotatorText(nextStart)).toBe(second.slice(0, 1));
  });

  it("轮完 48 句回到第一句", () => {
    const wrapAt =
      ROTATOR_START_AFTER_MS + ROTATOR_PHRASE_HOLD_MS * THINKING_ROTATOR_PHRASES.length;
    expect(thinkingRotatorIndex(wrapAt)).toBe(0);
    expect(thinkingRotatorPhrase(wrapAt)).toBe(first);
  });

  it("起点偏移让每次等待从不同句子开始，且负数/超界偏移也回绕到合法下标", () => {
    const start = ROTATOR_START_AFTER_MS;
    expect(thinkingRotatorPhrase(start, 5)).toBe(THINKING_ROTATOR_PHRASES[5]);
    expect(thinkingRotatorPhrase(start, -1)).toBe(
      THINKING_ROTATOR_PHRASES[THINKING_ROTATOR_PHRASES.length - 1]
    );
    expect(thinkingRotatorPhrase(start, THINKING_ROTATOR_PHRASES.length + 2)).toBe(
      THINKING_ROTATOR_PHRASES[2]
    );
  });

  it("同一时刻重复调用结果一致（纯函数，不读 Date / 随机）", () => {
    const t = ROTATOR_START_AFTER_MS + ROTATOR_PHRASE_HOLD_MS * 2 + 500;
    expect(thinkingRotatorText(t, 7)).toBe(thinkingRotatorText(t, 7));
  });
});

describe("减少动效档", () => {
  it("门槛前仍不出现；到门槛一次性给整句", () => {
    expect(thinkingRotatorText(ROTATOR_START_AFTER_MS - 1, 0, true)).toBe("");
    expect(thinkingRotatorText(ROTATOR_START_AFTER_MS, 0, true)).toBe(THINKING_ROTATOR_PHRASES[0]);
    expect(thinkingRotatorText(ROTATOR_START_AFTER_MS, 3, true)).toBe(THINKING_ROTATOR_PHRASES[3]);
  });

  it("不再轮换（轮换也是动），也不逐字长出来", () => {
    const start = ROTATOR_START_AFTER_MS;
    const later = start + ROTATOR_PHRASE_HOLD_MS * 5 + 123;
    expect(thinkingRotatorText(later, 5, true)).toBe(THINKING_ROTATOR_PHRASES[5]);
  });
});

describe("起点偏移抽取", () => {
  it("永远落在 0 ~ length-1；random() 返回 1 时也不越界", () => {
    expect(pickRotatorOffset(() => 0)).toBe(0);
    expect(pickRotatorOffset(() => 0.5)).toBe(Math.floor(0.5 * THINKING_ROTATOR_PHRASES.length));
    expect(pickRotatorOffset(() => 1)).toBe(THINKING_ROTATOR_PHRASES.length - 1);
    expect(pickRotatorOffset(() => 0.999999)).toBe(THINKING_ROTATOR_PHRASES.length - 1);
  });
});

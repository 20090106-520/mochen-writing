import { describe, expect, it } from "vitest";
import {
  STYLE_SAMPLE_MAX_CHARS,
  STYLE_SAMPLES_LIMIT,
  normalizeStyleSamples,
  parseStyleSamplesJson,
  serializeStyleSamples,
  styleSampleKindOf
} from "../src/index.js";

/**
 * 作者范文库的形状（2026-12-05）。
 * 范文是「作者认可的好段落」，不是结构数据：坏一份不该让整本书写不了，
 * 所以这里的用例全在钉「坏输入怎么退」而不是「怎么抛」。
 */
describe("styleSampleKindOf", () => {
  it("带对白的段落归对话档，纯叙述归叙述档", () => {
    expect(styleSampleKindOf("「你来了。」他把灯挑亮。")).toBe("dialogue");
    expect(styleSampleKindOf("雨落在瓦上，一层一层压下来。")).toBe("narration");
  });
});

describe("normalizeStyleSamples", () => {
  it("坏项直接丢，坏形状按空库处理", () => {
    expect(normalizeStyleSamples(null)).toEqual([]);
    expect(normalizeStyleSamples("x")).toEqual([]);
    expect(normalizeStyleSamples({ samples: [null, 1, {}, { text: "  " }] })).toEqual([]);
  });

  it("接受数组与 { samples } 两种形态，保留合法字段并自动补类型", () => {
    const samples = normalizeStyleSamples({
      samples: [{ text: "「走。」", sourceRelPath: "正文/第1章.md", createdAt: "2026-12-05" }]
    });
    expect(samples).toHaveLength(1);
    expect(samples[0]).toMatchObject({
      kind: "dialogue",
      sourceRelPath: "正文/第1章.md",
      createdAt: "2026-12-05"
    });
  });

  it("同 id、同正文只留一条；超长文本截断并补省略号", () => {
    const long = "雨".repeat(STYLE_SAMPLE_MAX_CHARS + 10);
    const samples = normalizeStyleSamples([
      { id: "a", text: long },
      { id: "a", text: long },
      { id: "b", text: "短的。" }
    ]);
    expect(samples).toHaveLength(2);
    expect(samples.find((sample) => sample.id === "b")?.text).toBe("短的。");
    const clipped = samples.find((sample) => sample.id === "a")!;
    expect(clipped.text.length).toBe(STYLE_SAMPLE_MAX_CHARS + 1);
    expect(clipped.text.endsWith("…")).toBe(true);
  });

  it("数量超过上限时只留最近的（列表尾部）", () => {
    const list = Array.from({ length: STYLE_SAMPLES_LIMIT + 5 }, (_, index) => ({
      id: `s${index}`,
      text: `第${index}段。`
    }));
    const samples = normalizeStyleSamples(list);
    expect(samples).toHaveLength(STYLE_SAMPLES_LIMIT);
    expect(samples.at(-1)?.id).toBe(`s${STYLE_SAMPLES_LIMIT + 4}`);
  });
});

describe("parseStyleSamplesJson / serializeStyleSamples", () => {
  it("往返不丢数据，坏 JSON 不抛错", () => {
    const samples = normalizeStyleSamples([{ id: "a", text: "「好。」" }]);
    expect(parseStyleSamplesJson(serializeStyleSamples(samples))).toEqual(samples);
    expect(parseStyleSamplesJson("{坏")).toEqual([]);
    expect(parseStyleSamplesJson(null)).toEqual([]);
  });
});

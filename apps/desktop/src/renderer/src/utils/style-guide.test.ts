/// <reference types="node" />
import { describe, expect, it } from "vitest";
import {
  EMPTY_STYLE_GUIDE,
  STYLE_GUIDE_FIELDS,
  STYLE_GUIDE_MAX_CHARS,
  readStyleGuide,
  sanitizeStyleGuide,
  styleGuideBrief,
  styleGuideIsEmpty,
  styleGuideLines,
  styleGuideStorageKey,
  writeStyleGuide
} from "./style-guide";

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    }
  };
}

describe("用语规范 · 偏好读写", () => {
  it("六格齐全且键互不相同", () => {
    expect(STYLE_GUIDE_FIELDS).toHaveLength(6);
    expect(new Set(STYLE_GUIDE_FIELDS.map((field) => field.key)).size).toBe(6);
    expect(Object.keys(EMPTY_STYLE_GUIDE).sort()).toEqual(
      STYLE_GUIDE_FIELDS.map((field) => field.key).sort()
    );
  });

  it("没存过 / 坏 JSON 一律回空格，不抛", () => {
    const storage = memoryStorage();
    expect(styleGuideIsEmpty(readStyleGuide(storage, "book-a"))).toBe(true);
    storage.setItem(styleGuideStorageKey("book-a"), "{not json");
    expect(styleGuideIsEmpty(readStyleGuide(storage, "book-a"))).toBe(true);
  });

  it("按书隔离：a 书写的不会串到 b 书", () => {
    const storage = memoryStorage();
    writeStyleGuide(storage, "book-a", { ...EMPTY_STYLE_GUIDE, person: "第三人称限知" });
    expect(readStyleGuide(storage, "book-a").person).toBe("第三人称限知");
    expect(readStyleGuide(storage, "book-b").person).toBe("");
  });

  it("逐格归一：非字符串丢掉、超长截断、不整体丢弃", () => {
    const raw = { person: "第一人称", tense: 123, taboo: "x".repeat(STYLE_GUIDE_MAX_CHARS + 50) };
    const guide = sanitizeStyleGuide(raw);
    expect(guide.person).toBe("第一人称");
    expect(guide.tense).toBe("");
    expect(guide.taboo).toHaveLength(STYLE_GUIDE_MAX_CHARS);
    expect(sanitizeStyleGuide(null)).toEqual(EMPTY_STYLE_GUIDE);
    expect(sanitizeStyleGuide([])).toEqual(EMPTY_STYLE_GUIDE);
  });

  it("空值不占行；全空时简报为空串", () => {
    expect(styleGuideLines(EMPTY_STYLE_GUIDE)).toEqual([]);
    expect(styleGuideBrief(EMPTY_STYLE_GUIDE)).toBe("");
    const guide = { ...EMPTY_STYLE_GUIDE, person: " 第一人称 ", taboo: "" };
    expect(styleGuideLines(guide)).toEqual([{ label: "人称与视角", value: "第一人称" }]);
    expect(styleGuideBrief(guide)).toBe("用语规范：\n- 人称与视角：第一人称");
  });

  it("存储不可用时不抛（配额满 / 隐私模式）", () => {
    const broken: Pick<Storage, "getItem" | "setItem"> = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      }
    };
    expect(styleGuideIsEmpty(readStyleGuide(broken, "x"))).toBe(true);
    expect(() => writeStyleGuide(broken, "x", EMPTY_STYLE_GUIDE)).not.toThrow();
  });
});

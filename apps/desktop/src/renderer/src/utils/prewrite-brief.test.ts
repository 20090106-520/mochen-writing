/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { EMPTY_STYLE_GUIDE } from "./style-guide";
import {
  PREWRITE_NO_CHAPTER,
  PREWRITE_NO_CHARACTER,
  PREWRITE_NO_FORESHADOW,
  PREWRITE_NO_PREV,
  buildPrewriteBrief,
  characterSummaryOf
} from "./prewrite-brief";

describe("开写前取齐 · 简报组装", () => {
  it("四样齐全时按固定四段排好，并带上章名", () => {
    const text = buildPrewriteBrief({
      chapterTitle: "第七章 雨夜",
      prevChapterTitle: "第六章 来客",
      prevTail: "门外的雨还没停。",
      foreshadows: [{ title: "旧钥匙", plantedIn: "第二章" }],
      characters: [{ title: "林晚", summary: "女主，记者" }],
      styleGuide: { ...EMPTY_STYLE_GUIDE, person: "第三人称限知" }
    });
    expect(text).toContain("【开写前取齐】为「第七章 雨夜」备齐四样");
    expect(text).toContain("《第六章 来客》收尾");
    expect(text).toContain("门外的雨还没停。");
    expect(text).toContain("- 旧钥匙（埋于 第二章）");
    expect(text).toContain("- 林晚：女主，记者");
    expect(text).toContain("- 人称与视角：第三人称限知");
    expect(text.indexOf("一、")).toBeLessThan(text.indexOf("二、"));
    expect(text.indexOf("二、")).toBeLessThan(text.indexOf("三、"));
    expect(text.indexOf("三、")).toBeLessThan(text.indexOf("四、"));
  });

  it("缺项如实写缺，不留空壳", () => {
    const text = buildPrewriteBrief({
      chapterTitle: "",
      prevChapterTitle: "",
      prevTail: "",
      foreshadows: [],
      characters: [],
      styleGuide: EMPTY_STYLE_GUIDE
    });
    expect(text).toContain(PREWRITE_NO_CHAPTER);
    expect(text).toContain(PREWRITE_NO_PREV);
    expect(text).toContain(PREWRITE_NO_FORESHADOW);
    expect(text).toContain(PREWRITE_NO_CHARACTER);
    expect(text).toContain("（还没填用语规范）");
    expect(text).toContain("## 二、待回收伏笔（0 条）");
  });

  it("伏笔没写埋设章时不硬补括号", () => {
    const text = buildPrewriteBrief({
      chapterTitle: "第一章",
      prevChapterTitle: "",
      prevTail: "",
      foreshadows: [{ title: "旧钥匙", plantedIn: "" }],
      characters: [],
      styleGuide: EMPTY_STYLE_GUIDE
    });
    expect(text).toContain("- 旧钥匙\n");
    expect(text).not.toContain("（埋于 ）");
  });
});

describe("人物卡摘要", () => {
  it("剥掉档案头与 markdown 标记，压成一行", () => {
    const raw = "---\ntitle: 林晚\n---\n# 林晚\n\n- 女主，**记者**。\n- 怕黑。\n";
    expect(characterSummaryOf(raw)).toBe("林晚 女主，**记者**。 怕黑。");
  });

  it("超过 60 字截断并加省略号", () => {
    const long = characterSummaryOf("字".repeat(80));
    expect(long.endsWith("…")).toBe(true);
    expect(long).toHaveLength(61);
  });
});

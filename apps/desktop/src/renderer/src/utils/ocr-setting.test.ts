import { describe, expect, it } from "vitest";
import {
  OCR_FALLBACK_TITLE,
  normalizeOcrText,
  ocrSettingContent,
  ocrSettingDraft,
  ocrSettingPoints,
  ocrSettingTitle
} from "./ocr-setting";

describe("normalizeOcrText：中文去空格与压空行", () => {
  it("去掉中文字与字之间由 OCR 塞进来的空格", () => {
    expect(normalizeOcrText("林 青 站 在 码 头 。")).toBe("林青站在码头。");
  });

  it("英文单词之间的空格保留，中英混排不粘成一块", () => {
    expect(normalizeOcrText("林 青 拿 着 Old Key 走 了")).toBe("林青拿着 Old Key 走了");
  });

  it("CRLF 归一、行首尾空白与连续空行都收掉，末尾不留空行", () => {
    expect(normalizeOcrText("  第一行  \r\n\r\n\r\n第二行  \r\n\r\n")).toBe("第一行\n\n第二行");
  });

  it("纯空白返回空串", () => {
    expect(normalizeOcrText(" \n\t\n ")).toBe("");
    expect(normalizeOcrText("")).toBe("");
  });
});

describe("ocrSettingTitle：从第一行猜条目名", () => {
  it("第一行短且不带句末标点 → 直接当标题（末尾冒号顿号去掉）", () => {
    expect(ocrSettingTitle("码头旧仓库：\n林青常在这里等人。")).toBe("码头旧仓库");
  });

  it("第一行像一整句 → 退回兜底名", () => {
    expect(ocrSettingTitle("林青站在码头边等着那艘迟到的货船。")).toBe(OCR_FALLBACK_TITLE);
  });

  it("第一行超过 20 字或原文为空 → 兜底名；兜底名可传", () => {
    expect(ocrSettingTitle("一二三四五六七八九十一二三四五六七八九十一", "自定义")).toBe("自定义");
    expect(ocrSettingTitle("   ", "自定义")).toBe("自定义");
  });
});

describe("ocrSettingPoints 与 ocrSettingContent", () => {
  it("按句末标点与换行切句，去重、去过短句", () => {
    const points = ocrSettingPoints("林青是码头管事的。啊！\n林青是码头管事的。\n他左手有旧伤。");
    expect(points).toEqual(["林青是码头管事的", "他左手有旧伤"]);
  });

  it("超长句截到 60 字加省略号，最多 12 条", () => {
    const long = `${"长".repeat(80)}。`;
    expect(ocrSettingPoints(long)[0]).toBe(`${"长".repeat(60)}…`);
    const many = Array.from({ length: 20 }, (_, i) => `第${i}条设定内容在这里`).join("。");
    expect(ocrSettingPoints(many)).toHaveLength(12);
  });

  it("内容排成「参考图识别原文 + 整理要点」两块；空原文返回空串", () => {
    const content = ocrSettingContent("码头旧仓库\n林青常在这里等人。");
    expect(content).toContain("## 参考图识别原文\n\n码头旧仓库\n林青常在这里等人。");
    expect(content).toContain("## 整理要点");
    expect(content).toContain("- 林青常在这里等人");
    expect(ocrSettingContent("   ")).toBe("");
  });

  it("ocrSettingDraft 一次给出类型、标题与正文", () => {
    const draft = ocrSettingDraft("码头旧仓库\n林青常在这里等人。", "location", "兜底");
    expect(draft.kind).toBe("location");
    expect(draft.title).toBe("码头旧仓库");
    expect(draft.content).toContain("## 整理要点");
  });
});

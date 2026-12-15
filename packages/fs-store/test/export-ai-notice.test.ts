import { describe, expect, it } from "vitest";
import type { ExportOptions, ExportableDoc } from "@mochen/contracts";
import { AI_CONTENT_NOTICE } from "@mochen/contracts";
import { buildExportContent } from "../src/export-service.js";

/**
 * 导出标识（2026-12-11）：《人工智能生成合成内容标识办法》要求文本内容带显式标识。
 *
 * 这里钉三件事：
 * ① 七种格式都能带上那句标识（JSON 走字段、EPUB 走书末标识页）；
 * ② 标识文案**只有一份**（contracts 的 `AI_CONTENT_NOTICE`），导出层不另写一句；
 * ③ 关掉开关时七种格式一个字都不多——作者确认全篇亲手写的，有权利摘掉。
 */
const DOCS: ExportableDoc[] = [
  { relPath: "chapters/01.md", kind: "chapter", title: "第一章", content: "他推开门。\n" },
  { relPath: "chapters/02.md", kind: "chapter", title: "第二章", content: "雪停了。\n" }
];

function optionsOf(format: ExportOptions["format"], includeAiNotice: boolean): ExportOptions {
  return {
    format,
    includeFrontmatter: false,
    separatorBetweenChapters: true,
    includeMeta: true,
    docRelPaths: [],
    includePageNumbers: false,
    includeAiNotice
  };
}

describe("导出的人工智能生成内容标识", () => {
  it("markdown／plaintext／html／print／docx 与 JSON 都带上同一句标识", () => {
    for (const format of ["markdown", "plaintext", "html", "print", "docx"] as const) {
      const result = buildExportContent(DOCS, null, optionsOf(format, true));
      expect(result.content, format).toContain(AI_CONTENT_NOTICE);
    }
    const json = buildExportContent(DOCS, null, optionsOf("json", true));
    const parsed = JSON.parse(json.content) as { aiGenerated: boolean; aiNotice: string };
    expect(parsed.aiGenerated).toBe(true);
    expect(parsed.aiNotice).toBe(AI_CONTENT_NOTICE);
  });

  it("HTML 同时带隐式标识（meta），标识落在页脚而不是正文里", () => {
    const { content } = buildExportContent(DOCS, null, optionsOf("html", true));
    expect(content).toContain('<meta name="ai-generated" content="true">');
    expect(content).toContain('<footer class="ai-notice">');
    // 标识不许插进章节正文：它排在最后一个章节段落之后
    expect(content.indexOf(AI_CONTENT_NOTICE)).toBeGreaterThan(content.lastIndexOf("雪停了。"));
  });

  it("EPUB 带书末标识页（notice.xhtml）", () => {
    const { bytes } = buildExportContent(DOCS, null, optionsOf("epub", true));
    expect(bytes).not.toBeNull();
    const raw = Buffer.from(bytes!).toString("latin1");
    expect(raw).toContain("OEBPS/notice.xhtml");
  });

  it("关掉开关时七种格式都不多一个字", () => {
    for (const format of ["markdown", "plaintext", "html", "print", "docx"] as const) {
      const result = buildExportContent(DOCS, null, optionsOf(format, false));
      expect(result.content, format).not.toContain(AI_CONTENT_NOTICE);
      expect(result.content, format).not.toContain("ai-generated");
    }
    const json = buildExportContent(DOCS, null, optionsOf("json", false));
    expect(json.content).not.toContain(AI_CONTENT_NOTICE);
    const epub = buildExportContent(DOCS, null, optionsOf("epub", false));
    const raw = Buffer.from(epub.bytes!).toString("latin1");
    expect(raw).not.toContain("OEBPS/notice.xhtml");
  });

  it("默认选项是开：不传 includeAiNotice 也标", () => {
    const result = buildExportContent(DOCS, null, { format: "markdown" });
    expect(result.content).toContain(AI_CONTENT_NOTICE);
  });
});

import { describe, expect, it } from "vitest";
import { previewHtmlOf } from "./preview-document";

const BODY = "第一段。\n\n第二段。";

describe("previewHtmlOf", () => {
  it("编辑 / 分栏不补标题：那一枚由上方标题输入承担", () => {
    expect(previewHtmlOf(BODY, "潮声", "edit")).not.toContain("<h1>");
    expect(previewHtmlOf(BODY, "潮声", "split")).not.toContain("<h1>");
  });

  it("预览态正文已有标题行：原样保留，不重复", () => {
    const html = previewHtmlOf("# 潮声\n\n第一段。", "潮声", "preview");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("预览态正文没有标题行：补一枚同名 h1，页首不空", () => {
    const html = previewHtmlOf(BODY, "潮声", "preview");
    expect(html.startsWith("<h1>潮声</h1>")).toBe(true);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("标题为空就不补：没有名字可补", () => {
    expect(previewHtmlOf(BODY, "  ", "preview")).not.toContain("<h1>");
  });

  it("frontmatter 不进预览", () => {
    const html = previewHtmlOf("---\ntitle: 潮声\n---\n\n# 潮声\n\n第一段。", "潮声", "preview");
    expect(html).not.toContain("title:");
    expect(html).not.toContain("---");
  });

  it("补进去的标题按文本转义，不当标签", () => {
    const html = previewHtmlOf(BODY, "<img src=x>", "preview");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("<img");
  });
});

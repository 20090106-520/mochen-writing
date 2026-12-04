import { describe, expect, it } from "vitest";
import { extractDocOutline, hasHeadings } from "./doc-outline";

describe("extractDocOutline", () => {
  it("认出各级标题与它们在原文里的偏移", () => {
    const text = "# 第一章\n\n雨下了一夜。\n\n## 第一节\n\n风起。\n";
    const outline = extractDocOutline(text);
    expect(outline.map((entry) => entry.label)).toEqual([
      "第一章",
      "雨下了一夜。",
      "第一节",
      "风起。"
    ]);
    expect(outline[0]!).toMatchObject({ level: 1, kind: "heading", offset: 0 });
    expect(outline[2]!).toMatchObject({ level: 2, kind: "heading" });
    expect(text.slice(outline[2]!.offset).startsWith("## 第一节")).toBe(true);
  });

  it("frontmatter 不进大纲", () => {
    const text = "---\ntitle: 雨夜\n---\n\n正文第一段。\n";
    const outline = extractDocOutline(text);
    expect(outline).toHaveLength(1);
    expect(outline[0]!.label).toBe("正文第一段。");
    expect(outline[0]!.kind).toBe("paragraph");
  });

  it("没有标题时按段落起点定位，空行不产生条目", () => {
    const text = "第一段。\n\n\n第二段。\n第三段同一段。\n\n第四段。";
    const outline = extractDocOutline(text);
    expect(outline.map((entry) => entry.label)).toEqual(["第一段。", "第二段。", "第四段。"]);
    expect(hasHeadings(outline)).toBe(false);
  });

  it("标题的 # 标记与行尾 # 不留在标签里，过长的段落会截断", () => {
    const long = "文".repeat(80);
    const outline = extractDocOutline(`### 小节 ###\n\n${long}\n`);
    expect(outline[0]!.label).toBe("小节");
    expect(outline[1]!.label.endsWith("…")).toBe(true);
    expect(outline[1]!.label.length).toBeLessThanOrEqual(37);
  });

  it("maxEntries 截断，且不影响偏移的正确性", () => {
    const text = "# 一\n\n# 二\n\n# 三\n";
    const outline = extractDocOutline(text, 2);
    expect(outline).toHaveLength(2);
    expect(text.slice(outline[1]!.offset).startsWith("# 二")).toBe(true);
    expect(hasHeadings(outline)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { normalizeMaterialCategory, setMaterialCategoryInContent } from "./material-category";

describe("素材分类落盘改写", () => {
  it("已有 frontmatter：新增 category 行，其余键与正文逐字保留", () => {
    const raw = "---\ntitle: 人物小传\n---\n\n她的故事。\n";
    expect(setMaterialCategoryInContent(raw, "character")).toBe(
      "---\ntitle: 人物小传\ncategory: character\n---\n\n她的故事。\n"
    );
  });

  it("已有 category 行：原地替换，不重复插入", () => {
    const raw = "---\ntitle: 卡\ncategory: other\n---\n正文";
    expect(setMaterialCategoryInContent(raw, "plot")).toBe(
      "---\ntitle: 卡\ncategory: plot\n---\n正文"
    );
  });

  it("没有 frontmatter：在最前面补一段，原文原样接上", () => {
    expect(setMaterialCategoryInContent("纯文本素材", "draft")).toBe(
      "---\ncategory: draft\n---\n\n纯文本素材"
    );
  });

  it("CRLF 输入归一为 LF 后按同一形状改写", () => {
    expect(setMaterialCategoryInContent("---\r\ntitle: x\r\n---\r\n正文", "gimmick")).toBe(
      "---\ntitle: x\ncategory: gimmick\n---\n正文"
    );
  });

  it("只有开栏没有闭栏：不猜，按没有 frontmatter 处理并原样保留原文", () => {
    expect(setMaterialCategoryInContent("---\n正文而已", "plot")).toBe(
      "---\ncategory: plot\n---\n\n---\n正文而已"
    );
  });

  it("空 frontmatter（---\\n---）：直接补一行，不多插空行", () => {
    expect(setMaterialCategoryInContent("---\n---\n正文", "plot")).toBe(
      "---\ncategory: plot\n---\n正文"
    );
  });

  it("非法分类值一律按「其他素材」写，不把脏值落盘", () => {
    expect(normalizeMaterialCategory("乱写")).toBe("other");
    expect(setMaterialCategoryInContent("---\ntitle: x\n---\n", "乱写")).toContain(
      "category: other"
    );
  });
});

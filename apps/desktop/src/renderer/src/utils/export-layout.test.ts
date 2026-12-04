import { describe, expect, it } from "vitest";
import type { ExportableDoc } from "@mochen/fs-store/export-shared";
import {
  buildExportLayout,
  parseLayoutBlocks,
  LAYOUT_TOC_ENTRIES_PER_PAGE,
  type LayoutPage
} from "./export-layout";
import type { VolumeOutlineSource } from "./writing-stats";

function doc(relPath: string, title: string, content: string): ExportableDoc {
  return { relPath, kind: "chapter", title, content };
}

function outline(relPath: string, title: string, chapterTitles: string[]): VolumeOutlineSource {
  return { relPath, title, chapterTitles };
}

function pagesWithHeading(pages: LayoutPage[], level: 1 | 2, title: string): LayoutPage[] {
  return pages.filter((page) =>
    page.blocks.some(
      (block) => block.kind === "heading" && block.level === level && block.text === title
    )
  );
}

describe("parseLayoutBlocks", () => {
  it("剥 frontmatter，认出标题 / 段落 / 引用 / 列表 / 代码 / 分隔线", () => {
    const blocks = parseLayoutBlocks(
      [
        "---",
        "title: 第一章",
        "---",
        "# 小标题",
        "",
        "第一段",
        "还是第一段",
        "",
        "> 引用一句",
        "- 列表一项",
        "```",
        "const a = 1;",
        "```",
        "---"
      ].join("\n")
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      "heading",
      "paragraph",
      "quote",
      "list",
      "code",
      "divider"
    ]);
    expect(blocks[1]?.text).toBe("第一段\n还是第一段");
    expect(blocks[0]?.level).toBe(1);
    expect(blocks[4]?.text).toBe("const a = 1;");
  });
});

describe("buildExportLayout · 分卷与目录", () => {
  it("没有卷纲时整本按章排，不摆假卷名", () => {
    const layout = buildExportLayout({
      docs: [doc("chapters/01.md", "第一章", "甲"), doc("chapters/02.md", "第二章", "乙")],
      options: { includeMeta: false }
    });
    expect(layout.toc.map((entry) => [entry.level, entry.title])).toEqual([
      [2, "第一章"],
      [2, "第二章"]
    ]);
    expect(layout.pages.some((page) => page.volumeTitle !== null)).toBe(false);
    expect(pagesWithHeading(layout.pages, 1, "未分卷")).toEqual([]);
  });

  it("有卷纲时按卷分组，标题逐字相同的章归进第一卷", () => {
    const layout = buildExportLayout({
      docs: [
        doc("chapters/01.md", "第一章", "甲"),
        doc("chapters/02.md", "第二章", "乙"),
        doc("chapters/03.md", "番外", "丙")
      ],
      outlines: [outline("volumes/a.md", "第一卷", ["第一章", "第二章"])],
      options: { includeMeta: false }
    });
    expect(layout.toc.map((entry) => [entry.level, entry.title])).toEqual([
      [1, "第一卷"],
      [2, "第一章"],
      [2, "第二章"],
      [1, "未归卷"],
      [2, "番外"]
    ]);
    expect(pagesWithHeading(layout.pages, 1, "第一卷")).toHaveLength(1);
    expect(pagesWithHeading(layout.pages, 1, "未归卷")).toHaveLength(1);
  });

  it("目录里的页码就是标题块所在页", () => {
    const layout = buildExportLayout({
      docs: [
        doc("chapters/01.md", "第一章", "甲".repeat(1200)),
        doc("chapters/02.md", "第二章", "乙".repeat(1200))
      ],
      options: { includeMeta: false, charsPerPage: 500 }
    });
    for (const entry of layout.toc) {
      const level = entry.level;
      const pages = pagesWithHeading(layout.pages, level, entry.title);
      expect(
        pages.map((page) => page.number),
        entry.title
      ).toContain(entry.page);
    }
  });

  it("扉页与目录页把正文页码往后推，目录仍是终值", () => {
    const layout = buildExportLayout({
      docs: [doc("chapters/01.md", "第一章", "甲")],
      meta: { title: "测试书", lines: ["当前阶段：正文"] },
      options: { includeMeta: true }
    });
    expect(layout.pages[0]).toMatchObject({ number: 1, kind: "cover" });
    expect(layout.pages[1]).toMatchObject({ number: 2, kind: "toc" });
    const firstChapter = pagesWithHeading(layout.pages, 2, "第一章")[0];
    expect(firstChapter?.number).toBe(3);
    expect(layout.toc[0]?.page).toBe(3);
  });

  it("目录超过一页就分页，正文页码跟着推", () => {
    const count = LAYOUT_TOC_ENTRIES_PER_PAGE + 1;
    const docs = Array.from({ length: count }, (_, index) =>
      doc(`chapters/${index}.md`, `第${index + 1}章`, "正文")
    );
    const layout = buildExportLayout({ docs, options: { includeMeta: false } });
    const tocPages = layout.pages.filter((page) => page.kind === "toc");
    expect(tocPages).toHaveLength(2);
    expect(layout.pages.filter((page) => page.kind === "content")[0]?.number).toBe(3);
  });
});

describe("buildExportLayout · 分页", () => {
  it("一章从新页起，长章按每页字数切开但不丢块", () => {
    const long = Array.from(
      { length: 6 },
      (_, index) => `第${index + 1}段${"字".repeat(200)}`
    ).join("\n\n");
    const layout = buildExportLayout({
      docs: [doc("chapters/01.md", "长章", long), doc("chapters/02.md", "短章", "一句")],
      options: { includeMeta: false, charsPerPage: 450 }
    });
    const longPages = layout.pages.filter((page) => page.chapterTitle === "长章");
    expect(longPages.length).toBeGreaterThan(1);
    const paragraphs = longPages.flatMap((page) =>
      page.blocks.filter((block) => block.kind === "paragraph").map((block) => block.text)
    );
    expect(paragraphs).toHaveLength(6);
    const shortPage = layout.pages.find((page) => page.chapterTitle === "短章");
    expect(shortPage?.blocks[0]?.text).toBe("短章");
  });

  it("空选时给一句中文，不给壳页面", () => {
    const layout = buildExportLayout({
      docs: [],
      meta: { title: "测试书", lines: [] },
      options: { includeMeta: true }
    });
    expect(layout.pages).toEqual([]);
    expect(layout.emptyNote).toContain("没有可预览的章节");
    expect(layout.chapterCount).toBe(0);
  });
});

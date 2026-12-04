import { describe, expect, it } from "vitest";
import {
  chapterFrontmatter,
  defaultSplitTitle,
  mergeChapterBodies,
  splitChapterText,
  unusedChapterPath
} from "./chapter-ops";

describe("splitChapterText", () => {
  it("在切点切成两段，前半段保留 frontmatter，后半段从正文开始", () => {
    const content = "---\ntitle: 雨夜\n---\n\n第一段。\n\n第二段。\n";
    const offset = content.indexOf("第二段");
    const result = splitChapterText(content, offset)!;
    expect(result.head).toContain("title: 雨夜");
    expect(result.head).toContain("第一段。");
    expect(result.head).not.toContain("第二段。");
    expect(result.tail.startsWith("第二段。")).toBe(true);
  });

  it("切点落在行首之外的空白里也不会留下半截空行", () => {
    const content = "甲。\n\n乙。";
    const result = splitChapterText(content, 3)!; // 指向第二个换行之后
    expect(result.head).toBe("甲。\n");
    expect(result.tail).toBe("乙。");
  });

  it("切点前后只有空白 ⇒ null（不造空章）", () => {
    expect(splitChapterText("正文。", 0)).toBeNull();
    expect(splitChapterText("正文。", 3)).toBeNull();
    expect(splitChapterText("正文。", 99)).toBeNull();
  });
});

describe("mergeChapterBodies", () => {
  it("把下一篇的正文接到本篇后面，并剥掉它的 frontmatter", () => {
    const current = "---\ntitle: 一\n---\n\n甲。\n";
    const next = "---\ntitle: 二\n---\n\n乙。\n";
    const merged = mergeChapterBodies(current, next);
    expect(merged).toContain("甲。");
    expect(merged).toContain("乙。");
    expect(merged.match(/title:/g)).toHaveLength(1);
    expect(merged.startsWith("---\ntitle: 一\n---\n")).toBe(true);
  });

  it("下一篇只有 frontmatter 时不留下空行堆", () => {
    expect(mergeChapterBodies("甲。\n", "---\ntitle: 二\n---\n\n")).toBe("甲。\n");
  });
});

describe("chapterFrontmatter / defaultSplitTitle", () => {
  it("标题里的换行被压成空格，围栏形状与新建模板一致", () => {
    expect(chapterFrontmatter("雨夜\n上")).toBe("---\ntitle: 雨夜 上\n---\n\n");
    expect(chapterFrontmatter("  雨夜  ")).toBe("---\ntitle: 雨夜\n---\n\n");
  });

  it("默认续名", () => {
    expect(defaultSplitTitle("第七章")).toBe("第七章（续）");
  });
});

describe("unusedChapterPath", () => {
  it("重名时依次往后加序号，不覆盖已有文件", () => {
    const first = unusedChapterPath("第七章（续）", [])!;
    expect(first.title).toBe("第七章（续）");
    const second = unusedChapterPath("第七章（续）", [first.relPath])!;
    expect(second.title).toBe("第七章（续） 2");
    expect(second.relPath).not.toBe(first.relPath);
  });

  it("起不出文件名时返回 null", () => {
    expect(unusedChapterPath("   ", [])).toBeNull();
  });
});

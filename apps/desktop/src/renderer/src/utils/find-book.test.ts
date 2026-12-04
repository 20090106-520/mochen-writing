import { describe, expect, it } from "vitest";
import {
  bookReplacePreview,
  chapterReplacePreview,
  collectPositions,
  expandReplacement,
  findInDocs,
  findRegExp,
  previewOne
} from "./find-book";

const OPTIONS = { caseSensitive: false, useRegex: false, wholeWord: false };

describe("findRegExp", () => {
  it("空查询没有正则：面板据此显示无匹配", () => {
    expect(findRegExp("", OPTIONS)).toBeNull();
  });

  it("字面档会转义元字符：找「1.5」不会命中「1x5」", () => {
    const re = findRegExp("1.5", OPTIONS)!;
    expect(collectPositions("1.5 米和 1x5 米", re)).toEqual([{ start: 0, end: 3 }]);
  });

  it("正则档照原样解释；写坏时退回字面匹配，不炸成空结果", () => {
    const good = findRegExp("小(明|红)", { ...OPTIONS, useRegex: true })!;
    expect(collectPositions("小明和小红", good)).toHaveLength(2);
    const broken = findRegExp("([", { ...OPTIONS, useRegex: true })!;
    expect(collectPositions("这里是 ([", broken)).toHaveLength(1);
  });

  it("区分大小写与全词都跟着选项走", () => {
    const sensitive = findRegExp("Abc", { ...OPTIONS, caseSensitive: true })!;
    expect(collectPositions("abc Abc", sensitive)).toHaveLength(1);
    const whole = findRegExp("cat", { ...OPTIONS, wholeWord: true })!;
    expect(collectPositions("cat category", whole)).toHaveLength(1);
  });
});

describe("expandReplacement", () => {
  it("正则档保留 $1 组引用", () => {
    const re = findRegExp("(小)(明)", { ...OPTIONS, useRegex: true })!;
    expect(expandReplacement("小明", re, "$2$1", true)).toBe("明小");
  });

  it("字面档把 $ 原样落进正文", () => {
    const re = findRegExp("小明", OPTIONS)!;
    expect(expandReplacement("小明", re, "$1", false)).toBe("$1");
  });
});

describe("预览", () => {
  it("单处预览给出命中上下文与替换后的同一段上下文", () => {
    const position = { start: 2, end: 4 };
    const search = findRegExp("小明", OPTIONS)!;
    const item = previewOne("他叫小明，走了。", position, search, "阿明", false);
    expect(item.before).toContain("小明");
    expect(item.after).toContain("阿明");
    expect(item.lineNumber).toBe(1);
  });

  it("本章预览按上限截断，但调用方仍能用 matchCount 报总数", () => {
    const search = findRegExp("a", OPTIONS)!;
    const positions = collectPositions("a a a a", search);
    const items = chapterReplacePreview("a a a a", positions, "a", "b", OPTIONS, 2);
    expect(items).toHaveLength(2);
  });
});

describe("findInDocs", () => {
  const docs = [
    {
      relPath: "chapters/01.md",
      title: "第一章",
      kind: "chapter",
      content: "小明走了。\n小明又回来了。"
    },
    { relPath: "chapters/02.md", title: "第二章", kind: "chapter", content: "这里没有。" }
  ];

  it("跨篇收集命中，行号是篇内行号，上下文不跨行", () => {
    const hits = findInDocs(docs, "小明", OPTIONS);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ docTitle: "第一章", lineNumber: 1, matchText: "小明" });
    expect(hits[1]).toMatchObject({ lineNumber: 2 });
    expect(hits[0]!.beforeContext).not.toContain("\n");
  });

  it("上限封顶，超出部分不列", () => {
    const hits = findInDocs(
      [{ relPath: "a.md", title: "a", kind: "chapter", content: "x x x x x" }],
      "x",
      OPTIONS,
      3
    );
    expect(hits).toHaveLength(3);
  });

  it("空查询没有命中", () => {
    expect(findInDocs(docs, "", OPTIONS)).toEqual([]);
  });

  it("全书替换预览标出来源篇名", () => {
    const hits = findInDocs(docs, "小明", OPTIONS);
    const items = bookReplacePreview(hits, "阿明");
    expect(items[0]).toMatchObject({ source: "第一章", lineNumber: 1 });
    expect(items[0]!.after).toContain("阿明");
  });
});

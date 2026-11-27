import { describe, expect, it } from "vitest";
import type { DocRef } from "@mochen/contracts";
import { activeRelationChapter } from "./relation-chapter";

function doc(relPath: string, kind: DocRef["kind"], title: string): DocRef {
  return { relPath, kind, title } as DocRef;
}

const docs = [doc("chapters/01.md", "chapter", "潮声"), doc("outline/卷一.md", "outline", "卷一")];

describe("关系图跟当前章：当前文稿落在哪一章", () => {
  it("打开章节正文 ⇒ 给出章序与标题", () => {
    expect(activeRelationChapter("chapters/01.md", docs, ["chapters/01.md"])).toEqual({
      at: { active: "chapters/01.md", order: ["chapters/01.md"] },
      title: "潮声"
    });
  });

  it("打开大纲、书架或没开文稿 ⇒ 没有章上下文，回基础关系", () => {
    expect(activeRelationChapter("outline/卷一.md", docs, ["chapters/01.md"])).toBeUndefined();
    expect(activeRelationChapter("", docs, ["chapters/01.md"])).toBeUndefined();
    expect(activeRelationChapter(null, docs, ["chapters/01.md"])).toBeUndefined();
  });

  it("路径在 docs 里但不是章节 ⇒ 也不算", () => {
    expect(
      activeRelationChapter("chapters/01.md", [doc("chapters/01.md", "material", "素材")], [])
    ).toBeUndefined();
  });
});

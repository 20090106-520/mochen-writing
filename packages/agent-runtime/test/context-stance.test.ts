import { describe, expect, it } from "vitest";
import { findProfile, type BibleEntry } from "@mochen/contracts";
import { assembleContext } from "../src/context.js";

/**
 * 作者立场（stance）进上下文（2026-12-05）。
 *
 * 单独一个文件而不是并进 `context.test.ts`：那一份已经贴着 800 行的行数预算
 * （tools/check-source-line-budget.mjs），而这一族只有两条判据——「本章没提到也装」与
 * 「不被相关性挤掉」，夹具也只需要一章正文。
 */

const DOCS = [
  { relPath: "chapters/01-开篇.md", kind: "chapter", title: "开篇" },
  { relPath: "outline/全书.md", kind: "outline", title: "全书大纲" }
];

const CONTENTS: Record<string, string> = {
  "chapters/01-开篇.md": "林夜在码头遇见苏晚。",
  "outline/全书.md": "三卷。"
};

function entry(over: Partial<BibleEntry> & Pick<BibleEntry, "id" | "type" | "title">): BibleEntry {
  return { content: "", createdAt: 0, updatedAt: 0, tags: [], ...over };
}

function assemble(bible: readonly BibleEntry[], bibleCorpus: string) {
  return assembleContext({
    profile: findProfile("lead-writer")!,
    activeDocRelPath: "chapters/01-开篇.md",
    docs: DOCS,
    contents: CONTENTS,
    pinned: [],
    bible,
    bibleCorpus,
    chapterOrder: ["chapters/01-开篇.md"]
  });
}

const paths = (items: { relPath: string }[]): string[] => items.map((one) => one.relPath);

describe("作者立场（stance）进上下文", () => {
  it("本章一个字没提到也照样装，且排在所有设定最前", () => {
    const stance = entry({
      id: "s1",
      type: "stance",
      title: "对权力的看法",
      content: "谁都在抢那把椅子，我只想写抢椅子的人怎么变成椅子。"
    });
    const 林夜 = entry({ id: "c1", type: "character", title: "林夜", content: "码头守夜人。" });
    const result = assemble([林夜, stance], "林夜在码头遇见苏晚。");
    const biblePaths = paths(result.items).filter((one) => one.startsWith("bible:"));
    expect(biblePaths[0]).toBe("bible:stance:s1");
    const item = result.items.find((one) => one.relPath === "bible:stance:s1");
    expect(item?.kind).toBe("world");
    expect(item?.text).toContain("作者立场：对权力的看法");
    // 立场不是资料：正文那一格念成「主张」，不降格成「设定」。
    expect(item?.text).toContain("主张：谁都在抢那把椅子");
    expect(result.bibleOmitted).toBeUndefined();
  });

  it("不被相关性挤掉：额度被本章真要用的设定占满时它仍然在", () => {
    const long = (title: string) => `${title}的设定：${"设".repeat(700)}`;
    const matched = [
      entry({ id: "c1", type: "character", title: "林夜", content: long("林夜") }),
      entry({ id: "l1", type: "location", title: "码头", content: long("码头") }),
      entry({ id: "c2", type: "character", title: "苏晚", content: long("苏晚") })
    ];
    const unused = entry({
      id: "c3",
      type: "character",
      title: "沈砚",
      content: `沈砚的设定：${"冷".repeat(300)}`
    });
    const stance = entry({
      id: "s1",
      type: "stance",
      title: "对权力的看法",
      content: "我站在被抢的人一边。"
    });
    const result = assemble([...matched, unused, stance], "林夜在码头遇见苏晚。");
    const biblePaths = paths(result.items).filter((one) => one.startsWith("bible:"));
    expect(biblePaths).toContain("bible:stance:s1");
    expect(biblePaths).not.toContain("bible:character:c3");
  });
});

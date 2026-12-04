import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { BookDoc } from "../types/book-doc";
import { SEARCH_HIT_LIMIT, useSearchStore } from "./useSearchStore";

/**
 * 全文搜索的命中上下文与历史（2026-12-02）。
 *
 * 这里钉的是两个**实测过的**坏形状：
 * ① `beforeContext` 的三元缺括号——命中前面有字时整段上下文被吞成只剩「…」；
 * ② 搜索历史按原样去重，而检索本身不分大小写，于是「Foo」与「foo」会并排两条。
 */

function doc(relPath: string, content: string, title = relPath): BookDoc {
  return { relPath, kind: "chapter", title, content };
}

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("beforeContext：命中前面的上下文必须真的出现在结果里", () => {
  it("前面超过 30 字时，省略号后面要带上那 30 字，而不是只剩一个省略号", () => {
    const prefix = "甲".repeat(40);
    const store = useSearchStore();
    const result = store.search([doc("chapters/01.md", `${prefix}关键字后面`)], "关键字");
    expect(result.hits).toHaveLength(1);
    const hit = result.hits[0]!;
    expect(hit.beforeContext.startsWith("…甲")).toBe(true);
    expect(hit.beforeContext).toContain("甲".repeat(30));
    expect(hit.afterContext).toBe("后面");
  });

  it("命中就在行首：没有省略号，上下文是空串", () => {
    const store = useSearchStore();
    const hit = store.search([doc("chapters/01.md", "关键字后面")], "关键字").hits[0]!;
    expect(hit.beforeContext).toBe("");
  });

  it("前面不足 30 字：整段前缀都在，且不加省略号", () => {
    const store = useSearchStore();
    const hit = store.search([doc("chapters/01.md", "开头关键字结尾")], "关键字").hits[0]!;
    expect(hit.beforeContext).toBe("开头");
  });
});

describe("200 条上限：撞上限时必须能说「可能还有更多」", () => {
  it("命中数超过上限：只带 200 条回来，truncated=true", () => {
    const store = useSearchStore();
    const result = store.search([doc("chapters/01.md", "关键字".repeat(250))], "关键字");
    expect(result.hits).toHaveLength(SEARCH_HIT_LIMIT);
    expect(result.totalHits).toBe(SEARCH_HIT_LIMIT);
    expect(result.truncated).toBe(true);
  });

  it("没撞上限：truncated=false，不会平白警告", () => {
    const store = useSearchStore();
    const result = store.search([doc("chapters/01.md", "关键字只有一处")], "关键字");
    expect(result.hits).toHaveLength(1);
    expect(result.truncated).toBe(false);
  });
});

describe("搜索历史去重：与检索同一档（大小写不敏感）", () => {
  it("「Foo」搜过再搜「foo」，历史只留最新那一条，不并排两条", () => {
    const store = useSearchStore();
    store.search([doc("chapters/01.md", "foo bar")], "Foo");
    store.search([doc("chapters/01.md", "foo bar")], "foo");
    expect(store.searchHistory).toEqual(["foo"]);
  });
});

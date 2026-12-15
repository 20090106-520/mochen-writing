/**
 * 启动会话恢复（2026-12-13）：这份文件此前一条用例都没有，本轮补上「恢复成功 / 没有书 /
 * 开书失败 / 有书无章 / 中途抛错」五档，外加新加的那句回执（onRestored）——
 * 引导靠它在「这次启动确实接回了书」时退场，发早了（开书失败）就会把新用户的引导吞掉。
 */
import { describe, expect, it, vi } from "vitest";
import type { DocRef, RecentBookEntry } from "@mochen/contracts";
import {
  firstChapterRelPathOf,
  restoreLastSession,
  type SessionRestoreDeps
} from "./session-restore";

const BOOK: RecentBookEntry = {
  rootPath: "C:/books/测试",
  title: "测试",
  lastOpenedAt: "2026-12-13T00:00:00.000Z"
};

function chapterOf(relPath: string): DocRef {
  return { relPath, kind: "chapter", title: relPath };
}

/** 造一份可观察的依赖：`calls` 记调用顺序，「回执是不是在开章之前」靠它判。 */
function makeDeps(opts: {
  books?: RecentBookEntry[];
  opened?: boolean;
  docs?: DocRef[];
  chapterOrder?: string[];
  listThrows?: boolean;
}) {
  const calls: string[] = [];
  const deps: SessionRestoreDeps = {
    listRecent: vi.fn(async () => {
      if (opts.listThrows === true) throw new Error("盘坏了");
      return { books: opts.books ?? [] };
    }),
    open: vi.fn(async () => {
      calls.push("open");
      return opts.opened ?? true;
    }),
    clearNotice: vi.fn(() => {
      calls.push("clearNotice");
    }),
    docs: () => opts.docs ?? [],
    chapterOrder: () => opts.chapterOrder ?? [],
    openDoc: vi.fn(async (relPath: string) => {
      calls.push("openDoc:" + relPath);
    }),
    onRestored: vi.fn(() => {
      calls.push("onRestored");
    })
  };
  return { deps, calls };
}

describe("restoreLastSession（启动静默恢复）", () => {
  it("恢复成功：先发回执、再开排序后的第一章", async () => {
    const { deps, calls } = makeDeps({
      books: [BOOK],
      docs: [chapterOf("a.md"), chapterOf("b.md")],
      chapterOrder: ["b.md", "a.md"]
    });

    await restoreLastSession(deps);

    expect(deps.open).toHaveBeenCalledWith(BOOK.rootPath);
    expect(deps.onRestored).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["open", "onRestored", "openDoc:b.md"]);
  });

  it("没有最近作品：连开书都不试，也不发回执（新用户第一次启动就靠这一档）", async () => {
    const { deps } = makeDeps({ books: [] });

    await restoreLastSession(deps);

    expect(deps.open).not.toHaveBeenCalled();
    expect(deps.onRestored).not.toHaveBeenCalled();
    expect(deps.openDoc).not.toHaveBeenCalled();
  });

  it("开书失败：静音失败文案，且不发回执（发早了会把新用户的引导吞掉）", async () => {
    const { deps, calls } = makeDeps({ books: [BOOK], opened: false });

    await restoreLastSession(deps);

    expect(calls).toEqual(["open", "clearNotice"]);
    expect(deps.onRestored).not.toHaveBeenCalled();
    expect(deps.openDoc).not.toHaveBeenCalled();
  });

  it("有书但没有章节：仍发回执，只是不开标签", async () => {
    const { deps, calls } = makeDeps({ books: [BOOK], docs: [] });

    await restoreLastSession(deps);

    expect(calls).toEqual(["open", "onRestored"]);
    expect(deps.openDoc).not.toHaveBeenCalled();
  });

  it("恢复途中抛错：自己吞掉并静音，不让启动冒出一条错误通知", async () => {
    const { deps } = makeDeps({ listThrows: true });

    await expect(restoreLastSession(deps)).resolves.toBeUndefined();

    expect(deps.clearNotice).toHaveBeenCalledTimes(1);
    expect(deps.onRestored).not.toHaveBeenCalled();
  });

  it("清单顶上那条已确认不在：跳过去接下一本活书，不发一次注定 ENOENT 的打开", async () => {
    const dead: RecentBookEntry = { ...BOOK, rootPath: "C:/books/删掉的", missing: true };
    const alive: RecentBookEntry = { ...BOOK, rootPath: "C:/books/还在的", title: "还在的" };
    const { deps, calls } = makeDeps({ books: [dead, alive], docs: [chapterOf("一.md")] });

    await restoreLastSession(deps);

    expect(deps.open).toHaveBeenCalledTimes(1);
    expect(deps.open).toHaveBeenCalledWith(alive.rootPath);
    expect(calls).toEqual(["open", "onRestored", "openDoc:一.md"]);
  });

  it("清单全是已确认不在的：当作没有最近作品，连一次开书都不试", async () => {
    const { deps } = makeDeps({
      books: [
        { ...BOOK, rootPath: "C:/books/甲的", missing: true },
        { ...BOOK, rootPath: "C:/books/乙的", missing: true }
      ]
    });

    await restoreLastSession(deps);

    expect(deps.open).not.toHaveBeenCalled();
    expect(deps.onRestored).not.toHaveBeenCalled();
    expect(deps.clearNotice).not.toHaveBeenCalled();
  });
});

describe("firstChapterRelPathOf（恢复落点的唯一判据）", () => {
  it("按 chapterOrder 取第一章正文，设定稿不参与", () => {
    const setting: DocRef = { relPath: "setting.md", kind: "worldview", title: "设定" };
    const docs = [chapterOf("二.md"), setting, chapterOf("一.md")];

    expect(firstChapterRelPathOf(docs, ["一.md", "二.md"])).toBe("一.md");
  });

  it("一章都没有（空书 / 只有设定稿）返回 null", () => {
    const setting: DocRef = { relPath: "setting.md", kind: "worldview", title: "设定" };

    expect(firstChapterRelPathOf([setting], [])).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useStoryBibleStore } from "./useStoryBibleStore";
import { resetBookDataFlushers } from "../composables/bookDataRegistry";
import { createBookDataHarness, type BookDataHarness } from "./book-data-test-harness";

/**
 * 设定回收站（2026-12-01）：删 = 搬进回收站，还原 = 搬回原条目，彻底删 = 回收站里也消失。
 * 盘上那份 `story-bible-trash` 与 `story-bible` 走同一条 useBookFileData 通路，
 * 这里钉的是「删完之后两盘各是什么」。
 */
let fx: BookDataHarness;

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  fx = createBookDataHarness();
});

afterEach(() => {
  resetBookDataFlushers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("设定回收站", () => {
  it("删除只搬进回收站：设定库空了、回收站里有原条目", async () => {
    const bible = useStoryBibleStore();
    await fx.switchBook("/book-a");
    const entry = bible.addEntry("character", "林夜", "主角", { aliases: ["夜"] });
    bible.removeEntry(entry.id);

    expect(bible.entries).toEqual([]);
    expect(bible.recentTrashEntries.map((item) => item.entry.id)).toEqual([entry.id]);
    expect(bible.recentTrashEntries[0]?.entry.aliases).toEqual(["夜"]);
  });

  it("删除落盘：story-bible 写空表，story-bible-trash 写原条目", async () => {
    fx.diskOf("/book-a").set(
      "story-bible",
      JSON.stringify([
        {
          id: "a1",
          type: "item",
          title: "断水刀",
          content: "武器",
          createdAt: 1,
          updatedAt: 1,
          tags: []
        }
      ])
    );
    const bible = useStoryBibleStore();
    await fx.switchBook("/book-a");
    expect(bible.entries.map((entry) => entry.id)).toEqual(["a1"]);
    bible.removeEntry("a1");
    await vi.advanceTimersByTimeAsync(1_000);
    await fx.settle();

    const byKey = new Map(fx.writes.map((write) => [write.key, JSON.parse(write.json)]));
    expect(byKey.get("story-bible")).toEqual([]);
    expect((byKey.get("story-bible-trash") as { entry: { id: string } }[])[0]?.entry.id).toBe("a1");
  });

  it("还原把原条目逐字搬回来，回收站里那条消失", async () => {
    const bible = useStoryBibleStore();
    await fx.switchBook("/book-a");
    const entry = bible.addEntry("character", "林夜", "主角");
    bible.removeEntry(entry.id);

    expect(bible.restoreTrashEntry(entry.id)).toBeNull();
    expect(bible.entries.map((item) => item.id)).toEqual([entry.id]);
    expect(bible.entries[0]?.content).toBe("主角");
    expect(bible.trashEntries).toEqual([]);
  });

  it("同 id 已存在时拒绝还原，给一句人话", async () => {
    const bible = useStoryBibleStore();
    await fx.switchBook("/book-a");
    const entry = bible.addEntry("character", "林夜", "主角");
    bible.removeEntry(entry.id);
    bible.entries.push({ ...entry, content: "新写的" });

    expect(bible.restoreTrashEntry(entry.id)).toContain("同 id");
    expect(bible.entries).toHaveLength(1);
    expect(bible.trashEntries).toHaveLength(1);
  });

  it("彻底删除后回收站里也没有了", async () => {
    const bible = useStoryBibleStore();
    await fx.switchBook("/book-a");
    const entry = bible.addEntry("character", "林夜", "主角");
    bible.removeEntry(entry.id);

    expect(bible.purgeTrashEntry(entry.id)).toBe(true);
    expect(bible.trashEntries).toEqual([]);
    expect(bible.entries).toEqual([]);
  });
});

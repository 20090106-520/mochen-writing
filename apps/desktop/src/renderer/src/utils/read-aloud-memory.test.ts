import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadReadAloudMemory,
  readAloudDocKey,
  readAloudSpotOf,
  READ_ALOUD_DEFAULT_RATE,
  READ_ALOUD_MEMORY_KEY,
  READ_ALOUD_MEMORY_LIMIT,
  resolveReadAloudSpot,
  saveReadAloudRate,
  saveReadAloudSpot,
  type ReadAloudStorage
} from "./read-aloud-memory";

function memoryStorage(seed?: string): ReadAloudStorage & { raw(): string | null } {
  const values = new Map<string, string>();
  if (seed !== undefined) values.set(READ_ALOUD_MEMORY_KEY, seed);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    raw: () => values.get(READ_ALOUD_MEMORY_KEY) ?? null
  };
}

describe("read-aloud-memory：听稿记住上次句与语速（2026-11-26）", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("文稿钥匙由书根 + relPath 合成：分隔符与大小写归一，缺一边就不记", () => {
    expect(readAloudDocKey("C:\\Books\\A\\", "Chapters\\01.MD")).toBe("c:/books/a|chapters/01.md");
    expect(readAloudDocKey("C:/Books/A", "chapters/01.md")).toBe("c:/books/a|chapters/01.md");
    expect(readAloudDocKey("", "chapters/01.md")).toBe("");
    expect(readAloudDocKey("C:/Books/A", "")).toBe("");
  });

  it("语速只有一份：存过就读回来；不在四档里的坏值一律退回 1×", () => {
    const storage = memoryStorage();
    expect(loadReadAloudMemory(storage).rate).toBe(READ_ALOUD_DEFAULT_RATE);
    saveReadAloudRate(storage, 1.5);
    expect(loadReadAloudMemory(storage).rate).toBe(1.5);
    saveReadAloudRate(storage, 1.13);
    expect(loadReadAloudMemory(storage).rate).toBe(1.5);
    storage.setItem(READ_ALOUD_MEMORY_KEY, JSON.stringify({ rate: 3, spots: {} }));
    expect(loadReadAloudMemory(storage).rate).toBe(READ_ALOUD_DEFAULT_RATE);
  });

  it("位置按文稿存：换一篇不会拿错上次那句", () => {
    const storage = memoryStorage();
    saveReadAloudSpot(storage, "book-a|chapters/01.md", { at: 3, text: "第三句。" });
    saveReadAloudSpot(storage, "book-a|chapters/02.md", { at: 7, text: "第七句。" });
    expect(readAloudSpotOf(storage, "book-a|chapters/01.md")).toEqual({
      at: 3,
      text: "第三句。"
    });
    expect(readAloudSpotOf(storage, "book-a|chapters/02.md")?.at).toBe(7);
    expect(readAloudSpotOf(storage, "book-b|chapters/01.md")).toBeNull();
  });

  it("坏 JSON / 坏条目都不抛：能认的留下，认不得的丢掉", () => {
    const storage = memoryStorage("{ 不是 json");
    expect(loadReadAloudMemory(storage)).toEqual({ rate: 1, spots: {} });

    storage.setItem(
      READ_ALOUD_MEMORY_KEY,
      JSON.stringify({
        rate: 1.2,
        spots: {
          good: { at: 2, text: "好句。", updatedAt: 10 },
          badAt: { at: -1, text: "负号。", updatedAt: 20 },
          emptyText: { at: 0, text: "   ", updatedAt: 30 },
          notRecord: "不是对象"
        }
      })
    );
    const memory = loadReadAloudMemory(storage);
    expect(memory.rate).toBe(1.2);
    expect(Object.keys(memory.spots)).toEqual(["good"]);
  });

  it("最多留 40 篇：新写的留下，最旧的被挤掉", () => {
    const storage = memoryStorage();
    let clock = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => clock++);
    for (let at = 0; at < READ_ALOUD_MEMORY_LIMIT + 5; at += 1)
      saveReadAloudSpot(storage, `book-${at}`, { at, text: `第 ${at} 句。` });
    const memory = loadReadAloudMemory(storage);
    expect(Object.keys(memory.spots)).toHaveLength(READ_ALOUD_MEMORY_LIMIT);
    expect(readAloudSpotOf(storage, "book-0")).toBeNull();
    expect(readAloudSpotOf(storage, `book-${READ_ALOUD_MEMORY_LIMIT + 4}`)?.at).toBe(
      READ_ALOUD_MEMORY_LIMIT + 4
    );
  });

  it("对回句子：原处原句最优先；前面补段就按原文找；改了几个字认开头", () => {
    const spot = { at: 1, text: "他把门推开，屋里没有人。" };
    expect(resolveReadAloudSpot(["开场。", spot.text, "尾句。"], spot)).toBe(1);
    expect(resolveReadAloudSpot(["新补的一段。", "开场。", spot.text], spot)).toBe(2);
    expect(resolveReadAloudSpot(["开场。", "他把门推开，屋里一个人也没有。"], spot)).toBe(1);
  });

  it("找不到就从头：不给一个可能念错句子的序号", () => {
    expect(resolveReadAloudSpot(["完全不同的稿子。"], { at: 0, text: "旧句子。" })).toBe(-1);
    expect(resolveReadAloudSpot(["短句。"], { at: 0, text: "短句。" })).toBe(0);
    expect(resolveReadAloudSpot([], { at: 0, text: "短句。" })).toBe(-1);
    expect(resolveReadAloudSpot(["一句。"], null)).toBe(-1);
  });
});

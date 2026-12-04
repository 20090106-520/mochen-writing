import { describe, expect, it } from "vitest";
import { bibleTrashEntryOf, normalizeBibleTrash, sortTrashLatestFirst } from "./bible-trash";
import type { BibleEntry } from "@mochen/contracts";

function entry(overrides: Partial<BibleEntry> = {}): BibleEntry {
  return {
    id: "b1",
    type: "character",
    title: "林夜",
    content: "主角",
    createdAt: 1,
    updatedAt: 2,
    tags: ["主线"],
    ...overrides
  };
}

describe("设定回收站的形状", () => {
  it("原样保住条目字段与删除时间", () => {
    const trash = bibleTrashEntryOf(entry({ aliases: ["夜"] }), new Date("2026-12-01T00:00:00Z"));
    const normalized = normalizeBibleTrash([trash]);
    expect(normalized?.[0]?.entry).toMatchObject(entry({ aliases: ["夜"] }));
    expect(normalized?.[0]?.trashedAt).toBe("2026-12-01T00:00:00.000Z");
  });

  it("坏一条就判整份读不懂，不悄悄丢条目", () => {
    expect(
      normalizeBibleTrash([{ entry: entry(), trashedAt: "2026-12-01" }, { entry: 42 }])
    ).toBeNull();
    expect(normalizeBibleTrash({})).toBeNull();
    expect(normalizeBibleTrash([{ entry: entry(), trashedAt: 3 }])).toBeNull();
  });

  it("最近删的排在前面", () => {
    const older = { entry: entry({ id: "a" }), trashedAt: "2026-12-01T00:00:00.000Z" };
    const newer = { entry: entry({ id: "b" }), trashedAt: "2026-12-02T00:00:00.000Z" };
    expect(sortTrashLatestFirst([older, newer]).map((item) => item.entry.id)).toEqual(["b", "a"]);
  });
});

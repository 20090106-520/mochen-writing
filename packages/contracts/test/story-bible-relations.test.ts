import { describe, expect, it } from "vitest";
import { normalizeBibleEntries, type BibleEntry } from "../src/index.js";

function base(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "c1",
    type: "character",
    title: "林夜",
    content: "",
    createdAt: 0,
    updatedAt: 0,
    tags: [],
    ...extra
  };
}

describe("人物关系（2026-11-26）的形状校验", () => {
  it("老存档没有 relations ⇒ 照常读，不带这一格", () => {
    const entries = normalizeBibleEntries([base()]) as BibleEntry[];
    expect(entries).toHaveLength(1);
    expect(entries[0]?.relations).toBeUndefined();
  });

  it("完整一条关系：对象 id、类型、对方是否知情、变化", () => {
    const entries = normalizeBibleEntries([
      base({
        relations: [
          {
            targetId: " c2 ",
            kind: "ally",
            known: false,
            change: "从同船到分道"
          }
        ]
      })
    ]) as BibleEntry[];
    expect(entries[0]?.relations).toEqual([
      { targetId: "c2", kind: "ally", known: false, change: "从同船到分道" }
    ]);
  });

  it("空表视同没写：不留下一个永远为空的 relations", () => {
    const entries = normalizeBibleEntries([base({ relations: [] })]) as BibleEntry[];
    expect(entries[0]?.relations).toBeUndefined();
  });

  it("关系表里有读不懂的一条 ⇒ 整份判 null（不悄悄丢那一条再覆盖盘上文件）", () => {
    const bad = [
      { targetId: "c2", kind: "盟友", known: true },
      { targetId: "", kind: "ally", known: true },
      { targetId: "c2", kind: "ally", known: "yes" },
      { targetId: "c2", kind: "ally", known: true, change: 42 },
      { targetId: "c2", kind: "ally" }
    ];
    for (const relation of bad) {
      expect(
        normalizeBibleEntries([base({ relations: [relation] })]),
        JSON.stringify(relation)
      ).toBeNull();
    }
    expect(normalizeBibleEntries([base({ relations: "ally" })])).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { normalizeBibleEntries, relationStateAt, type BibleEntry } from "../src/index.js";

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

  it("按章变化：章路径、类型、知情、备注都留下，空备注不带", () => {
    const entries = normalizeBibleEntries([
      base({
        relations: [
          {
            targetId: "c2",
            kind: "ally",
            known: true,
            stages: [
              { chapter: " chapters/03-翻脸.md ", kind: "rival", known: false, note: "刀兵相见" },
              { chapter: "chapters/05-和解.md", kind: "ally", known: true, note: "" }
            ]
          }
        ]
      })
    ]) as BibleEntry[];
    expect(entries[0]?.relations?.[0]?.stages).toEqual([
      { chapter: "chapters/03-翻脸.md", kind: "rival", known: false, note: "刀兵相见" },
      { chapter: "chapters/05-和解.md", kind: "ally", known: true }
    ]);
  });

  it("按章变化读不懂 ⇒ 整份判 null；空表视同没写", () => {
    const badStages = [
      "chapters/03.md",
      [{ kind: "rival", known: false }],
      [{ chapter: "", kind: "rival", known: false }],
      [{ chapter: "chapters/03.md", kind: "盟友", known: false }],
      [{ chapter: "chapters/03.md", kind: "rival", known: "no" }],
      [{ chapter: "chapters/03.md", kind: "rival", known: false, note: 42 }]
    ];
    for (const stages of badStages) {
      expect(
        normalizeBibleEntries([
          base({ relations: [{ targetId: "c2", kind: "ally", known: true, stages }] })
        ]),
        JSON.stringify(stages)
      ).toBeNull();
    }

    const empty = normalizeBibleEntries([
      base({ relations: [{ targetId: "c2", kind: "ally", known: true, stages: [] }] })
    ]) as BibleEntry[];
    expect(empty[0]?.relations?.[0]?.stages).toBeUndefined();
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

describe("关系在第几章是什么样（2026-11-27 下沉到 contracts）", () => {
  const relation = {
    targetId: "c2",
    kind: "ally" as const,
    known: true,
    change: "从同船到分道",
    stages: [
      { chapter: "chapters/01.md", kind: "rival" as const, known: false, note: "翻脸" },
      { chapter: "chapters/03.md", kind: "ally" as const, known: true, note: "和解" }
    ]
  };

  it("当前章取章序 ≤ 它的最后一条阶段：第 1 章翻脸、第 3 章和解", () => {
    const order = ["chapters/01.md", "chapters/02.md", "chapters/03.md"];
    expect(relationStateAt(relation, { active: "chapters/01.md", order })).toEqual({
      kind: "rival",
      known: false,
      fromLabel: "从第1章起",
      note: "翻脸"
    });
    expect(relationStateAt(relation, { active: "chapters/03.md", order })).toEqual({
      kind: "ally",
      known: true,
      fromLabel: "从第3章起",
      note: "和解"
    });
  });

  it("阶段还在后面的章、或当前文稿不在章序里 ⇒ 回基础关系，不提前剧透", () => {
    const order = ["chapters/01.md", "chapters/02.md", "chapters/03.md"];
    expect(relationStateAt(relation, { active: "chapters/00.md", order })).toEqual({
      kind: "ally",
      known: true,
      note: "从同船到分道"
    });
    expect(relationStateAt(relation, { active: "outline/卷一.md", order })).toEqual({
      kind: "ally",
      known: true,
      note: "从同船到分道"
    });
    expect(relationStateAt(relation, undefined)).toEqual({
      kind: "ally",
      known: true,
      note: "从同船到分道"
    });
  });
});

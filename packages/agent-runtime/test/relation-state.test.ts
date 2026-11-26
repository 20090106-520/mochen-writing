/**
 * 关系随章变化的纯判据（2026-11-26）：从 context.test 拆出来，既守住 800 行，
 * 也让「第几章看哪条」单独可测。装配文字仍由 context.test 那两条钉住。
 */
import { describe, expect, it } from "vitest";
import type { BibleRelation } from "@mochen/contracts";
import { relationStateAt } from "../src/relation-state.js";

const ORDER = ["chapters/01.md", "chapters/02.md", "chapters/03.md", "chapters/04.md"];

function relation(extra: Partial<BibleRelation> = {}): BibleRelation {
  return { targetId: "c2", kind: "ally", known: true, change: "基础变化", ...extra };
}

describe("relationStateAt · 当前章看到的是哪一段", () => {
  it("没过章 / 没在章序里：用基础关系，不猜后面", () => {
    const base = relationStateAt(relation(), undefined);
    expect(base).toMatchObject({ kind: "ally", known: true, note: "基础变化" });
    expect(base.fromLabel).toBeUndefined();

    const outside = relationStateAt(relation(), { active: "outline/全书.md", order: ORDER });
    expect(outside).toMatchObject({ kind: "ally", known: true, note: "基础变化" });
  });

  it("取当前章及之前最后一条：第 3 章看第 2 章的变化，看不到第 4 章的和解", () => {
    const withStages = relation({
      stages: [
        { chapter: "chapters/02.md", kind: "rival", known: false, note: "翻脸" },
        { chapter: "chapters/04.md", kind: "ally", known: true, note: "和解" }
      ]
    });
    const at3 = relationStateAt(withStages, { active: "chapters/03.md", order: ORDER });
    expect(at3).toMatchObject({
      kind: "rival",
      known: false,
      note: "翻脸",
      fromLabel: "从第2章起"
    });

    const at4 = relationStateAt(withStages, { active: "chapters/04.md", order: ORDER });
    expect(at4).toMatchObject({ kind: "ally", known: true, note: "和解", fromLabel: "从第4章起" });
  });

  it("同一章写了两条：后写那条生效，不让先写的静默吃掉后写的", () => {
    const sameChapter = relation({
      stages: [
        { chapter: "chapters/02.md", kind: "rival", known: false, note: "先写" },
        { chapter: "chapters/02.md", kind: "ally", known: true, note: "后写" }
      ]
    });
    const state = relationStateAt(sameChapter, { active: "chapters/03.md", order: ORDER });
    expect(state).toMatchObject({
      kind: "ally",
      known: true,
      note: "后写",
      fromLabel: "从第2章起"
    });
  });

  it("阶段没写备注：不拿基础 change 冒充这一段的变化", () => {
    const state = relationStateAt(
      relation({ stages: [{ chapter: "chapters/01.md", kind: "rival", known: false }] }),
      { active: "chapters/02.md", order: ORDER }
    );
    expect(state.kind).toBe("rival");
    expect(state.note).toBeUndefined();
  });

  it("阶段指向的章不在章序：跳过它，仍用基础关系", () => {
    const state = relationStateAt(
      relation({ stages: [{ chapter: "chapters/99.md", kind: "rival", known: false }] }),
      { active: "chapters/03.md", order: ORDER }
    );
    expect(state).toMatchObject({ kind: "ally", known: true, note: "基础变化" });
  });
});

/**
 * 关系在第几章是什么样（2026-11-26 随章变化）。
 *
 * 从 context.ts 拆出来，只为守住单文件 800 行：判据仍是「章序 ≤ 当前章的最后一
 * 条 stages」，没有别的读法。
 */
import type { BibleRelation, BibleRelationKind } from "@mochen/contracts";

export interface RelationChapter {
  active: string;
  order: readonly string[];
}

export interface RelationState {
  kind: BibleRelationKind;
  known: boolean;
  note?: string;
  /** 只在阶段生效时给：「从第 3 章起」。 */
  fromLabel?: string;
}

function baseState(relation: BibleRelation): RelationState {
  return {
    kind: relation.kind,
    known: relation.known,
    ...(relation.change === undefined ? {} : { note: relation.change })
  };
}

export function relationStateAt(
  relation: BibleRelation,
  chapter: RelationChapter | undefined
): RelationState {
  if (chapter === undefined) return baseState(relation);
  const activeIndex = chapter.order.indexOf(chapter.active);
  // 当前文稿不在章序里（书架/大纲这类非章节文稿）就用基础关系，不猜。
  if (activeIndex < 0) return baseState(relation);

  let best: { stage: NonNullable<BibleRelation["stages"]>[number]; index: number } | null = null;
  for (const stage of relation.stages ?? []) {
    const index = chapter.order.indexOf(stage.chapter);
    if (index < 0 || index > activeIndex) continue;
    // 同一章写了两条时取**后写那条**：编辑器是往后追加的，后写即作者最新意图。
    // 体检会把同章重复报出来；这里只负责不让先写的那条把后写的哑掉。
    if (best === null || index >= best.index) best = { stage, index };
  }
  if (best === null) return baseState(relation);

  return {
    kind: best.stage.kind,
    known: best.stage.known,
    fromLabel: `从第${best.index + 1}章起`,
    ...(best.stage.note === undefined ? {} : { note: best.stage.note })
  };
}

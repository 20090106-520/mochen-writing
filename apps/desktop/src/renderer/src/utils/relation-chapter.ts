/**
 * 当前文稿落在章序的哪里（2026-11-27 关系图跟章）。
 *
 * 关系图与详情清单只在**当前打开的是章节正文**时按章取阶段；书架、大纲、设定库
 * 这类非章节文稿没有「第几章」可言，一律回基础关系，不猜。
 */
import type { DocRef, RelationChapter } from "@mochen/contracts";

export interface ActiveRelationChapter {
  at: RelationChapter;
  title: string;
}

export function activeRelationChapter(
  activeRelPath: string | null | undefined,
  docs: readonly DocRef[],
  order: readonly string[]
): ActiveRelationChapter | undefined {
  if (activeRelPath === null || activeRelPath === undefined || activeRelPath === "") {
    return undefined;
  }
  const doc = docs.find((one) => one.relPath === activeRelPath && one.kind === "chapter");
  if (doc === undefined) return undefined;
  return {
    at: { active: activeRelPath, order },
    title: doc.title
  };
}

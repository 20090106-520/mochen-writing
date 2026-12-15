import { readFile } from "node:fs/promises";
import path from "node:path";
import type { DocRef } from "@mochen/contracts";

/**
 * 大纲兜底（2026-12-05）。
 *
 * 章级任务单原先只从「本轮上下文的 outline 条目」里找当前章；但写作范围可以不带大纲，
 * 这时明明盘上有卷纲，任务单却会静默消失。装配前若上下文里一份大纲都没有，
 * 就从磁盘把大纲 / 分卷文稿读回来，作为兜底候选。
 *
 * 只在大纲缺席时读：上下文已经带了大纲就不重复读盘，也不产生两份候选。
 * 读不到按空数组降级——少一句任务单，不该让整轮写作失败。
 */
export async function loadOutlineTexts(
  root: string | null,
  docs: readonly DocRef[]
): Promise<string[]> {
  if (root === null) return [];
  const candidates = docs.filter((doc) => doc.kind === "outline" || doc.kind === "volume");
  if (candidates.length === 0) return [];
  const texts = await Promise.all(
    candidates.map((doc) =>
      readFile(path.join(root, ...doc.relPath.split("/")), "utf8").catch(() => null)
    )
  );
  return texts.filter((text): text is string => text !== null);
}

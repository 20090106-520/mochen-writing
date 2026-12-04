/**
 * 章节拆分 / 合并的纯判定（2026-12-01）。
 *
 * 真正碰盘的通路在 store 里（读 → 写 → 移入回收站），但「切在哪、切完两边长什么样、
 * 合并时要不要剥掉下一篇的 frontmatter」是能脱离 Electron 单测的规则，
 * 住在这里就不会出现「拆分对话框切一套、AI 那条路切另一套」。
 */
import { planDocRelPath, splitFrontmatter } from "@mochen/contracts";

export interface SplitChapterResult {
  /** 前半段（保留原 frontmatter 与标题）。 */
  head: string;
  /** 后半段（不含 frontmatter；将来会配一份新的标题围栏）。 */
  tail: string;
}

/**
 * 在 `offset` 处切开。两个边界都收紧：
 * - 切点前只有空白 ⇒ 前半段是空章，拒绝（返回 null 由调用方说人话）；
 * - 切点后只有空白 ⇒ 后半段是空章，同样拒绝。
 *
 * 换行统一成 LF：盘上的稿子是 LF（`normalizeNewlines` 在读取链上做过一次），
 * 这里不重复做归一，只保证拼出来的两段首尾没有多余空行。
 */
export function splitChapterText(content: string, offset: number): SplitChapterResult | null {
  const safe = Math.min(Math.max(Math.trunc(offset), 0), content.length);
  const rawHead = content.slice(0, safe);
  const rawTail = content.slice(safe);
  if (rawHead.trim() === "" || rawTail.trim() === "") return null;
  return {
    head: `${rawHead.replace(/\s+$/, "")}\n`,
    tail: rawTail.replace(/^\s+/, "")
  };
}

/** 新章的 frontmatter：只带标题，与 `docTemplate` 的形状一致（拆出来的章不再抄一遍元数据）。 */
export function chapterFrontmatter(title: string): string {
  const clean = title.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  return `---\ntitle: ${clean}\n---\n\n`;
}

/**
 * 合并：把 `next` 的正文接到 `current` 后面。
 * 下一篇的 frontmatter **必须剥掉**——两段 `---` 围栏拼在一起，读盘时会把后半截当成正文里的横线，
 * 章末摘要与字数统计都会跟着错。
 */
export function mergeChapterBodies(current: string, next: string): string {
  const nextBody = splitFrontmatter(next).body.trim();
  const head = current.replace(/\s+$/, "");
  return nextBody === "" ? `${head}\n` : `${head}\n\n${nextBody}\n`;
}

/** 拆分时给新章起的默认名；用户可在对话框里改。 */
export function defaultSplitTitle(title: string): string {
  return `${title}（续）`;
}

/**
 * 给新章找一个还没被占用的相对路径。
 *
 * 同名时依次试「标题 2」「标题 3」……而不是静默覆盖：`createDoc` 本身也会拒重名，
 * 但用户看到的是一句「已经存在」，还得自己改名再拆一次。这里先把可用名字挑好。
 */
export function unusedChapterPath(
  title: string,
  existingRelPaths: readonly string[]
): { relPath: string; title: string } | null {
  const taken = new Set(existingRelPaths);
  for (let index = 0; index < 50; index += 1) {
    const candidate = index === 0 ? title : `${title} ${index + 1}`;
    const relPath = planDocRelPath("chapter", candidate);
    if (relPath === null) return null;
    if (!taken.has(relPath)) return { relPath, title: candidate };
  }
  return null;
}

/**
 * 全书设定记忆复核（2026-12-15）：对应长期记忆类插件（deja-vu / graph-memory / dsh-memory-evolve）里
 * 最有用的一件事——**哪些设定写了、却很久没在正文里露面**。
 *
 * 【它做什么、不做什么】
 * 只做可复核的统计：设定条目的名称与别名逐章扫一遍，记下命中次数、首次/最后一次出现的章，
 * 把「从未出现」与「超过 N 章没再出现」的条目挑出来，连同近期最常被提到的条目一起摆给作者。
 * 它**不**判断剧情好坏，也不下"这个设定有矛盾"的结论——矛盾判断留给模型按清单逐条去查。
 *
 * 【为什么用别名一起扫】人物常被叫简称（「阿青」），只扫 `title` 会把大半出场漏成「从未出现」。
 * 匹配按最长词优先且不重叠：名称与别名有包含关系时（`林青` / `林青禾`）同一处只算一次。
 * 单字名（一个字的人名 / 物品名）不参与扫描——全篇命中太多，统计就成了噪声。
 *
 * 判定全在这里（`.vue` 不进类型程序，单测只测这一份）；面板只管读章、摆表与填输入框。
 */
import type { BibleEntryType } from "@mochen/contracts";

/** 超过这么多章没再出现在正文里，就算「久未出场」，进复核清单。 */
export const SETTING_MEMORY_FORGOTTEN_CHAPTERS = 12;

export const NO_BIBLE_FOR_MEMORY =
  "设定库还没有条目——先去「故事圣经」建几条人物、地点或物品，再回来复核。";
export const NO_CHAPTER_FOR_MEMORY = "这本书还没有读到章节正文——写完几章再回来复核设定记忆。";

export type SettingMemoryStatus = "never" | "forgotten" | "recent";

export const MEMORY_STATUS_LABEL: Record<SettingMemoryStatus, string> = {
  never: "从未出现",
  forgotten: "久未出场",
  recent: "近期在场"
};

export interface MemoryEntryInput {
  id: string;
  type: BibleEntryType;
  title: string;
  content?: string;
  aliases?: readonly string[];
}

export interface MemoryChapterInput {
  relPath: string;
  title: string;
  /** 正文（已剥 frontmatter）。 */
  content: string;
}

export interface SettingMemoryMention {
  id: string;
  type: BibleEntryType;
  title: string;
  hits: number;
  /** 首次 / 最后一次出现的章序号（0 起）；从未出现为 -1。 */
  firstChapter: number;
  lastChapter: number;
  lastChapterTitle: string;
  /** 最后一次出现之后又过了多少章；从未出现为 -1。 */
  chaptersSinceLast: number;
  status: SettingMemoryStatus;
}

export interface SettingMemoryReport {
  chapterCount: number;
  entryCount: number;
  totalMentions: number;
  threshold: number;
  /** 全部条目：从未出现 → 久未出场 → 近期在场；同档里越久没露面的排越前。 */
  entries: SettingMemoryMention[];
  /** 需要复核的（从未出现 + 久未出场）。 */
  attention: SettingMemoryMention[];
  /** 近期最常被提到的前 5 条。 */
  topUsed: SettingMemoryMention[];
  neverCount: number;
  forgottenCount: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 一条设定在正文里被提到几次：名称与别名按最长优先、不重叠地扫。 */
export function countSettingMentions(
  text: string,
  title: string,
  aliases: readonly string[] = []
): number {
  const terms: string[] = [];
  for (const raw of [title, ...aliases]) {
    const term = raw.trim();
    if (term.length < 2 || terms.includes(term)) continue;
    terms.push(term);
  }
  if (terms.length === 0 || text === "") return 0;
  terms.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(terms.map(escapeRegExp).join("|"), "g");
  return (text.match(pattern) ?? []).length;
}

export interface ReviewMemoryOptions {
  threshold?: number;
}

export function reviewSettingMemory(
  entries: readonly MemoryEntryInput[],
  chapters: readonly MemoryChapterInput[],
  options: ReviewMemoryOptions = {}
): SettingMemoryReport {
  const threshold = Math.max(1, Math.round(options.threshold ?? SETTING_MEMORY_FORGOTTEN_CHAPTERS));
  const chapterCount = chapters.length;
  const mentions: SettingMemoryMention[] = entries.map((entry) => {
    let hits = 0;
    let firstChapter = -1;
    let lastChapter = -1;
    chapters.forEach((chapter, index) => {
      const found = countSettingMentions(chapter.content, entry.title, entry.aliases ?? []);
      if (found <= 0) return;
      hits += found;
      if (firstChapter === -1) firstChapter = index;
      lastChapter = index;
    });
    const chaptersSinceLast = lastChapter === -1 ? -1 : chapterCount - 1 - lastChapter;
    const status: SettingMemoryStatus =
      hits === 0 ? "never" : chaptersSinceLast >= threshold ? "forgotten" : "recent";
    return {
      id: entry.id,
      type: entry.type,
      title: entry.title,
      hits,
      firstChapter,
      lastChapter,
      lastChapterTitle: lastChapter === -1 ? "" : (chapters[lastChapter]?.title ?? ""),
      chaptersSinceLast,
      status
    };
  });

  const rank: Record<SettingMemoryStatus, number> = { never: 0, forgotten: 1, recent: 2 };
  const sorted = [...mentions].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    if (a.status === "recent") return b.hits - a.hits || a.title.localeCompare(b.title);
    return (
      (a.chaptersSinceLast === -1 ? -2 : -a.chaptersSinceLast) -
      (b.chaptersSinceLast === -1 ? -2 : -b.chaptersSinceLast)
    );
  });
  const recent = mentions.filter((item) => item.status === "recent");
  return {
    chapterCount,
    entryCount: entries.length,
    totalMentions: mentions.reduce((sum, item) => sum + item.hits, 0),
    threshold,
    entries: sorted,
    attention: sorted.filter((item) => item.status !== "recent"),
    topUsed: [...recent]
      .sort((a, b) => b.hits - a.hits || a.title.localeCompare(b.title))
      .slice(0, 5),
    neverCount: mentions.filter((item) => item.status === "never").length,
    forgottenCount: mentions.filter((item) => item.status === "forgotten").length
  };
}

/** 复核清单 → 输入框里的一段提问；让模型按三档给结论、顺手指出互相矛盾的描述。 */
export function formatMemoryPrompt(report: SettingMemoryReport): string {
  const lines: string[] = [
    `【设定记忆复核】全书 ${report.chapterCount} 章、设定库 ${report.entryCount} 条，共命中 ${report.totalMentions} 次。`
  ];
  if (report.attention.length === 0) {
    lines.push(
      `设定库里的条目最近都在正文里露过面（超过 ${report.threshold} 章没出现才算久未出场）。`
    );
  } else {
    lines.push(
      `以下 ${report.attention.length} 条设定超过 ${report.threshold} 章没在正文里出现，或从未出现；请逐条判断该补戏、该归档，还是只是暂时退场：`
    );
    for (const item of report.attention.slice(0, 12)) {
      const tail =
        item.hits === 0
          ? "从未出现"
          : `出现过 ${item.hits} 次，最后一次在《${item.lastChapterTitle}》，之后已过 ${item.chaptersSinceLast} 章`;
      lines.push(`- 【${MEMORY_STATUS_LABEL[item.status]}】${item.title}（${tail}）`);
    }
    if (report.attention.length > 12) {
      lines.push(`- ……另有 ${report.attention.length - 12} 条未列出，面板里能看全。`);
    }
  }
  if (report.topUsed.length > 0) {
    lines.push(
      `近期最常被提到的：${report.topUsed.map((item) => `${item.title}×${item.hits}`).join("、")}。`
    );
  }
  lines.push(
    "输出要求：按「补戏 / 归档 / 暂不处理」三档给每条结论，并指出哪些条目之间可能有互相矛盾的描述。"
  );
  return lines.join("\n");
}

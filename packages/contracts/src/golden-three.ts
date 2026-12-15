/**
 * 黄金三章诊断的**规则层**（2026-12-15 移植自 akira399/dsh-novel-writer，MIT）。
 *
 * 【这一份是干什么的】网文开篇前三章的结构自查：字数达标、对话占比、章末钩子、
 * 第一章开场钩子、设定灌输（连续无对话长段）、冲突信号词密度；按六维各记 0–100，
 * 总分 = 各维均分。纯函数、离线可跑、不出网、不写盘。
 *
 * 【口径按墨宸自己的两枚真身改过，不另抄一套】
 * - 字数用 `proseCharCount`（非空白码点），与文稿树 `DocRef.chars` 同一口径；
 *   源插件量的是含空白的 `text.length`，在墨宸里会与列表上的字数对不上。
 * - 对话占比用 `dialogueBalance(text).ratio`（引号内字数 ÷ 非空白总字数），与体检第六类
 *   「对话占比」同源；不另写一遍引号配对。两条判定线 5% / 70% 照搬源插件，是这条规则的
 *   起报线，不是 `DIALOGUE_BALANCE` 的 3% / 65%——两处量的是同一件事，判的是不同场合。
 *
 * 【已知边界，不掩盖】
 * - 这是**启发式**规则层：悬念词 / 冲突词靠词表命中，没命中不等于真没冲突，命中了也不等于
 *   写得好；「主角亮相」这一维规则层不判（源插件就是固定 100，留给模型读完正文自己看），
 *   所以这个分数只用于快速定位，不是终判、不进任何闸。
 * - 字数目标默认 2000–4000 字/章（源插件 `wordTargets` 的默认量级）；每本书可以不同，
 *   调用方可以传 `wordTarget` 覆盖。超下限与超上限都给提醒，与源插件一致。
 */

import { dialogueBalance } from "./dialogue.js";
import { proseCharCount } from "./text.js";

/** 默认诊断前几章：黄金三章。 */
export const GOLDEN_THREE_DEFAULT_COUNT = 3;

/** 默认每章字数目标（闭区间），照源插件 `wordTargets` 的量级。 */
export const GOLDEN_THREE_WORD_TARGET = { min: 2000, max: 4000 } as const;

/** 六个维度，顺序即回执展示顺序（规则层全部会记分；「主角亮相」规则层不判、固定 100）。 */
export const GOLDEN_THREE_DIMENSIONS = [
  "开场钩子",
  "主角亮相",
  "冲突引入",
  "爽点密度",
  "章末悬念",
  "设定灌输"
] as const;
export type GoldenThreeDimension = (typeof GOLDEN_THREE_DIMENSIONS)[number];

/** 问题严重度：error = 必改（结构硬伤），warning = 提醒。 */
export type GoldenThreeSeverity = "error" | "warning";

export interface GoldenThreeChapter {
  /** 第几章（从 1 起）；只有 `no === 1` 才检查「开场钩子」。 */
  no: number;
  title: string;
  text: string;
}

export interface GoldenThreeIssue {
  severity: GoldenThreeSeverity;
  /** 触发规则 id：rule-wordcount / rule-dialogue / rule-hook / rule-opening / rule-infodump / rule-conflict。 */
  rule: string;
  chapter: number;
  /** 原文证据（截断）。 */
  evidence: string;
  /** 可执行建议。 */
  advice: string;
}

export interface GoldenThreeReport {
  /** 覆盖章节号列表。 */
  chapters: number[];
  /** 总分 0–100（六维均分）。 */
  score: number;
  dimensions: Record<GoldenThreeDimension, number>;
  issues: GoldenThreeIssue[];
  /** 本次用的每章字数目标。 */
  wordTarget: { min: number; max: number };
}

export interface GoldenThreeOptions {
  /** 每章字数目标（闭区间）；缺省 2000–4000。 */
  wordTarget?: { min: number; max: number };
  /** 诊断前几章；缺省 3。 */
  count?: number;
}

/** 悬念/冲突信号词（章末钩子与冲突引入检测用），照源插件词表。 */
const HOOK_WORDS = [
  "突然",
  "竟然",
  "怎么可能",
  "难道",
  "究竟",
  "只见",
  "却见",
  "猛然",
  "赫然",
  "不妙",
  "危险",
  "完了"
] as const;
const CONFLICT_WORDS = [
  "杀",
  "怒",
  "敌",
  "危险",
  "逃",
  "追",
  "仇",
  "挑战",
  "打",
  "死",
  "血",
  "战",
  "恨"
] as const;
const STRONG_PUNCT = /[！？!?]/;

function tail(text: string, length: number): string {
  return text.trimEnd().slice(-length);
}

function isDialogue(text: string): boolean {
  return /["“「『]/.test(text);
}

/**
 * 章末钩子判定：结尾 80 字内有没有引号对白 / 悬念词 / 冲突词 / 强烈标点。
 * 与源插件 `hasChapterHook` 同口径。
 */
export function hasChapterHook(text: string): boolean {
  const tailText = tail(text, 80);
  return (
    isDialogue(tailText) ||
    HOOK_WORDS.some((word) => tailText.includes(word)) ||
    CONFLICT_WORDS.some((word) => tailText.includes(word)) ||
    STRONG_PUNCT.test(tailText)
  );
}

function emptyDimensions(value = 100): Record<GoldenThreeDimension, number> {
  return {
    开场钩子: value,
    主角亮相: value,
    冲突引入: value,
    爽点密度: value,
    章末悬念: value,
    设定灌输: value
  };
}

interface ChapterDiagnosis {
  issues: GoldenThreeIssue[];
  hits: Record<GoldenThreeDimension, number>;
}

function diagnoseChapter(
  chapter: GoldenThreeChapter,
  wordTarget: { min: number; max: number }
): ChapterDiagnosis {
  const issues: GoldenThreeIssue[] = [];
  const hits = emptyDimensions(100);
  const text = chapter.text;
  const chars = proseCharCount(text);
  const ratio = dialogueBalance(text).ratio;

  // 1. 字数达标（闭区间）
  if (chars < wordTarget.min) {
    issues.push({
      severity: "warning",
      rule: "rule-wordcount",
      chapter: chapter.no,
      evidence: `本章 ${chars} 字（目标 ${wordTarget.min}-${wordTarget.max}）`,
      advice: `本章字数不足，需扩写至 ${wordTarget.min} 字以上（补冲突/细节/对话，勿注水）`
    });
    hits.爽点密度 -= 15;
  } else if (chars > wordTarget.max) {
    issues.push({
      severity: "warning",
      rule: "rule-wordcount",
      chapter: chapter.no,
      evidence: `本章 ${chars} 字，超过上限 ${wordTarget.max}`,
      advice: "本章超长，检查是否有拖沓段落，建议拆分或压缩"
    });
  }

  // 2. 对话占比（5%–70% 之外提醒）
  if (ratio < 0.05 && chars > 200) {
    issues.push({
      severity: "warning",
      rule: "rule-dialogue",
      chapter: chapter.no,
      evidence: `对话占比约 ${Math.round(ratio * 100)}%（建议 ≥5%）`,
      advice: "本章对话过少，节奏易沉闷；至少安排一次有目的的对话推进情节"
    });
    hits.爽点密度 -= 10;
  } else if (ratio > 0.7) {
    issues.push({
      severity: "warning",
      rule: "rule-dialogue",
      chapter: chapter.no,
      evidence: `对话占比约 ${Math.round(ratio * 100)}%（建议 ≤70%）`,
      advice: "对话占比过高，注意动作与描写穿插"
    });
  }

  // 3. 章末钩子（结尾 80 字）
  if (!hasChapterHook(text) && text.trim().length > 100) {
    issues.push({
      severity: "error",
      rule: "rule-hook",
      chapter: chapter.no,
      evidence: `章末：${tail(text, 40)}`,
      advice: "章末必须有具体钩子：悬念（威胁逼近/真相一角/人物反常）或冲突升级，禁止平淡收尾"
    });
    hits.章末悬念 -= 40;
  }

  // 4. 开场钩子（仅第一章：3 行内有没有进入事件）
  if (chapter.no === 1) {
    const opening = text.slice(0, 150);
    const hasOpeningHook =
      STRONG_PUNCT.test(opening) ||
      CONFLICT_WORDS.some((word) => opening.includes(word)) ||
      isDialogue(opening);
    if (!hasOpeningHook && opening.trim().length > 30) {
      issues.push({
        severity: "error",
        rule: "rule-opening",
        chapter: chapter.no,
        evidence: `开头：${opening.slice(0, 60)}`,
        advice: "黄金三章要求 3 行内进入事件：用动作/冲突/反常开局，先写事件再补背景"
      });
      hits.开场钩子 -= 40;
    }
  }

  // 5. 设定灌输：连续无对话长段（≥3 段、每段 >120 字）
  let silentRun = 0;
  let silentRunStart = 0;
  for (const [lineIndex, line] of text.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    if (isDialogue(trimmed)) {
      silentRun = 0;
      continue;
    }
    if (trimmed.length > 120) {
      silentRun += 1;
      if (silentRun === 1) silentRunStart = lineIndex;
    } else {
      silentRun = 0;
    }
    if (silentRun >= 3) {
      issues.push({
        severity: "warning",
        rule: "rule-infodump",
        chapter: chapter.no,
        evidence: `连续 ${silentRun} 段无对话的长段落（起始行 ${silentRunStart + 1}）`,
        advice: "设定应通过事件/对话呈现（show, don't tell），把说明拆散并绑定角色动作"
      });
      hits.设定灌输 -= 25;
      break;
    }
  }

  // 6. 冲突信号词密度（按章计）
  const conflictCount = CONFLICT_WORDS.reduce(
    (sum, word) => sum + (text.split(word).length - 1),
    0
  );
  if (conflictCount < 2 && chars > 500) {
    issues.push({
      severity: "warning",
      rule: "rule-conflict",
      chapter: chapter.no,
      evidence: `本章冲突信号词仅 ${conflictCount} 处`,
      advice: "每章至少一个冲突事件（利益/立场/力量对抗），纯日常推进会让读者流失"
    });
    hits.冲突引入 -= 15;
  }

  return { issues, hits };
}

/**
 * 诊断前 N 章（默认 3 章），规则层评分必出。
 * 维度分会按章平均（每章都给六维记一次分），总分 = 六维均分，四舍五入取 0–100。
 */
export function goldenThreeOf(
  chapters: readonly GoldenThreeChapter[],
  options: GoldenThreeOptions = {}
): GoldenThreeReport {
  const wordTarget = options.wordTarget ?? GOLDEN_THREE_WORD_TARGET;
  const want = Math.max(0, Math.floor(options.count ?? GOLDEN_THREE_DEFAULT_COUNT));
  const targets = chapters.slice(0, want);
  const issues: GoldenThreeIssue[] = [];
  const sum = emptyDimensions(0);

  for (const chapter of targets) {
    const one = diagnoseChapter(chapter, wordTarget);
    issues.push(...one.issues);
    for (const dimension of GOLDEN_THREE_DIMENSIONS) sum[dimension] += one.hits[dimension];
  }

  const dimensions = emptyDimensions(0);
  let total = 0;
  for (const dimension of GOLDEN_THREE_DIMENSIONS) {
    const value = targets.length > 0 ? Math.max(0, Math.round(sum[dimension] / targets.length)) : 0;
    dimensions[dimension] = value;
    total += value;
  }
  const score =
    targets.length > 0
      ? Math.max(0, Math.min(100, Math.round(total / GOLDEN_THREE_DIMENSIONS.length)))
      : 0;

  return {
    chapters: targets.map((chapter) => chapter.no),
    score,
    dimensions,
    issues,
    wordTarget: { min: wordTarget.min, max: wordTarget.max }
  };
}

/** 单章的字数 / 对话占比（回执用；诊断本身已算过一遍，这里不重算判定）。 */
export function goldenThreeChapterStats(chapter: GoldenThreeChapter): {
  chars: number;
  dialogueRatio: number;
} {
  return {
    chars: proseCharCount(chapter.text),
    dialogueRatio: dialogueBalance(chapter.text).ratio
  };
}

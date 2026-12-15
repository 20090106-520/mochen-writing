import { assertSafeRelPath, readDocFile } from "@mochen/fs-store";
import {
  GOLDEN_THREE_DEFAULT_COUNT,
  GOLDEN_THREE_DIMENSIONS,
  GOLDEN_THREE_WORD_TARGET,
  goldenThreeChapterStats,
  goldenThreeOf,
  type DocRef,
  type GoldenThreeChapter
} from "@mochen/contracts";
import type { ToolOutcome } from "@mochen/agent-runtime";

/**
 * `diagnose_golden3` 的真身（2026-12-15）：黄金三章诊断的**只读**规则层。
 *
 * 【为什么单独一个文件】宿主 `doc-tools-host.ts` 贴着 800 行的行数预算
 * （tools/check-source-line-budget.mjs），与 `doc-tools-search.ts` / `doc-tools-vitality.ts`
 * 同一种拆法：宿主只转交来源与参数，判据与措辞都住在这里。
 *
 * 【纪律：分数不是终判】判据与评分全部在 contracts 的 `goldenThreeOf`（移植自
 * akira399/dsh-novel-writer，MIT）：字数、对话占比、章末钩子、第一章开场钩子、设定灌输、
 * 冲突信号词密度。它一个字节都不落盘、不过任何闸；「主角亮相」这一维规则层不判、固定 100，
 * 回执里明写这一句，免得模型把 100 当满分。看完分数要改哪儿仍由模型读正文判断，
 * 改稿只走 propose_patch。
 *
 * 【路径纪律】默认只取 `docs()` 里的 chapter；显式给 `docs` 也一律过 `assertSafeRelPath`，
 * 与 `read_doc` / `check_vitality` 同一条边界——只读工具也不许读书目录之外的文件。
 */
export interface GoldenThreeDeps {
  root(): string | null;
  docs(): DocRef[];
}

/** 一次最多看多少章：黄金三章默认 3，允许用户指定更大的范围，但不让模型拉整本。 */
const MAX_CHAPTERS = 10;

const RULE_LABELS: Record<string, string> = {
  "rule-wordcount": "字数",
  "rule-dialogue": "对话占比",
  "rule-hook": "章末缺钩子",
  "rule-opening": "第一章开场没进事件",
  "rule-infodump": "设定灌输",
  "rule-conflict": "冲突偏少"
};

/** 数字参数：模型可能给数字也可能给数字字符串；缺省/空串/认不出的一律回 null。 */
function intArg(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? Math.floor(value) : null;
}

function sentence(text: string): string {
  const trimmed = text.trim();
  return /[。．.!?！？…]$/.test(trimmed) ? trimmed : `${trimmed}。`;
}

/** 章号：文件名以数字开头就认那个数（`05-…` 是第五章），否则按位置顺数。 */
function chapterNoOf(relPath: string, fallback: number): number {
  const base = relPath.split("/").pop() ?? "";
  const match = /^(\d+)/.exec(base);
  if (match !== null) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 1) return value;
  }
  return fallback;
}

function titleOf(doc: DocRef | undefined, relPath: string): string {
  if (doc !== undefined && doc.title.trim() !== "") return doc.title;
  const base = relPath.split("/").pop() ?? relPath;
  return base.replace(/\.md$/i, "");
}

export async function runDiagnoseGolden3(
  deps: GoldenThreeDeps,
  args: Record<string, unknown>
): Promise<ToolOutcome> {
  const deny = (text: string): ToolOutcome => ({ ok: false, text, proposals: [] });

  const root = deps.root();
  if (root === null) return deny("尚未打开作品目录，没有可诊断的开篇。");

  const allDocs = deps.docs();
  const chapterDocs = allDocs.filter((doc) => doc.kind === "chapter");
  if (chapterDocs.length === 0) return deny("这本书还没有章节文稿，没有开篇可诊断。");

  const rawDocs = args.docs;
  let selected: string[];
  if (Array.isArray(rawDocs) && rawDocs.length > 0) {
    if (!rawDocs.every((item) => typeof item === "string"))
      return deny("docs 必须是章节路径（字符串）数组，如 chapters/01-开局.md。");
    selected = rawDocs
      .map((item) => (item as string).trim())
      .filter((item) => item !== "")
      .slice(0, MAX_CHAPTERS);
    if (selected.length === 0) return deny("docs 里没有有效的章节路径。");
  } else {
    const asked = intArg(args.count) ?? GOLDEN_THREE_DEFAULT_COUNT;
    const count = Math.min(MAX_CHAPTERS, Math.max(1, asked));
    selected = chapterDocs.slice(0, count).map((doc) => doc.relPath);
  }

  const minArg = intArg(args.min_chars);
  const maxArg = intArg(args.max_chars);
  const min = minArg !== null && minArg > 0 ? minArg : GOLDEN_THREE_WORD_TARGET.min;
  const max = maxArg !== null && maxArg > 0 ? maxArg : GOLDEN_THREE_WORD_TARGET.max;
  if (min > max)
    return deny(
      `字数目标下限 ${min} 大于上限 ${max}（默认 ${GOLDEN_THREE_WORD_TARGET.min}-${GOLDEN_THREE_WORD_TARGET.max}）：改目标请同时给 min_chars 与 max_chars。`
    );

  const chapters: GoldenThreeChapter[] = [];
  const skipped: string[] = [];
  for (const [index, raw] of selected.entries()) {
    let relPath: string;
    try {
      relPath = assertSafeRelPath(raw);
    } catch {
      return deny(`非法路径：${raw}。必须用书内相对路径（如 chapters/01.md）。`);
    }
    const title = titleOf(
      chapterDocs.find((doc) => doc.relPath === relPath),
      relPath
    );
    const file = await readDocFile(root, relPath).catch(() => null);
    if (file === null) return deny(`读不到 ${relPath}，没有诊断。书名稿见 list_docs。`);
    const no = chapterNoOf(relPath, index + 1);
    if (file.content.trim() === "") {
      skipped.push(`第 ${no} 章《${title}》`);
      continue;
    }
    chapters.push({ no, title, text: file.content });
  }
  if (chapters.length === 0) return deny(`选中的章节都是空的（${skipped.join("、")}），没有诊断。`);

  const report = goldenThreeOf(chapters, {
    wordTarget: { min, max },
    count: chapters.length
  });

  const lines: string[] = [];
  const labels = chapters.map((chapter) => `第 ${chapter.no} 章《${chapter.title}》`).join("、");
  lines.push(`【黄金三章诊断：${labels}（规则层）】`);
  lines.push(`每章字数目标 ${min}–${max} 字。规则层得分：${report.score} / 100（六维均分）。`);
  lines.push(
    `分维：${GOLDEN_THREE_DIMENSIONS.map(
      (dimension) => `${dimension} ${report.dimensions[dimension]}`
    ).join("、")}。`
  );
  lines.push(
    "（「主角亮相」规则层不判、固定 100，别把它当满分——人物亮没亮相要你读完正文自己看。）"
  );
  for (const chapter of chapters) {
    const stats = goldenThreeChapterStats(chapter);
    lines.push(
      `- 第 ${chapter.no} 章《${chapter.title}》：${stats.chars} 字，对话占比约 ${Math.round(
        stats.dialogueRatio * 100
      )}%。`
    );
  }
  if (skipped.length > 0) lines.push(`跳过：${skipped.join("、")}是空的，未计入。`);

  if (report.issues.length === 0) {
    lines.push("规则层没有检出问题：几条机检红线都没踩（不等于开篇一定好，词表命中有边）。");
  } else {
    lines.push(`问题（${report.issues.length} 条；必改 = 结构硬伤，提醒 = 值得看一眼）：`);
    report.issues.forEach((issue, index) => {
      const tag = issue.severity === "error" ? "必改" : "提醒";
      const label = RULE_LABELS[issue.rule] ?? issue.rule;
      lines.push(
        `${index + 1}. [${tag}] 第 ${issue.chapter} 章 · ${label}：${sentence(
          issue.evidence
        )}建议：${sentence(issue.advice)}`
      );
    });
  }
  lines.push(
    "这是规则层启发式读数（字数、对话占比、章末 80 字钩子、第一章前 150 字钩子、连续无对话长段、冲突信号词），只用于快速定位，不是终判；" +
      "要改哪里、改不改由你读完正文判断，改稿走 propose_patch。"
  );
  return { ok: true, text: lines.join("\n"), proposals: [] };
}

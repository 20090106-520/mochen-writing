/**
 * 黄金三章诊断的读数与文案（2026-12-16）。
 *
 * 判定真身在 contracts 的 `golden-three.ts`，这里只把规则 id 翻成人话、
 * 拼交给 AI 的追问草稿，以及写明这张表查不出的东西——不在组件模板里散写中文。
 */
import type { GoldenThreeDimension, GoldenThreeIssue, GoldenThreeReport } from "@mochen/contracts";

/** 规则 id → 中文标签。规则 id 是契约值，文案是界面的事，分居两处。 */
export const GOLDEN_THREE_RULE_LABELS: Record<string, string> = {
  "rule-wordcount": "字数",
  "rule-dialogue": "对话占比",
  "rule-hook": "章末钩子",
  "rule-opening": "开场钩子",
  "rule-infodump": "设定灌输",
  "rule-conflict": "冲突密度"
};

export function ruleLabelOf(rule: string): string {
  return GOLDEN_THREE_RULE_LABELS[rule] ?? rule;
}

/** 严重度 → 界面上的两个字。 */
export function severityLabelOf(severity: GoldenThreeIssue["severity"]): string {
  return severity === "error" ? "必改" : "提醒";
}

/** 规则层不判分的那一维：界面要明写「不判」，免得 100 分被当成满分。 */
export const GOLDEN_THREE_UNJUDGED: GoldenThreeDimension = "主角亮相";

/**
 * 这张表查不出的东西（界面底部单列一块）。
 * 与契约文件头那句「只用于快速定位，不是终判」同一口径，说给作者听的人话版。
 */
export const GOLDEN_THREE_BLIND_SPOTS = [
  "「主角亮相」规则层不判、固定 100 分——别当满分，自己读完正文再定。",
  "悬念词、冲突词靠词表命中：没命中不等于真没悬念，命中了也不等于写得好。",
  "分不出爽不爽、人物立不立得住——那是读出来的判断，不是数出来的。",
  "字数与对话占比只是规则线，不是质量线。"
] as const;

export const GOLDEN_THREE_BLIND_NOTE = "这几样查不出来，别指望这张表";

/** 面板上每一章的读数行。 */
export interface GoldenThreePanelChapter {
  no: number;
  title: string;
  relPath: string;
  chars: number;
  dialogueRatio: number;
}

/** 分数条宽度：0–100 夹到 0–100，拼成 CSS 百分比。 */
export function scoreWidth(score: number): string {
  return `${Math.max(0, Math.min(100, score))}%`;
}

/**
 * 交给 AI 细看的追问草稿：**只预填不自动发送**（与审稿打分、去 AI 味同一条口径）。
 * 给的是读数不是结论，并明说规则层哪一维没判、请它读正文自己定。
 */
export function goldenThreeAskText(
  report: GoldenThreeReport,
  chapters: readonly GoldenThreePanelChapter[]
): string {
  const chapterLines =
    chapters.length === 0
      ? "（没读到章节）"
      : chapters
          .map(
            (one) =>
              `- 第 ${one.no} 章《${one.title}》：${one.chars} 字，对话约 ${Math.round(
                one.dialogueRatio * 100
              )}%`
          )
          .join("\n");
  const dimLines = Object.entries(report.dimensions)
    .map(([name, score]) => `- ${name}：${score}`)
    .join("\n");
  const issueLines =
    report.issues.length === 0
      ? "（规则层没报问题）"
      : report.issues
          .map(
            (one) =>
              `- 第 ${one.chapter} 章【${ruleLabelOf(one.rule)}】${one.evidence} → ${one.advice}`
          )
          .join("\n");
  return (
    `我书的前几章跑了一遍黄金三章规则层诊断，用的是本地规则，不是终判。请按下面的读数去读这几章正文：\n` +
    `${chapterLines}\n\n六维读数：\n${dimLines}\n\n规则层报出：\n${issueLines}\n\n` +
    "请你只挑最该改的几处说清楚：第几章、哪一段、怎么改；用 propose_patch 提修改提案。" +
    "「主角亮相」规则层不判、固定 100 分，请你读完正文单独评这一维；别把规则分当结论。"
  );
}

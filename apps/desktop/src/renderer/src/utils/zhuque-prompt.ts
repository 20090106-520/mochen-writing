import type { ZhuqueReport, ZhuqueSegment, ZhuqueVerdictLevel } from "@mochen/contracts";

/**
 * 朱雀检测读数 → 交给 AI 改的指令（2026-12-16）。
 *
 * 【为什么还要这一份预填】系统提示里虽然已经摆了读数（主进程 `zhuque-cache` → `prompt-zhuque`），
 * 但面板上按一下「交给 AI 改」要能一步到位：把结论、AI 占比和问题片段原话摆进输入框，
 * 用户看过再发——与「去 AI 味清单」「审校读数」同一条口径：**只预填、不自动发送**。
 */
const MAX_LISTED = 8;
const MAX_TEXT = 400;

const LEVEL_LABELS: Record<ZhuqueVerdictLevel, string> = {
  ai: "AI 生成",
  suspect: "疑似 AI",
  human: "人工",
  unknown: "未知"
};

function pct(value: number | null): string {
  return value === null ? "—" : `${String(Math.round(value * 10) / 10)}%`;
}

/** 被朱雀标成「AI 生成」或「疑似 AI」的段落；人工段不算问题。 */
export function zhuqueProblemSegments(report: ZhuqueReport | null | undefined): ZhuqueSegment[] {
  return (report?.segments ?? []).filter((seg) => seg.level === "ai" || seg.level === "suspect");
}

export function zhuqueFixPrompt(report: ZhuqueReport, docTitle: string): string {
  const title = docTitle.trim() === "" ? "当前文稿" : docTitle.trim();
  const verdict = report.verdict !== "" ? `结论是「${report.verdict}」` : "已经给出了判定";
  const rate = report.aiRate !== null ? `，AI 生成占比 ${pct(report.aiRate)}` : "";
  const head = `我刚在软件里用朱雀检测测了一份文本，${verdict}${rate}。`;
  const problems = zhuqueProblemSegments(report);
  if (problems.length === 0) {
    return `${head}\n\n没有被标成 AI 味重的片段。请你通读「${title}」的当前正文，指出读着像 AI 写的句子，用 propose_patch 逐句改掉（保留原意与情节，别整章重写），改完告诉我改了哪几处。`;
  }
  const shown = problems.slice(0, MAX_LISTED);
  const lines = shown.map((seg, index) => {
    const conf =
      seg.confidence > 0 ? `，置信度 ${String(Math.round(seg.confidence * 1000) / 10)}%` : "";
    const text = seg.text.replace(/\s+/g, " ").trim();
    const clipped = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
    return `${String(index + 1)}. 第 ${String(seg.order)} 段（${LEVEL_LABELS[seg.level]}${conf}）：「${clipped}」`;
  });
  const more =
    problems.length > shown.length
      ? `\n（还有 ${String(problems.length - shown.length)} 处没列出，按同样口径一并处理。）`
      : "";
  return [
    head,
    `下面是被朱雀标成 AI 味重的片段（共 ${String(problems.length)} 处）：`,
    lines.join("\n") + more,
    `请对照「${title}」的当前正文，用 propose_patch 逐段改掉这些片段的 AI 味：保留原意与情节，换句式、换起手、补具体的动作与细节，只动被点名的段落和句子，人工段与别处保持原样。改完告诉我改了哪几段。`
  ].join("\n\n");
}

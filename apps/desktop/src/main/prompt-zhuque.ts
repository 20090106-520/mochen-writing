import type { ZhuqueSegment } from "@mochen/contracts";
import type { ZhuqueReading } from "./zhuque-reading.js";

/**
 * 系统提示里的「朱雀 AI 味检测读数」那一段（2026-12-16）。
 *
 * 【为什么进系统提示】用户要的是「跟他对话，他能直接读取到并解决这个问题」：不必把检测页的
 * 结论与问题片段再抄一遍发给模型——只要软件刚测过，这一轮的系统提示里就摆着这份读数：
 * 结论句、AI 生成占比与三档占比、被标为 AI 生成 / 疑似 AI 的段落原文。模型据此定位到当前
 * 文稿里该改的地方，走既有的 `propose_patch` 出提案。
 *
 * 【为什么要有额度】问题是远程页面读回来的（`zhuque-read.ts` 已洗过一遍），但一段可能上千字；
 * 整份搬进系统提示会把本章正文与历史挤出窗口。这里只列前几处、每处截断，并如实说「只列了前 N 处」。
 *
 * 【读数会过期】用户改了稿子之后，上一次检测的片段可能已经对不上；所以带检测时间，
 * 并明说「以当前文稿为准，不要硬套段号」。
 */
const MAX_LISTED = 6;
const MAX_SEGMENT_CHARS = 220;
const MAX_SEGMENTS_CHARS = 900;

const LEVEL_LABELS = {
  ai: "AI 生成",
  suspect: "疑似 AI",
  human: "人工",
  unknown: "未知"
} as const;

function pct(value: number | null): string {
  return value === null ? "—" : `${String(Math.round(value * 10) / 10)}%`;
}

/** ISO 时间 → 本地「MM-DD HH:mm」；认不出时回空串（那就不说时间）。 */
function localTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 片段原文压成一行并按字数截断（提示词里不需要保留原段落里的空行）。 */
function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function isProblem(seg: ZhuqueSegment): boolean {
  return seg.level === "ai" || seg.level === "suspect";
}

/**
 * 把一份读数拼成提示词块；`reading` 为空、或读数是示例 / 没测完 / 没结果时回空串
 * （那一轮的系统提示与没有这份读数时逐字一致）。
 */
export function zhuqueReportBlock(reading: ZhuqueReading | null | undefined): string {
  const report = reading?.report;
  if (reading === null || reading === undefined || report === undefined) return "";
  if (!report.ready || !report.hasResult || report.processing || report.isExample) return "";

  const lines: string[] = [];
  const at = localTime(reading.at);
  lines.push("【朱雀 AI 味检测读数】");
  lines.push(
    `用户在软件内的「朱雀 AI 文本检测」页测过一份文本，下面是从那一页读回来的结果${at === "" ? "" : `（检测于 ${at}）`}：`
  );
  if (report.verdict !== "") lines.push(`- 结论：${report.verdict}`);
  const ratios: string[] = [];
  if (report.aiGeneratedRate !== null) ratios.push(`AI 生成 ${pct(report.aiGeneratedRate)}`);
  if (report.suspectRate !== null) ratios.push(`疑似 AI ${pct(report.suspectRate)}`);
  if (report.humanRate !== null) ratios.push(`人工片段 ${pct(report.humanRate)}`);
  if (report.aiRate !== null) {
    lines.push(
      `- AI 生成占比：${pct(report.aiRate)}${ratios.length > 0 ? `（${ratios.join(" / ")}）` : ""}`
    );
  } else if (ratios.length > 0) {
    lines.push(`- 分段占比：${ratios.join(" / ")}`);
  }

  const problems = report.segments.filter(isProblem);
  if (problems.length === 0) {
    lines.push(`- 被检测文本 ${String(report.chars)} 字，没有被标为 AI 味重的片段。`);
    lines.push(
      "用户提到「AI 味重」「朱雀检测」之类的话时，照上面的结论与占比回答；若用户要你改，先用 read_doc 通读当前文稿，找出 AI 味重的句子用 propose_patch 改写。"
    );
    return lines.join("\n");
  }

  const listed: string[] = [];
  let used = 0;
  for (const seg of problems.slice(0, MAX_LISTED)) {
    const conf =
      seg.confidence > 0 ? `，置信度 ${String(Math.round(seg.confidence * 1000) / 10)}%` : "";
    const line = `  第 ${String(seg.order)} 段（${LEVEL_LABELS[seg.level]}${conf}）：${clip(seg.text, MAX_SEGMENT_CHARS)}`;
    if (listed.length > 0 && used + line.length > MAX_SEGMENTS_CHARS) break;
    listed.push(line);
    used += line.length;
  }
  const omitted = problems.length - listed.length;
  lines.push(
    `- 被检测文本 ${String(report.chars)} 字，被标为 AI 味重的片段 ${String(problems.length)} 处${
      omitted > 0 ? `（下面只列前 ${String(listed.length)} 处）` : ""
    }：`
  );
  lines.push(...listed);
  lines.push(
    "用户提到「AI 味重」「朱雀检测」「按检测结果改」之类的话时，就照这份读数来改：先用 read_doc 看当前文稿，对上面点名的片段用 propose_patch 逐段改写（保留原意与情节，换句式、换起手、补具体动作细节；只动被点名的片段，人工段与没点名的句子别动），改完说明改了哪几段。这是检测当时那份文本的读数，若和当前文稿对不上，以当前文稿为准，不要硬套段号。"
  );
  return lines.join("\n");
}

/**
 * 参考图 OCR 原文 → 设定描述（2026-12-15）。
 *
 * 【为什么要清洗】Windows OCR 认中文时经常在字与字之间塞空格（「林 青 站 在 码 头」），
 * 行与行之间还夹着空行。不清洗直接存成设定，读起来像乱码；清洗规则只做确定性的几件事：
 * 压空格、去中文字间空格（全角标点同侧一起算）、压连续空行。
 *
 * 【为什么要「整理要点」】设定条目要的是能改的一页纸，不是一整段 OCR 噪声。
 * 要点按句号/问号/换行切句、去重、最长 12 条，跟原文一起摆出来供作者删改。
 *
 * 判定全在这里（`.vue` 不进类型程序，单测只测这一份）；对话框只管调。
 */
import type { BibleEntryType } from "@mochen/contracts";

/** 起不出标题时的兜底名。 */
export const OCR_FALLBACK_TITLE = "参考图设定";

/** 中文、假名与全角标点的连续区间——两侧都是它时，中间的空格是 OCR 噪声。 */
const CJK_RANGE = "\\u3000-\\u303f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff00-\\uffef";
const SPACE_BETWEEN_CJK = new RegExp(`([${CJK_RANGE}])[ \\t]+(?=[${CJK_RANGE}])`, "g");

/** 清洗 OCR 原文：行内压空格 → 去中文字间空格 → 删行首尾空白 → 压连续空行。 */
export function normalizeOcrText(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      let next = line.replace(/[ \t\u3000]+/g, " ").trim();
      // 连跑两次：第一遍处理「张 三 李」这类链式空格时只吃掉隔一个的，第二遍收尾。
      next = next.replace(SPACE_BETWEEN_CJK, "$1");
      next = next.replace(SPACE_BETWEEN_CJK, "$1");
      return next.trim();
    });
  const out: string[] = [];
  for (const line of lines) {
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

/**
 * 从原文猜一个条目名：取第一行（去掉末尾标点），太长或像一整句就不用、退回兜底名。
 * 猜错成本很低（输入框可改），猜不到硬猜才会让人困惑。
 */
export function ocrSettingTitle(raw: string, fallback: string = OCR_FALLBACK_TITLE): string {
  const first = normalizeOcrText(raw)
    .split("\n")
    .find((line) => line !== "");
  if (first === undefined) return fallback;
  const candidate = first.replace(/[：:，,。.、；;！!？?\s]+$/g, "").trim();
  if (candidate === "" || candidate.length > 20) return fallback;
  if (first.length > 12 && /[。！？!?；;]/.test(first)) return fallback;
  return candidate;
}

/** 整理要点：按句末标点与换行切句，去重、去过短句、一条最多 60 字、最多 12 条。 */
export function ocrSettingPoints(text: string): string[] {
  const normalized = normalizeOcrText(text);
  if (normalized === "") return [];
  const out: string[] = [];
  for (const piece of normalized.split(/[\n。！？!?；;]+/)) {
    const sentence = piece.trim();
    if (sentence.length < 4) continue;
    const clipped = sentence.length <= 60 ? sentence : `${sentence.slice(0, 60)}…`;
    if (!out.includes(clipped)) out.push(clipped);
    if (out.length >= 12) break;
  }
  return out;
}

/** 把清洗后的原文与整理要点排成一份 markdown 设定描述；原文为空返回空串。 */
export function ocrSettingContent(raw: string): string {
  const text = normalizeOcrText(raw);
  if (text === "") return "";
  const points = ocrSettingPoints(text);
  const blocks = ["## 参考图识别原文", "", text];
  if (points.length > 0) {
    blocks.push("", "## 整理要点", "", ...points.map((point) => `- ${point}`));
  }
  return blocks.join("\n");
}

export interface OcrSettingDraft {
  kind: BibleEntryType;
  title: string;
  content: string;
}

/** 一次取齐：类型 + 标题 + 正文（存进设定库或素材文稿用的都是这三件）。 */
export function ocrSettingDraft(
  raw: string,
  kind: BibleEntryType,
  fallbackTitle: string = OCR_FALLBACK_TITLE
): OcrSettingDraft {
  return {
    kind,
    title: ocrSettingTitle(raw, fallbackTitle),
    content: ocrSettingContent(raw)
  };
}

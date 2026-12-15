/**
 * 作者范文库（2026-12-05）。
 *
 * 与「本书正面样本」分工：那个按段长中位从已完稿章节自动取常态；这个只收作者亲手选中、
 * 明确认可的好段落。装配提示词时按场景类型注入，教的是「写成什么样算好」，而不是「平均长什么样」。
 *
 * 只提供形状、归一与类型判定；落盘走既有 book data 通路（键 `style-samples`），
 * 提示词文案在 apps/desktop/src/main/prompt-samples.ts。
 */
import { dialogueBalance } from "./dialogue.js";

export const STYLE_SAMPLE_KINDS = ["dialogue", "narration"] as const;
export type StyleSampleKind = (typeof STYLE_SAMPLE_KINDS)[number];

export const STYLE_SAMPLE_KIND_LABELS: Record<StyleSampleKind, string> = {
  dialogue: "对话",
  narration: "叙述"
};

/** 单段范文上限：再长就不再是「一段」，而且会把七段提示挤薄。 */
export const STYLE_SAMPLE_MAX_CHARS = 1200;
/** 一本书的范文库上限：够覆盖主要场景类型，又不至于每轮都塞满提示词。 */
export const STYLE_SAMPLES_LIMIT = 60;

export interface StyleSample {
  id: string;
  kind: StyleSampleKind;
  text: string;
  /** 从哪篇正文选出来的；用于回看与去重，不参与提示。 */
  sourceRelPath: string;
  createdAt: string;
}

export interface StyleSamplesFile {
  version: 1;
  samples: StyleSample[];
}

/** 含引号对白的段落算对话档，纯叙述算叙述档——比按字数比值判更稳，作者也不用选。 */
export function styleSampleKindOf(text: string): StyleSampleKind {
  return dialogueBalance(text).quoted > 0 ? "dialogue" : "narration";
}

/**
 * 把磁盘上的任意形状归一成可用的范文列表：
 * - 坏项直接丢，不抛错（一份坏数据不该让整本书写不了）；
 * - 文本按上限截断（截断点补省略号，避免半句被当成完整范文）；
 * - 同 id、同正文只留一条，后者覆盖前者（用户重存同一段不算两段）。
 */
export function normalizeStyleSamples(raw: unknown): StyleSample[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "object" &&
        raw !== null &&
        Array.isArray((raw as { samples?: unknown }).samples)
      ? (raw as { samples: unknown[] }).samples
      : [];
  const byKey = new Map<string, StyleSample>();
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const text = typeof record.text === "string" ? record.text.trim() : "";
    if (text === "") continue;
    const id = typeof record.id === "string" && record.id.trim() !== "" ? record.id.trim() : text;
    const kind = STYLE_SAMPLE_KINDS.includes(record.kind as StyleSampleKind)
      ? (record.kind as StyleSampleKind)
      : styleSampleKindOf(text);
    const clipped =
      text.length > STYLE_SAMPLE_MAX_CHARS ? `${text.slice(0, STYLE_SAMPLE_MAX_CHARS)}…` : text;
    const sample: StyleSample = {
      id,
      kind,
      text: clipped,
      sourceRelPath: typeof record.sourceRelPath === "string" ? record.sourceRelPath : "",
      createdAt: typeof record.createdAt === "string" ? record.createdAt : ""
    };
    byKey.set(`${sample.id}\n${sample.text}`, sample);
  }
  return [...byKey.values()].slice(-STYLE_SAMPLES_LIMIT);
}

/** 磁盘 JSON → 列表；解析失败按空库处理（不阻断写作）。 */
export function parseStyleSamplesJson(json: string | null): StyleSample[] {
  if (json === null || json.trim() === "") return [];
  try {
    return normalizeStyleSamples(JSON.parse(json) as unknown);
  } catch {
    return [];
  }
}

/** 列表 → 磁盘 JSON（保留 version，方便以后迁移）。 */
export function serializeStyleSamples(samples: readonly StyleSample[]): string {
  const file: StyleSamplesFile = { version: 1, samples: [...samples] };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/**
 * 查找替换的「扫全书」与「替换预览」纯判定（2026-12-01）。
 *
 * 编辑器面板原先只认当前这一篇；「全本范围」「替换前先看一眼」「结果逐条跳」都缺。
 * 匹配口径必须与 `useFindReplaceStore` 同一份：这里导出 `findRegExp`，store 不再自己拼正则；
 * 替换串的展开（$1 等组引用只在正则档生效）也收在 `expandReplacement`，
 * 预览与实际替换吃同一份结果，不会出现「预览是 A、换出来是 B」。
 */
import { literalPattern } from "@mochen/contracts";

export interface FindOptions {
  caseSensitive: boolean;
  useRegex: boolean;
  wholeWord: boolean;
}

export interface FindPosition {
  start: number;
  end: number;
}

/** 全书命中上限：面板是给人翻的清单，不是数据倾倒；超出部分不列。 */
export const FIND_BOOK_HIT_LIMIT = 300;
/** 预览最多摆几处：再多也看不完，但总数照实报。 */
export const FIND_PREVIEW_LIMIT = 8;
/** 命中前后各取多少字做上下文。 */
const CONTEXT_CHARS = 24;

/**
 * 按当前选项构建全局正则。
 * 正则档写坏时退回字面匹配（与面板原先的容错一致）——不让一条坏正则把整个查找变成空结果。
 */
export function findRegExp(query: string, options: FindOptions): RegExp | null {
  if (query === "") return null;
  const flags = options.caseSensitive ? "g" : "gi";
  const pattern = options.useRegex
    ? options.wholeWord
      ? `\\b${query}\\b`
      : query
    : literalPattern(query, { wholeWord: options.wholeWord });
  try {
    return new RegExp(pattern, flags);
  } catch {
    try {
      return new RegExp(literalPattern(query, { wholeWord: options.wholeWord }), flags);
    } catch {
      return null;
    }
  }
}

/** 遍历文本算出所有起止位置；零宽匹配推进一位，避免死循环。 */
export function collectPositions(
  text: string,
  regex: RegExp,
  limit = Number.POSITIVE_INFINITY
): FindPosition[] {
  const out: FindPosition[] = [];
  let match: RegExpExecArray | null;
  regex.lastIndex = 0;
  while ((match = regex.exec(text)) !== null) {
    out.push({ start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) regex.lastIndex += 1;
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 把一处命中换成替换串。
 * 正则档保留 `$1` / `$&` 的组引用（只取非全局版，针对这一处生效）；
 * 字面档把替换串整段当字面，`$` 原样落进正文。
 */
export function expandReplacement(
  matchedText: string,
  search: RegExp,
  replacement: string,
  useRegex: boolean
): string {
  if (useRegex) {
    const single = new RegExp(search.source, search.flags.replace("g", ""));
    return matchedText.replace(single, replacement);
  }
  return matchedText.replace(search, () => replacement);
}

/** 一条替换预览：把命中前后的上下文一起摆出来，换掉之后的样子一并给出。 */
export interface ReplacePreviewItem {
  /** 命中所在行（1 起）；写进正文之外的来源时是 0。 */
  lineNumber: number;
  /** 命中所在文稿（全书预览用）；本章预览时缺省。 */
  source?: string;
  /** 替换前的上下文片段（换行压成空格）。 */
  before: string;
  /** 把这一处换成替换串之后的同一段上下文。 */
  after: string;
}

function clip(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

/** 单处预览：命中上下文 → 替换后的同一段上下文。 */
export function previewOne(
  text: string,
  position: FindPosition,
  search: RegExp,
  replacement: string,
  useRegex: boolean
): ReplacePreviewItem {
  const start = Math.max(0, position.start - CONTEXT_CHARS);
  const end = Math.min(text.length, position.end + CONTEXT_CHARS);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  const before = `${prefix}${clip(text.slice(start, position.end))}`;
  const replaced = expandReplacement(
    text.slice(position.start, position.end),
    search,
    replacement,
    useRegex
  );
  const after = `${prefix}${clip(text.slice(start, position.start) + replaced)}${suffix}`;
  return { lineNumber: lineOf(text, position.start), before, after };
}

/** 本书预览：按当前选项与替换串列出前 `limit` 处。 */
export function chapterReplacePreview(
  text: string,
  positions: readonly FindPosition[],
  query: string,
  replacement: string,
  options: FindOptions,
  limit = FIND_PREVIEW_LIMIT
): ReplacePreviewItem[] {
  const search = findRegExp(query, options);
  if (search === null || positions.length === 0) return [];
  return positions
    .slice(0, limit)
    .map((position) => previewOne(text, position, search, replacement, options.useRegex));
}

/** 全书的一条命中：带出处、行号与上下文，面板点一下就能跳。 */
export interface BookFindHit {
  docRelPath: string;
  docTitle: string;
  docKind: string;
  lineNumber: number;
  matchText: string;
  beforeContext: string;
  afterContext: string;
}

export interface BookFindDoc {
  relPath: string;
  title: string;
  kind: string;
  content: string;
}

/**
 * 扫全书。文档顺序沿用传进来的顺序（与左栏一致），总命中封顶 `FIND_BOOK_HIT_LIMIT`。
 * 上下文里的换行压成空格：结果行是一行，不把清单撑成半页。
 */
export function findInDocs(
  docs: readonly BookFindDoc[],
  query: string,
  options: FindOptions,
  limit = FIND_BOOK_HIT_LIMIT
): BookFindHit[] {
  const search = findRegExp(query, options);
  if (search === null) return [];
  const out: BookFindHit[] = [];
  for (const doc of docs) {
    const regex = new RegExp(search.source, search.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(doc.content)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      out.push({
        docRelPath: doc.relPath,
        docTitle: doc.title,
        docKind: doc.kind,
        lineNumber: lineOf(doc.content, start),
        matchText: match[0],
        beforeContext: clip(doc.content.slice(Math.max(0, start - CONTEXT_CHARS), start)),
        afterContext: clip(doc.content.slice(end, end + CONTEXT_CHARS))
      });
      if (match[0].length === 0) regex.lastIndex += 1;
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** 全书替换预览：字面档（主进程全书替换的口径）；正则档由面板禁用替换。 */
export function bookReplacePreview(
  hits: readonly BookFindHit[],
  replacement: string,
  limit = FIND_PREVIEW_LIMIT
): ReplacePreviewItem[] {
  return hits.slice(0, limit).map((hit) => ({
    lineNumber: hit.lineNumber,
    source: hit.docTitle,
    before: `${hit.beforeContext}${hit.matchText}${hit.afterContext}`,
    after: `${hit.beforeContext}${replacement}${hit.afterContext}`
  }));
}

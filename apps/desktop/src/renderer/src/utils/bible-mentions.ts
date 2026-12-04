import type { BibleEntry } from "../stores/useStoryBibleStore";

/**
 * 设定卡与正文的联动判定（2026-12-01）。
 *
 * 面板里的一条设定要能在正文里被「看见」：编辑区上方的 chip、详情里的「关联章节」，
 * 判的都是同一件事——名字（或别名）有没有逐字出现在这段文字里。中文没有大小写，
 * 英文名也按原样逐字比对（作者写「The Library」就认「The Library」）。
 */

/** 一条设定在正文里被提到的读数。 */
export interface BibleMention {
  entry: BibleEntry;
  /** 命中的位置个数（同一名字多次出现按多次算）。 */
  count: number;
  /** 第一次出现的位置，用于按「先提到谁」排序。 */
  firstIndex: number;
}

/** 一条设定的可命中名字：标题在前、别名在后，去空白、去重。 */
export function entryNames(entry: BibleEntry): string[] {
  const names = [entry.title, ...(entry.aliases ?? [])]
    .map((name) => name.trim())
    .filter((name) => name !== "");
  return [...new Set(names)];
}

/** 一句话简介：正文第一句（首个非空行按句末标点切一次），超长截断。 */
export function entryIntro(entry: BibleEntry, limit = 40): string {
  const line = entry.content
    .split(/\r?\n/)
    .map((text) => text.trim())
    .find((text) => text !== "");
  if (line === undefined) return "";
  const sentence = line.split(/[。！？!?]/)[0]?.trim() ?? "";
  const text = sentence === "" ? line : sentence;
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/** 一个名字在文本里的全部出现位置（不重叠，逐个向后扫）。 */
function positionsOf(text: string, name: string): number[] {
  const positions: number[] = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf(name, from);
    if (at === -1) break;
    positions.push(at);
    from = at + name.length;
  }
  return positions;
}

/** 逐条统计这段文字提到了哪些设定。同一位置被标题与别名同时命中只算一次。 */
export function mentionsInText(entries: readonly BibleEntry[], text: string): BibleMention[] {
  if (text === "") return [];
  const out: BibleMention[] = [];
  for (const entry of entries) {
    const positions = new Set<number>();
    for (const name of entryNames(entry)) {
      for (const at of positionsOf(text, name)) positions.add(at);
    }
    if (positions.size === 0) continue;
    out.push({ entry, count: positions.size, firstIndex: Math.min(...positions) });
  }
  return out.sort((a, b) => a.firstIndex - b.firstIndex || b.count - a.count);
}

/** 一条设定出现在哪些章节（按传入的章序，只给命中的）。 */
export interface ChapterText {
  relPath: string;
  title: string;
  content: string;
}

export interface ChapterMention {
  relPath: string;
  title: string;
  count: number;
}

export function chaptersMentioning(
  entry: BibleEntry,
  chapters: readonly ChapterText[]
): ChapterMention[] {
  const rows: ChapterMention[] = [];
  for (const chapter of chapters) {
    const hit = mentionsInText([entry], chapter.content)[0];
    if (hit !== undefined) {
      rows.push({ relPath: chapter.relPath, title: chapter.title, count: hit.count });
    }
  }
  return rows;
}

/**
 * 光标处（或紧贴光标前两个字）是哪条设定。编辑区点一下就把对应的 chip 标出来，
 * 判据与 `mentionsInText` 同源：包含光标的名字优先，其次取距离 ≤2 的最近一个。
 */
export function settingAtOffset(
  entries: readonly BibleEntry[],
  text: string,
  offset: number
): BibleEntry | null {
  if (offset < 0 || offset > text.length) return null;
  let best: { entry: BibleEntry; distance: number } | null = null;
  for (const entry of entries) {
    for (const name of entryNames(entry)) {
      for (const at of positionsOf(text, name)) {
        const end = at + name.length;
        if (at <= offset && offset <= end) return entry;
        // 只认「名字刚打完」：光标在名字后面两字以内；名字前面不算。
        if (offset > end && offset - end <= 2 && (best === null || offset - end < best.distance)) {
          best = { entry, distance: offset - end };
        }
      }
    }
  }
  return best?.entry ?? null;
}

/**
 * 命令面板的匹配层（2026-12-01）。
 *
 * 【为什么不写在组件里】模糊匹配 + 高亮区间是一条能被单测钉死的纯判定：
 * 「查什么、排前面的是谁、哪几个字要高亮」都不该散进模板与 v-for。
 * 组件只负责把这里的结果画出来，判定只有这一份（铁律 6）。
 */

/** 一条可执行的条目。`group` 只给屏上读，不参与匹配排序。 */
export interface PaletteEntry {
  readonly id: string;
  readonly label: string;
  /** 右侧那行说明 / 或标题里的第二段信息。 */
  readonly hint: string;
  /** 分组名（命令 / 章节 / 素材 / 皮肤）。 */
  readonly group: string;
  /** 额外可搜的词（拼音、英文、别名）；不参与高亮。 */
  readonly keywords?: string;
}

export interface PaletteMatch<T extends PaletteEntry = PaletteEntry> {
  readonly entry: T;
  readonly score: number;
  /** 命中的字符下标（只对 label 有效，升序）。空数组 = 匹配发生在 hint / keywords 上。 */
  readonly ranges: number[];
}

interface FuzzyResult {
  score: number;
  ranges: number[];
}

/**
 * 模糊匹配：前缀 > 包含 > 子序列。
 *
 * 空查询返回 `{ score: 0, ranges: [] }`——面板刚打开时全部条目都该在，
 * 且按注册顺序排列（排序由 `filterPalette` 的稳定排序保证）。
 */
export function fuzzyMatch(query: string, text: string): FuzzyResult | null {
  const needle = query.trim().toLowerCase();
  if (needle === "") return { score: 0, ranges: [] };
  const haystack = text.toLowerCase();
  if (haystack === needle) return { score: 1000, ranges: rangeOf(0, needle.length) };
  const at = haystack.indexOf(needle);
  if (at === 0)
    return { score: 900 - (text.length - needle.length), ranges: rangeOf(0, needle.length) };
  if (at > 0) return { score: 700 - at, ranges: rangeOf(at, at + needle.length) };

  const ranges: number[] = [];
  let cursor = 0;
  let previous = -2;
  let score = 400;
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return null;
    ranges.push(found);
    // 相邻命中加分、跳跃扣分：把「nh」优先匹配到「内（容）会」而不是隔了半本书的两个字。
    score += found === previous + 1 ? 6 : -Math.min(found - cursor, 12);
    previous = found;
    cursor = found + 1;
  }
  return { score, ranges };
}

function rangeOf(start: number, end: number): number[] {
  const out: number[] = [];
  for (let i = start; i < end; i += 1) out.push(i);
  return out;
}

/**
 * 过滤 + 排序。稳定：同分保持注册顺序（命令永远在章节前面，同一组内顺序由调用方定）。
 * `limit` 是屏上一次能舒服读完的条数上限，避免 1000 章的书把面板撑成一条长河。
 */
export function filterPalette<T extends PaletteEntry>(
  entries: readonly T[],
  query: string,
  limit = 40
): PaletteMatch<T>[] {
  const trimmed = query.trim();
  if (trimmed === "") {
    return entries.slice(0, limit).map((entry) => ({ entry, score: 0, ranges: [] }));
  }
  const matches: Array<{ match: PaletteMatch<T>; order: number }> = [];
  entries.forEach((entry, index) => {
    const onLabel = fuzzyMatch(trimmed, entry.label);
    if (onLabel !== null) {
      matches.push({
        match: { entry, score: onLabel.score, ranges: onLabel.ranges },
        order: index
      });
      return;
    }
    const haystack = [entry.hint, entry.keywords ?? "", entry.group].join(" ");
    const onMeta = fuzzyMatch(trimmed, haystack);
    if (onMeta !== null) {
      // 命中说明文字的排在命中标题的后面：用户打的是标题时，标题那一组显然更该先看到。
      matches.push({
        match: { entry, score: onMeta.score - 300, ranges: [] },
        order: index
      });
    }
  });
  matches.sort((a, b) => {
    if (b.match.score !== a.match.score) return b.match.score - a.match.score;
    return a.order - b.order;
  });
  return matches.slice(0, limit).map((item) => item.match);
}

/**
 * 设定回收站的数据形状（2026-12-01）。
 *
 * 删设定原先是真的从 `story-bible.json` 里 splice 掉——点错一下，整条人物卡连同关系、
 * 别名、类型专属字段一起没了，盘上还没有第二份。书稿的删除早有回收站（`doc-trash.ts`），
 * 设定这边补齐同一条退路：删 = 移进 `story-bible-trash.json`，还原 = 原样搬回来。
 *
 * 每条的正文就是原来的 `BibleEntry` 加一个删除时间——不复制、不改写条目字段，
 * 这样还原出来与删之前逐字相同。形状校验复用 contracts 的 `normalizeBibleEntries`
 * （铁律 6：设定条目的判据只有那一份），坏了就判整份读不懂、停写，绝不把空表盖上去。
 */
import { normalizeBibleEntries, type BibleEntry } from "@mochen/contracts";

export interface BibleTrashEntry {
  entry: BibleEntry;
  /** ISO 时间串；读不出来时为空串（照实显示「时间未知」，不编一个）。 */
  trashedAt: string;
}

/** 一条可还原的设定 = 原条目 + 删除时间。 */
export function bibleTrashEntryOf(entry: BibleEntry, now: Date = new Date()): BibleTrashEntry {
  return { entry, trashedAt: now.toISOString() };
}

/**
 * 盘上那份数组 → 回收站条目。**逐条判 null 是故意的反向选择**：
 * 这里认不出就整份判读不懂（返回 null），而不是丢掉坏的那条——丢掉一条等于替作者
 * 永久删了一条设定，而屏上什么都不会说。
 */
export function normalizeBibleTrash(parsed: unknown): BibleTrashEntry[] | null {
  if (!Array.isArray(parsed)) return null;
  const entries: BibleTrashEntry[] = [];
  for (const raw of parsed) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const record = raw as { entry?: unknown; trashedAt?: unknown };
    const normalized = normalizeBibleEntries([record.entry]);
    if (normalized === null || normalized.length !== 1) return null;
    if (typeof record.trashedAt !== "string") return null;
    entries.push({ entry: normalized[0] as BibleEntry, trashedAt: record.trashedAt });
  }
  return entries;
}

/** 最近删的在前：回收站是一个「刚删错了」的救急抽屉，时间倒序比原序有用。 */
export function sortTrashLatestFirst(entries: readonly BibleTrashEntry[]): BibleTrashEntry[] {
  return [...entries].sort((a, b) =>
    a.trashedAt < b.trashedAt ? 1 : a.trashedAt > b.trashedAt ? -1 : 0
  );
}

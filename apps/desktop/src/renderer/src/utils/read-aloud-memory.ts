/**
 * 听稿「上次读到哪、用多快读」的本机记忆（2026-11-26）。
 *
 * 【为什么按文稿记、不按章序号记】章可以插、可以重排，序号会整片错位；文稿 relPath 才是
 * 稳定的身份。再带上书根目录，是因为同一个 `chapters/01.md` 在很多本书里都有。
 *
 * 【为什么记句子原文】只记序号的话，在前面补一段就会从错的地方接着念；重开时按原文
 * 找到那一句，位置就跟着句子走。句子被改了几个字时退回同序号（开头相同才算），
 * 找不到就老实从头读，不猜。
 *
 * 【为什么语速只有一份】语速是耳朵的偏好，不是某一篇的属性；换一篇不该突然变慢或变快。
 * 与其它本机偏好一样走 localStorage，零新 IPC；坏数据一律退回默认值，不让听稿打不开。
 */
import { READ_RATES } from "./read-aloud";

export const READ_ALOUD_MEMORY_KEY = "mochen.readAloudMemory";
/** 最多记多少篇：一段文稿一条、每条约一百多字，四十条也只占几十 KB。 */
export const READ_ALOUD_MEMORY_LIMIT = 40;
export const READ_ALOUD_DEFAULT_RATE = 1;

export interface ReadAloudSpot {
  at: number;
  text: string;
}

interface StoredSpot extends ReadAloudSpot {
  updatedAt: number;
}

export interface ReadAloudMemory {
  rate: number;
  spots: Record<string, StoredSpot>;
}

export interface ReadAloudStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function emptyMemory(): ReadAloudMemory {
  return { rate: READ_ALOUD_DEFAULT_RATE, spots: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReadRate(value: unknown): value is number {
  return typeof value === "number" && READ_RATES.some((one) => one === value);
}

/** 浏览器侧取存储：没有 window / localStorage 时返回 null（听稿照常能用，只是不记）。 */
export function readAloudStorage(): ReadAloudStorage | null {
  if (typeof window === "undefined") return null;
  try {
    // window 在但 localStorage 缺席（测试环境 / 隐私模式）时拿到的是 undefined，必须归一成 null。
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** 书根 + 文稿合成一把存储钥匙；两边缺一边就不记（没有身份时记下来只会串稿）。 */
export function readAloudDocKey(rootPath: string | null, relPath: string | null): string {
  const root = (rootPath ?? "").trim().replace(/\\/g, "/").replace(/\/+$/g, "").toLowerCase();
  const rel = (relPath ?? "").trim().replace(/\\/g, "/").toLowerCase();
  if (root === "" || rel === "") return "";
  return `${root}|${rel}`;
}

/** 读整份记忆。JSON 坏、字段缺、条数超限都不会抛：拿不到的那部分就当没记过。 */
export function loadReadAloudMemory(storage: ReadAloudStorage | null): ReadAloudMemory {
  const memory = emptyMemory();
  if (storage === null) return memory;
  let raw: string | null;
  try {
    raw = storage.getItem(READ_ALOUD_MEMORY_KEY);
  } catch {
    return memory;
  }
  if (raw === null || raw.trim() === "") return memory;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return memory;
  }
  if (!isRecord(parsed)) return memory;
  memory.rate = isReadRate(parsed.rate) ? parsed.rate : READ_ALOUD_DEFAULT_RATE;

  const spots = parsed.spots;
  if (!isRecord(spots)) return memory;
  const kept: [string, StoredSpot][] = [];
  for (const [key, value] of Object.entries(spots)) {
    if (key.trim() === "" || !isRecord(value)) continue;
    const at = value.at;
    const text = value.text;
    const updatedAt = value.updatedAt;
    if (typeof at !== "number" || !Number.isInteger(at) || at < 0) continue;
    if (typeof text !== "string" || text.trim() === "" || text.length > 500) continue;
    kept.push([
      key,
      {
        at,
        text,
        updatedAt: typeof updatedAt === "number" && Number.isFinite(updatedAt) ? updatedAt : 0
      }
    ]);
  }
  kept.sort((left, right) => right[1].updatedAt - left[1].updatedAt);
  memory.spots = Object.fromEntries(kept.slice(0, READ_ALOUD_MEMORY_LIMIT));
  return memory;
}

function writeMemory(storage: ReadAloudStorage, memory: ReadAloudMemory): void {
  try {
    storage.setItem(READ_ALOUD_MEMORY_KEY, JSON.stringify(memory));
  } catch {
    // 配额满了 / 存储被禁：记忆是顺手，不是正文，绝不能因此让播放器报错。
  }
}

export function saveReadAloudRate(storage: ReadAloudStorage | null, rate: number): void {
  if (storage === null || !isReadRate(rate)) return;
  const memory = loadReadAloudMemory(storage);
  memory.rate = rate;
  writeMemory(storage, memory);
}

export function readAloudSpotOf(
  storage: ReadAloudStorage | null,
  key: string
): ReadAloudSpot | null {
  if (storage === null || key === "") return null;
  const memory = loadReadAloudMemory(storage);
  const spot = memory.spots[key];
  return spot === undefined ? null : { at: spot.at, text: spot.text };
}

export function saveReadAloudSpot(
  storage: ReadAloudStorage | null,
  key: string,
  spot: ReadAloudSpot
): void {
  if (storage === null || key === "") return;
  if (!Number.isInteger(spot.at) || spot.at < 0) return;
  if (spot.text.trim() === "" || spot.text.length > 500) return;
  const memory = loadReadAloudMemory(storage);
  memory.spots[key] = { at: spot.at, text: spot.text, updatedAt: Date.now() };
  const kept = Object.entries(memory.spots)
    .sort((left, right) => right[1].updatedAt - left[1].updatedAt)
    .slice(0, READ_ALOUD_MEMORY_LIMIT);
  memory.spots = Object.fromEntries(kept);
  writeMemory(storage, memory);
}

/** 改了几个字时还认得同一句：只比开头这些字，太短不认，免得把「他说」开头的句子认混。 */
const SAME_OPENING_CHARS = 8;

function sameOpening(left: string, right: string): boolean {
  const a = Array.from(left.trim()).slice(0, SAME_OPENING_CHARS).join("");
  const b = Array.from(right.trim()).slice(0, SAME_OPENING_CHARS).join("");
  return a === b && Array.from(a).length >= SAME_OPENING_CHARS;
}

/**
 * 把记下的位置对回现在的句子表。
 * 先认同序号同原文 → 再全表找原文（前面补段时位置会挪）→ 最后认「同序号且开头一样」（这一句被改过字）。
 * 都不认就 -1：从头读比从一句无关的话接着念好。
 */
export function resolveReadAloudSpot(
  sentences: readonly string[],
  spot: ReadAloudSpot | null
): number {
  if (spot === null || spot.text.trim() === "") return -1;
  if (sentences[spot.at] === spot.text) return spot.at;
  const found = sentences.indexOf(spot.text);
  if (found >= 0) return found;
  if (spot.at < sentences.length && sameOpening(sentences[spot.at] ?? "", spot.text))
    return spot.at;
  return -1;
}

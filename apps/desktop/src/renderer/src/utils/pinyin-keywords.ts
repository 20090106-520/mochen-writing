/**
 * 拼音检索词（2026-12-02）：给中文标题补一串「全拼 + 首字母」，供命令面板的关键词匹配用。
 *
 * 为什么需要一个第三方库而不是手写表：多音字、轻声、生僻字、中英混排（「第1章」「iPhone」
 * 「潮声」）的切分都要一张几十万条的字典；pinyin-pro（MIT）把这张字典压进了包内，
 * 断网也能用，正合这个应用「离线可用」的前提。
 *
 * 只返回检索用的 ASCII：全拼 `chaoshengdengta` 与首字母 `csdt` 都小写，空格分隔。
 * 匹配端（utils/command-palette.ts）只做子串/子序列，不关心它是拼音还是英文。
 * 结果按标题缓存：命令面板每敲一个字母都会重算 allEntries，不缓存会把字典翻上千遍。
 */
import { pinyin } from "pinyin-pro";

/** 缓存上限；长篇小说几千章也够用，超了就整批丢掉重算（比留一个无界 Map 稳）。 */
const CACHE_LIMIT = 2048;
const cache = new Map<string, string>();

/** 中文标题 → `全拼 首字母`；纯英文/数字返回小写原文，空串返回空串。 */
export function pinyinKeywords(text: string): string {
  const title = text.trim();
  if (title === "") return "";

  const hit = cache.get(title);
  if (hit !== undefined) return hit;

  const syllables = pinyin(title, { toneType: "none", type: "array" });
  const full = syllables.join("").toLowerCase();
  const initials = syllables
    .map((syllable) => syllable.charAt(0))
    .join("")
    .toLowerCase();
  const keywords = full === initials ? full : `${full} ${initials}`;

  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(title, keywords);
  return keywords;
}

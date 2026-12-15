/**
 * 跨章短语复读统计（2026-12-05）。
 *
 * 主进程用它写「本章尽量换一种说法」的提示，渲染层用它做写完后的跨章复读扫描——
 * 两边必须是同一份算法，否则作者看到的提醒和模型拿到的提醒会对不上。
 *
 * 只做统计，不做判定：短语重复常常是有意为之（口癖、仪式动作、回环结构），
 * 报出来是让人自己决定换不换，不是设禁词。
 */

/** 统计窗口：四到六字。三字太碎（大半是虚词），七字以上跨章重复已很罕见。 */
const DEFAULT_MIN_PHRASE = 4;
const DEFAULT_MAX_PHRASE = 6;
/** 至少出现在两章里，才算「跨章」。 */
const DEFAULT_MIN_CHAPTERS = 2;
/** 合计至少三次，才算「反复」。 */
const DEFAULT_MIN_COUNT = 3;
/** 默认最多报几条：多了会变成一张禁词表。 */
const DEFAULT_LIMIT = 6;

/**
 * 虚词表：一个短语**全由这些字组成**时丢掉。
 * 这不是词性分析，只是一道降噪闸——「的时候他」这类片段对写作没有提醒价值。
 */
const FUNCTION_CHARS = new Set(
  "的了是在不我他她它你们这那就都和与吗呢吧啊着过很又才也等么什为以把被让给对从到要会能说个一上下来去地得之其而".split(
    ""
  )
);

export interface RepeatedPhrase {
  text: string;
  /** 窗口内合计出现次数（写后扫描时含当前章）。 */
  count: number;
  /** 涉及几章。 */
  chapters: number;
}

export interface PhraseOptions {
  minPhrase?: number;
  maxPhrase?: number;
  minChapters?: number;
  minCount?: number;
  limit?: number;
}

function isNoise(phrase: string): boolean {
  if ([...phrase].every((char) => FUNCTION_CHARS.has(char))) return true;
  // 叠字拟声（哈哈哈哈 / 咚咚咚咚）不算意象复读。
  return /^(.)\1+$/u.test(phrase);
}

/** 一组文稿里反复出现的四到六字短语；只返回跨章、够次数、去噪后的结果。 */
export function frequentPhrases(
  chapters: readonly string[],
  options: PhraseOptions = {}
): RepeatedPhrase[] {
  const minPhrase = options.minPhrase ?? DEFAULT_MIN_PHRASE;
  const maxPhrase = options.maxPhrase ?? DEFAULT_MAX_PHRASE;
  const minChapters = options.minChapters ?? DEFAULT_MIN_CHAPTERS;
  const minCount = options.minCount ?? DEFAULT_MIN_COUNT;
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (chapters.length < minChapters) return [];

  const total = new Map<string, number>();
  const chapterHits = new Map<string, number>();
  for (const text of chapters) {
    const seen = new Set<string>();
    // 只在连续汉字的段里滑窗：跨标点的短语没有提醒价值，还会误伤正常断句。
    for (const run of text.split(/[^\p{Script=Han}]+/u)) {
      if (run.length < minPhrase) continue;
      for (let size = minPhrase; size <= maxPhrase; size += 1) {
        for (let index = 0; index + size <= run.length; index += 1) {
          const phrase = run.slice(index, index + size);
          if (isNoise(phrase)) continue;
          total.set(phrase, (total.get(phrase) ?? 0) + 1);
          seen.add(phrase);
        }
      }
    }
    for (const phrase of seen) chapterHits.set(phrase, (chapterHits.get(phrase) ?? 0) + 1);
  }

  const candidates = [...total.entries()]
    .filter(([phrase, count]) => count >= minCount && (chapterHits.get(phrase) ?? 0) >= minChapters)
    .map(([text, count]) => ({ text, count, chapters: chapterHits.get(text) ?? 0 }));
  // 先按长度降序：短片段若只是长片段的子串，就不再单独报（「嘴角的弧度」报了就不报「嘴角的」）。
  candidates.sort((a, b) => b.text.length - a.text.length || b.count - a.count);
  const kept: RepeatedPhrase[] = [];
  for (const candidate of candidates) {
    if (kept.some((item) => item.text.includes(candidate.text))) continue;
    kept.push(candidate);
  }
  return kept.sort((a, b) => b.count - a.count || b.text.length - a.text.length).slice(0, limit);
}

/**
 * 写后扫描：只报「当前章里出现，且近几章也用过」的短语。
 * 门槛比写前提醒低一档（跨两章、合计两次即可）——刚写完的这一章正是最该核对的时候。
 * `previous` 传最近几章正文，顺序不影响结果。
 */
export function overlappingPhrases(
  current: string,
  previous: readonly string[],
  options: PhraseOptions = {}
): RepeatedPhrase[] {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const phrases = frequentPhrases([...previous, current], {
    ...options,
    minCount: options.minCount ?? 2,
    minChapters: options.minChapters ?? 2,
    // 先宽口径取候选，再过滤出当前章确实包含的，最后才按展示条数收敛。
    limit: Math.max(limit * 8, 48)
  });
  return phrases.filter((phrase) => current.includes(phrase.text)).slice(0, limit);
}

/**
 * 写后精修一轮（2026-12-05）。
 *
 * 【要解决什么】审稿档拿到整章后，最容易做的是逐段过一遍、把每一处都改到——改完读起来
 * 更顺了，毛边、闲笔、只加气味的过场却被磨平，反而更像机器写的。上一轮把这条写进了
 * 写档前言（写完只看开头第一句、最长的一段、章末最后一拍），但审稿档只留下「先补硬伤」
 * 的优先级，没给它同样的三个落点。
 *
 * 【这一节做什么】从当前章正文里把这三处原样摘出来，摆进审稿档的提示词：每一处配一条
 * 定向改写提案（具体度 / 人物声音 / 信息增量），走现有的 propose_patch，用户批了才落盘。
 * 不让它整章重写，也不顺手改别的段落。
 *
 * 【为什么在主进程算，而不是只写一句「自己找」】「最长的一段」要数段长、「章末最后一拍」
 * 要切最后一段——模型在几千字里目测，常常挑错落点；算出来原样摆给它，它只需判断
 * 「这一处缺什么」，不必先做一遍文本统计。与 `openingsSentence` / `selfRepeatSentence`
 * 同一种做法：把这本书自己的现场摘给它看，比抽象叮嘱有效。
 *
 * 【只在审稿档注入】分档真身仍在 `prompt-craft.ts` 的 `craftSectionsFor`；这里只是那一档的
 * 一段**动态**补充（要读当前章正文），由 `prompt-assembly.ts` 按 `craftTier === "revise"`
 * 接进来，不新增任何数据通道。
 */

/** 写后精修的三处落点。 */
export interface PolishSpots {
  /** 开头第一句。 */
  readonly opening: string;
  /** 最长的一段。 */
  readonly longest: string;
  /** 章末最后一拍（最后一个非空段）。 */
  readonly ending: string;
}

/** 每处摆给模型最多多少字——多了就成正文倾倒，模型反而看不出落点。 */
const SPOT_CHARS = 80;

/**
 * 正文短于这个字数不摆：还谈不上「写完了」。
 * 与 `prompt-craft-tier` 里写档前言的三处自检同一条思路——够长才值得挑；太短硬挑是给模型
 * 制造一个不存在的落点。
 */
const MIN_CHARS = 200;

/** 压成一行、截到展示额度：保留原文，不改写。 */
function clipSpot(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return [...flat].length > SPOT_CHARS ? `${[...flat].slice(0, SPOT_CHARS).join("")}…` : flat;
}

/** 第一句：切到第一个句末标点（含标点）；一个标点都没有就整段交出去，交给截断。 */
function firstSentenceOf(text: string): string {
  const match = /^[\s\S]*?[。！？!?…]+/.exec(text.trim());
  return match === null ? text.trim() : match[0];
}

/**
 * 从当前章正文里摘出三处落点。样本太短 / 只有一段时返回 null——那种稿子挑哪一处都重合，
 * 摆出来只会让模型以为非要改点什么。
 */
export function polishSpotsOf(text: string): PolishSpots | null {
  const body = text.replace(/\r\n?/g, "\n").trim();
  if ([...body].length < MIN_CHARS) return null;
  const paragraphs = body
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
  if (paragraphs.length < 2) return null;

  const longest = paragraphs.reduce((best, paragraph) =>
    [...paragraph].length > [...best].length ? paragraph : best
  );
  const ending = paragraphs[paragraphs.length - 1]!;
  return {
    opening: clipSpot(firstSentenceOf(paragraphs[0]!)),
    longest: clipSpot(longest),
    ending: clipSpot(ending)
  };
}

/**
 * 审稿档那段动态补充；样本不足时返回空串（不注入空段）。
 *
 * 【「先补硬伤」的顺序不在这里重说】前言的优先级在 `REVISION_CRAFT_LEAD`，这里只补一句
 * 「硬伤没有才做这一步」作为衔接——两处都写全，模型会读到两份不同的顺序。
 */
export function polishSpotSection(text: string): string {
  const spots = polishSpotsOf(text);
  if (spots === null) return "";
  return (
    "写后精修（逻辑与视角没有硬伤才做这一步）：只动下面三处，不整章重写、不顺手改别的段落——" +
    "整章改写会把毛边、闲笔、只加气味的过场一起磨平。\n" +
    `1. 开头第一句：「${spots.opening}」\n` +
    `2. 最长的一段：「${spots.longest}」\n` +
    `3. 章末最后一拍：「${spots.ending}」\n` +
    "每处只给一条定向改写提案，按它最缺的那样改：**具体度**（是不是空泛的概括）、" +
    "**人物声音**（像不像这个人会说的话、会注意的东西）、**信息增量**（有没有推进一点新东西）。" +
    "三处各走一次 propose_patch，why 写清改的是哪一维；等用户批，不自动覆盖。都够了就别硬改。"
  );
}

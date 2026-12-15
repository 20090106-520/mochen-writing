import {
  dialogueBalance,
  sentencesOf,
  STYLE_SAMPLE_KIND_LABELS,
  type StyleSample
} from "@mochen/contracts";
import type { AssembledContext } from "@mochen/agent-runtime";

/**
 * 本书正面样本（2026-12-04 从 prompt-assembly.ts 整族拆出）。
 *
 * 【为什么拆】装配层当时 754 行、预算 800；这一段族再加整段样本与对白窗口必然贴顶。
 * 与 prompt-craft / prompt-dialogue 同一种拆法：这里不共享任何状态，只把「这本书自己写的」
 * 文字排成给人读的一段话；装配层只留 re-export，老调用方不必改 import。
 *
 * 【这一族守什么】正面样本只取**已完稿**正文（`active === false`，当前章是半截草稿，不当范本）；
 * 取样位置全是**数据算出来的中位**，不编阈值；数字只有展示额度，不是判据、不进任何闸。
 */

/** 句级样本的展示额度（沿用旧口径）：截断只为「别把整章倒进提示词」，**不是判据**。 */
export const BOOK_SAMPLE_CHARS = 40;
/** 摆得出首／中／尾三枚的结构性下限，不是质量线。 */
export const BOOK_SAMPLE_MIN_SENTENCES = 3;
/** 整段样本的结构性下限：不足五段就没有「中位」可摆（同 `PARAGRAPH_SPREAD_MIN_PARAGRAPHS` 的样本线口径）。 */
export const PARAGRAPH_SAMPLE_MIN_PARAGRAPHS = 5;
/** 单段的展示保护：超过就截并明说截断了，**不是判据**。 */
export const PARAGRAPH_SAMPLE_MAX_CHARS = 400;
/** 对白窗口最多摆几段（对白与夹在其中的动作节拍）：多了是正文倾倒，不是样本。 */
export const DIALOGUE_SAMPLE_MAX_ROUNDS = 5;
/** 两段动态样本合计的硬上限：展示额度，**不是判据**（换个额度读数就变，故写死一处）。 */
export const BOOK_SAMPLE_TOTAL_CHARS = 700;

/**
 * 「一条可展示的样本句」的定义：**至少含一个非标点非符号的字符**（不是阈值）。
 * 竖排对白会切出只由 `」` 组成的碎片；拿它当样本摆出来，是一条没有字的引号。
 * 章尾过滤（`closingsSentence`）与样句过滤共用这一条真身。
 */
export const SAMPLE_ONLY_MARKS = /^[\p{P}\p{S}]+$/u;

/** 已完稿正文：这次上下文里装着的章节条目，**不算当前正在写的那一章**（半截草稿不入样本）。 */
export function finishedChaptersText(assembled: AssembledContext): string {
  return assembled.items
    .filter((item) => item.kind === "chapter" && !item.active)
    .map((item) => item.text)
    .join("\n");
}

/**
 * 段按**非空行**切——与 `style-profile.ts` 的段落口径逐字一致（split("\n") → trim → 去空）。
 * 不另写一套切法，也不剥 markdown 记号（铁律 6）。
 */
function paragraphsOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** 按长度排序取**中位**：偶数段取偏短那一侧（不取极值、不编阈值）。 */
function medianByLength<T>(items: readonly T[], lengthOf: (item: T) => number): T | null {
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => lengthOf(a) - lengthOf(b));
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

/** B-4 两段共用的一句开场：这本书自己写的段落 / 照呼吸不照内容 / 不要复用。 */
const SAMPLE_LEAD =
  "这是**这本书自己写的**段落，不是范例句；照它的**呼吸、断法、句子长短**写，不是照它的内容；" +
  "**不要复用**它的情节、人名、物件。前面各段里给的例子只是示意，真要照的是下面这几段本书原文。";

/* ────────────────── 句级样本（旧两段，保留导出；默认装配已不再注入，见装配层 B-5 注释） ────────────────── */

function isSampleSentence(sentence: string): boolean {
  return !SAMPLE_ONLY_MARKS.test(sentence);
}

/** 按句长取首／中／尾三枚（数据算出来的位置，不自定阈值）；不足 `BOOK_SAMPLE_MIN_SENTENCES` 句返回 null。 */
function pickByLength(sentences: readonly string[]): [string, string, string] | null {
  const samples = sentences.filter(isSampleSentence);
  if (samples.length < BOOK_SAMPLE_MIN_SENTENCES) return null;
  const byLength = [...samples].sort((a, b) => a.length - b.length);
  return [byLength[0]!, byLength[Math.floor(byLength.length / 2)]!, byLength[byLength.length - 1]!];
}

/** 一枚样本写成一行：`最短的一句（7 字）：「…」`——超 `BOOK_SAMPLE_CHARS` 截断并留一个省略号。 */
function sampleLine(rank: string, sentence: string): string {
  const shown =
    sentence.length <= BOOK_SAMPLE_CHARS ? sentence : `${sentence.slice(0, BOOK_SAMPLE_CHARS)}…`;
  return `${rank}（${sentence.length} 字）：「${shown}」`;
}

export function voiceSampleSentence(assembled: AssembledContext, precomputedText?: string): string {
  const sentences = sentencesOf(precomputedText ?? finishedChaptersText(assembled)).filter(
    (sentence) => dialogueBalance(sentence).quoted === 0
  );
  const picked = pickByLength(sentences);
  if (picked === null) return "";
  return (
    "本书语感样本（原样摘抄自这本书已完稿的正文，不是范例句）：" +
    [
      sampleLine("最短的一句", picked[0]),
      sampleLine("中位的一句", picked[1]),
      sampleLine("最长的一句", picked[2])
    ].join("；") +
    "。写新内容时照这本书自己的语感写：用词、句长、断句都往这三条的路子上靠，长短仍要跟着情绪走" +
    "（该快的地方可以比最短那条还短），但别换一套腔调。与上面的文风硬约束冲突时硬约束优先：那是下限，样本只是这本书自己的习惯。"
  );
}

export function dialogueSampleSentence(
  assembled: AssembledContext,
  precomputedText?: string
): string {
  const sentences = sentencesOf(precomputedText ?? finishedChaptersText(assembled)).filter(
    (sentence) => dialogueBalance(sentence).quoted > 0
  );
  const picked = pickByLength(sentences);
  if (picked === null) return "";
  return (
    "本书对白样本（原样摘抄自这本书已完稿的正文，引号里的字算对白）：" +
    [
      sampleLine("最短的一句", picked[0]),
      sampleLine("中位的一句", picked[1]),
      sampleLine("最长的一句", picked[2])
    ].join("；") +
    "。写对话时照这本书自己的路子——人物一句话的长短、口气、断句往这三条上靠：可以比最短那条还短" +
    "（一个字的回答也是回答），也可以比最长那条更长，但要真需要。别让新写的人物说起来像另一个人写的。"
  );
}

/* ────────────────── 新两段：整段样本 + 对白窗口（2026-12-04 ③） ────────────────── */

/**
 * 整段样本：从已完稿正文里取**段长中位**的一整段，不取最长也不取最短。
 * 三句孤句只教「句子长什么样」，教不了段落怎么呼吸、怎么起承——而「丝滑」是段落级的；
 * 「最长的一句」多半最抒情、比喻最密，等于教它往雕琢那边靠。这里只摆中位，不摆极值。
 * 不截断；超 `PARAGRAPH_SAMPLE_MAX_CHARS` 才按展示保护截断，并明说「已截断」。
 */
export function paragraphSampleSentence(
  assembled: AssembledContext,
  precomputedText?: string
): string {
  const paragraphs = paragraphsOf(precomputedText ?? finishedChaptersText(assembled));
  if (paragraphs.length < PARAGRAPH_SAMPLE_MIN_PARAGRAPHS) return "";
  const picked = medianByLength(paragraphs, (line) => line.length)!;
  const cut = picked.length > PARAGRAPH_SAMPLE_MAX_CHARS;
  const shown = cut ? `${picked.slice(0, PARAGRAPH_SAMPLE_MAX_CHARS)}…` : picked;
  // 截断说明独立成一句（2026-12-04 复核）：原抬头把它塞进「偶数取偏短」的括注里，
  // 且「N 字」出现两遍——这段是直接给模型读的，括注套括注会拉低整段的示范作用。
  const detail = cut
    ? `；本段原 ${picked.length} 字，已截断到 ${PARAGRAPH_SAMPLE_MAX_CHARS} 字展示`
    : `，${picked.length} 字`;
  return (
    `本书整段样本（从已完稿正文按段长中位取的一整段，段数为偶数时取偏短那一侧${detail}）：\n` +
    `${SAMPLE_LEAD}\n「${shown}」`
  );
}

/**
 * 对白窗口：一组对白段，**中间允许夹一段叙述作动作节拍**（2026-12-04 复核改）。
 *
 * 【为什么放宽】原口径要求连续 3 段纯对白，拿仓库自己的 demo-book 第一章跑：7 段里只有 2 段含引号，
 * 第三段是「他们没有再说话……」的留白叙述，结果窗口 0 组。那是网文式快节奏对白的形状，
 * 而 B-4 要的恰恰是文学式的留白与动作节拍——越接近目标文风越采不到样本，是门槛偏向，不是夹具问题。
 * 这里只改「什么算同一组」，**不动原样展示**：窗口里的对白与动作节拍逐段照抄，不改写、不截断到半句。
 *
 * 【节拍与换场怎么分】窗口凑够 3 段对白之前（B-3 的结构下限）遇到的一段叙述算节拍，留在组内；
 * 凑够之后再遇叙述视为换场，当前组收尾。连续两段叙述一定是换场。引号口径仍只走 `dialogueBalance`。
 * 成组条件：至少 2 段对白、组内至少 3 段——避免摆出两行的空窗口。
 */
function dialogueWindows(text: string): string[][] {
  const windows: string[][] = [];
  let run: string[] = [];
  let quoted = 0;
  let narrationStreak = 0;
  const flush = () => {
    if (quoted >= 2 && run.length >= 3) windows.push(run);
    run = [];
    quoted = 0;
    narrationStreak = 0;
  };
  for (const line of paragraphsOf(text)) {
    if (dialogueBalance(line).quoted > 0) {
      run.push(line);
      quoted += 1;
      narrationStreak = 0;
    } else if (run.length > 0 && quoted < 3 && narrationStreak === 0) {
      run.push(line); // 动作节拍：原样留在窗口里
      narrationStreak = 1;
    } else {
      flush();
    }
  }
  flush();
  return windows;
}

/** 对白窗口的渲染：摆 `maxRounds` 段（整段原样，不截断到半句）；不足 3 段返回空串。 */
function renderDialogueWindow(run: readonly string[] | null, maxRounds: number): string {
  if (run === null) return "";
  const shown = run.slice(0, Math.min(Math.max(maxRounds, 0), DIALOGUE_SAMPLE_MAX_ROUNDS));
  if (shown.length < 3) return "";
  return (
    `本书对白窗口（从已完稿正文按段数中位取的一组对白与动作节拍，共 ${shown.length} 段，原样保留）：\n` +
    `${SAMPLE_LEAD}\n` +
    shown.map((line, index) => `${index + 1}. ${line}`).join("\n")
  );
}

export function dialogueExchangeSampleSentence(
  assembled: AssembledContext,
  precomputedText?: string,
  maxRounds: number = DIALOGUE_SAMPLE_MAX_ROUNDS
): string {
  const windows = dialogueWindows(precomputedText ?? finishedChaptersText(assembled));
  const picked = medianByLength(windows, (run) => run.length);
  return renderDialogueWindow(picked, maxRounds);
}

/**
 * B-5 的装配口：两段一起算，合计不超 `BOOK_SAMPLE_TOTAL_CHARS` 的展示额度。
 * 超了先砍对白窗口的轮数（整轮地砍，不砍半句）；砍到不足 3 轮就整段不注入。
 * 这里只量字、不判质量——额度是展示额度，**不是判据**。
 */
export function bookSampleSections(
  assembled: AssembledContext,
  precomputedText?: string,
  budget: number = BOOK_SAMPLE_TOTAL_CHARS
): { paragraph: string; dialogue: string } {
  const text = precomputedText ?? finishedChaptersText(assembled);
  const paragraph = paragraphSampleSentence(assembled, text);
  const picked = medianByLength(dialogueWindows(text), (run) => run.length);
  let rounds = picked === null ? 0 : Math.min(picked.length, DIALOGUE_SAMPLE_MAX_ROUNDS);
  let dialogue = "";
  while (rounds >= 3) {
    dialogue = renderDialogueWindow(picked, rounds);
    if (paragraph.length + dialogue.length <= budget) break;
    rounds -= 1;
  }
  if (rounds < 3) dialogue = "";
  return { paragraph, dialogue };
}

/* ────────────────── 作者范文库（2026-12-05） ────────────────── */

/** 作者指定范文的展示额度：比自动样本略高，因为它比「中位常态」更值得占字数。 */
export const AUTHOR_SAMPLE_TOTAL_CHARS = 1000;
/** 最多摆几段：三段的呼吸样本足够，多了会把后面的规矩挤薄。 */
export const AUTHOR_SAMPLE_MAX = 3;
/** 单段最多展示多少字：超过按句子边界截，不切半句。 */
export const AUTHOR_SAMPLE_ONE_MAX_CHARS = 450;

/**
 * 作者亲手挑的范文（2026-12-05）。
 *
 * 与自动样本的分工：自动样本是「这本书平均长什么样」，这一族是「作者认定写成什么样算好」。
 * 先各取最新一段对话 / 叙述，保证两种呼吸都在场，再用最新其余段补满；合计不超展示额度。
 * 截断按句末标点走，避免摆出半句让人误以为那就是完整节奏。
 */
export function authoredSampleSection(
  samples: readonly StyleSample[],
  budget: number = AUTHOR_SAMPLE_TOTAL_CHARS
): string {
  if (samples.length === 0) return "";
  const newest = [...samples].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const picked: StyleSample[] = [];
  for (const kind of ["dialogue", "narration"] as const) {
    const sample = newest.find((item) => item.kind === kind && !picked.includes(item));
    if (sample !== undefined) picked.push(sample);
  }
  for (const sample of newest) {
    if (picked.length >= AUTHOR_SAMPLE_MAX) break;
    if (!picked.includes(sample)) picked.push(sample);
  }
  const header =
    "作者亲手挑的范文（作者明确认可的好段落，比任何规则更优先照它的呼吸与细节；" +
    "**不许复用**其中情节、人名、物件，也不许整句照搬——改几个字、换两个词都算抄）：\n";
  const lines: string[] = [];
  let used = header.length;
  for (const [index, sample] of picked.entries()) {
    const room = Math.min(AUTHOR_SAMPLE_ONE_MAX_CHARS, budget - used);
    if (room < 80) break;
    const text = clipAtSentence(sample.text, room);
    const line = `${index + 1}. 【${STYLE_SAMPLE_KIND_LABELS[sample.kind]}】${text}`;
    lines.push(line);
    used += line.length + 1;
  }
  if (lines.length === 0) return "";
  return `${header}${lines.join("\n")}`;
}

/** 按句末标点截断；找不到合适边界才硬截。末尾统一补省略号，明说不是完整段落。 */
function clipAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const window = text.slice(0, max);
  const boundary = Math.max(
    window.lastIndexOf("。"),
    window.lastIndexOf("！"),
    window.lastIndexOf("？"),
    window.lastIndexOf("」")
  );
  return boundary >= max * 0.6 ? `${window.slice(0, boundary + 1)}…` : `${window}…`;
}

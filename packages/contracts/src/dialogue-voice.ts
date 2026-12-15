/**
 * 对白声音的两枚**代理读数**（2026-12-05）：对白与叙述的句长差 ＋ 对白里的书面连接词密度。
 *
 * 【这一份是干什么的】前面几份各管一层：`text-density.ts` 量**叙述**里的信息密度（解释性起手、
 * 交代性连接词），`dialogue-rhythm.ts` 量对白**段落怎么摆**，`dialogue-repeat.ts` 量台词**复读**，
 * `dialogue.ts` 量对白**占比**。这一份量的是它们都没碰的那一层：**声音**——
 * 机器写对白和写叙述是同一个腔：人物一开口就是完整的书面句，句子里还带着叙述才用的连接词。
 * 两枚读数：
 *   ① 对白与叙述的句长差——人写的对白明显比叙述短（口语断句多），两者越接近越像同一个人在写；
 *   ② 对白里的书面连接词密度——「于是／因此／然而／继而」这类词出现在人物嘴里，就是叙述腔漏进对白。
 *
 * 【一次扫描两用】两枚读数都要引号内与引号外的字，所以只调一次 `scanQuoted`（`dialogue.ts` 的
 * 引号配对真身，不另立一套引号规则），一次拿到 `quotedText` 与 `narration`；
 * 切句与句长统计仍走 `sentencesOf` / `sentenceRhythmOf`（`ai-flavor.ts` 的真身），不另切一遍、不另算平均句长。
 *
 * 【零阈值，只摆数】同前几份的范式：两枚读数**不进任何闸**——不进 `aiFlavorGate`、不进体检起报、
 * 不进 `rankDrafts` 的排序键；两枚之间也**不加权聚合成总分**（句长差与书面词密度量纲不同，
 * 捏成一个「声音总分」得先编一套权重，那是编数）。判定仍由模型与用户看着数自己拍板。
 *
 * 【与已有判据不重复计数】书面连接词清单刻意**不收** `AI_FLAVOR_TERMS` essay 类已收的那几枚
 * （与此同时／换句话说／总而言之／综上所述／归根结底／说到底／由此可见／不难发现……）——
 * 体检按全书计它们，收进来只是把同一处命中数两遍。
 * 也**不收**「所以／然后／接着」：那三枚在对白里是正常的口语连接词（`text-density.ts` 的
 * 交代性连接词量的是**叙述**那一侧，口径不同、两份清单因此不同，不是抄了两份）。
 *
 * 【已知偏差，不掩盖】
 * - `quotedText` 是全书引号内的字按出现顺序接起来的，段与段之间**没有分隔**：
 *   上一句台词若没带句末标点，会和下一句粘成一句、把对白平均句长抬高一点。这是召回边界，不硬补。
 * - 分母是引号内文字的 UTF-16 长度（与 `text-texture.ts` 用 `text.length` 同一口径，不另洗一套）；
 *   密度随题材浮动大（群像戏、辩论场天然书面词多）。
 * 所以两枚读数只和**同一本书自己的另一版稿子**比，不和别人的书比、不当及格线。
 *
 * 【生成端已有这一条（2026-12-05 补）】`HUMAN_DIALOGUE_INSTRUCTION`（`prompt-craft.ts`）原有六条管的是
 * 形式与动机（标签、闲话、改口、段落收法、处境与关系、别互相解释），**没有**管「对白别用叙述腔」；
 * 同日补上第 7 条，与本文件两枚读数同口径：对白的句子比叙述短、常常不完整；
 * 「于是／因此／然而」这类书面连接词别进人物嘴里。写的时候拦一道、写完扫的是同一层，两端对得上。
 * 角色与角色之间「声音同质」要先把台词归到人头上才量得准，本仓没有说话人归属，**不出这一枚**。
 */

import { sentenceRhythmOf } from "./ai-flavor.js";
import { scanQuoted } from "./dialogue.js";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 对白里的**书面**连接词清单（**启发式**·定义只此一份，不导出——本刀没有第二个消费者）。
 *
 * 收的是叙述、议论里才用的那一批：因果（于是／因此／以致／故而）、转折（然而）、
 * 时序（随后／紧接着／继而／从此／自此）、补充（此外）。
 * 交替分支里长的排前面（`紧接着` 先于 `接着` 的同类情形），同一处只计一次。
 * 口语连接词（所以／然后／接着）刻意不收：人物那样说话是活的，不是叙述腔。
 */
const VOICE_WRITTEN_CONNECTIVE_PATTERN =
  /紧接着|于是|因此|然而|继而|以致|随后|从此|自此|此外|故而/g;

/** 对白里书面连接词的处数（`match` 带 g 每次调用都是全新状态，没有 lastIndex 串行坑）。 */
function writtenHits(quoted: string): number {
  return quoted.match(VOICE_WRITTEN_CONNECTIVE_PATTERN)?.length ?? 0;
}

/**
 * 对白与叙述的句长差（字，1 位小数）= 对白平均句长 − 叙述平均句长。
 *
 * **两枚平均句长都现取 `sentenceRhythmOf`**，不另算：那一枚真身同时带着样本门槛
 * （不足 `SENTENCE_SPREAD_MIN_SENTENCES` 句即 null），所以任一侧样本太短 ⇒ 本读数 null
 * ——算不出就说算不出，不在边界上编数。
 * 方向：人写的对白明显更短 ⇒ 差值为负；越接近 0 越像同一个人在写。
 */
export function sentenceLengthGap(text: string): number | null {
  const scan = scanQuoted(text);
  const quoted = sentenceRhythmOf(scan.quotedText);
  const narration = sentenceRhythmOf(scan.narration);
  if (quoted === null || narration === null) return null;
  return Math.round((quoted.mean - narration.mean) * 10) / 10;
}

/**
 * 对白里的书面连接词密度（每千字对白，2 位小数，越高越像叙述腔漏进人物嘴里）。没有对白 ⇒ null。
 */
export function quotedWrittenPerThousand(text: string): number | null {
  const quoted = scanQuoted(text).quotedText;
  if (quoted.length === 0) return null;
  return round2((writtenHits(quoted) / quoted.length) * 1000);
}

export interface DialogueVoiceReading {
  /** 与 `aiFlavorGate(t).charCount` 同一口径的字数（UTF-16 长度）。 */
  charCount: number;
  /** 引号内台词的字数——书面词密度的分母。 */
  quotedChars: number;
  /** 引号外叙述的字数。 */
  narrationChars: number;
  /** 对白平均句长 − 叙述平均句长（字，1 位小数）；任一侧不足 10 句为 null。 */
  sentenceLengthGap: number | null;
  /** 对白里的书面连接词密度（每千字对白，2 位小数）；没有对白为 null。 */
  quotedWrittenPerThousand: number | null;
}

/**
 * 两枚读数一次算齐（`check_vitality` 每稿一行）。
 *
 * 只扫一遍引号：`sentenceLengthGap` 与 `quotedWrittenPerThousand` 各自调 `scanQuoted` 就是把同一段字
 * 逐字符扫两遍，所以这里一次取齐、两枚读数从同一份 `quotedText` / `narration` 推出来
 * （同 `dialogue.ts` 里 `scanQuoted` 合并两趟扫描那条取舍）。
 */
export function dialogueVoiceOf(text: string): DialogueVoiceReading {
  const scan = scanQuoted(text);
  const quoted = sentenceRhythmOf(scan.quotedText);
  const narration = sentenceRhythmOf(scan.narration);
  return {
    charCount: text.length,
    quotedChars: scan.quotedText.length,
    narrationChars: scan.narration.length,
    sentenceLengthGap:
      quoted === null || narration === null
        ? null
        : Math.round((quoted.mean - narration.mean) * 10) / 10,
    quotedWrittenPerThousand:
      scan.quotedText.length === 0
        ? null
        : round2((writtenHits(scan.quotedText) / scan.quotedText.length) * 1000)
  };
}

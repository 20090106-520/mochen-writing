/**
 * 文本质感的三枚**代理读数**（2026-12-05）：段落错落 ＋ 具体性。
 *
 * 【这一份是干什么的】`text-vitality.ts` 量**句级**的活性（熵／句长突发度／字多样性），
 * `text-degeneration.ts` 量被削平的塌平（虚词密度／短句占比／平均句长）。
 * 这一份量的是**词表与句式判据都够不着的那一层**：
 *   ① 段落长度突发度——人写东西一句成段、三百字不分段都干得出来；机器的段落长度方差明显小。
 *   ② 模糊限定词密度——「某种／一种／说不出的」这类**给不出名字**的写法堆多了就是机器味。
 *   ③ 身体与数字锚点密度——把情绪演成身体反应、把场景落到具体数字上，是「像人」最直接的代理。
 *
 * 【零阈值，只摆数】同前两份的范式：三枚读数**不进任何闸**——不进 `aiFlavorGate`、
 * 不进体检起报、不进 `rankDrafts` 的排序键；它们之间也**不加权聚合成总分**
 * （模糊词与锚点方向相反，捏成一个「具体性总分」得先编一套权重，那是编数）。
 * 判定仍由模型与用户看着数自己拍板。
 *
 * 【为什么不给「抽象/具体比」一个数】比值要先假定两枚计数同量纲、同一把尺，
 * 而模糊词与锚点的量纲本来就不同。分开报两枚密度，读者自己比，谁也不替谁编权重。
 *
 * 【已知偏差，不掩盖】锚点按**单字**数（眼／手／口…），成词误伤躲不掉——「手段」「门口」「背景」
 * 都算命中；模糊词里的「一种」在正常中文里也常见。两处都是启发式清单的固有偏差，
 * 所以三枚读数只和**同一本书自己的另一版稿子**比，不和别人的书比、不当及格线。
 *
 * 【生成端已有覆盖，写的时候拦一道】`prompt-craft.ts` 的 `NARRATIVE_CRAFT_INSTRUCTION` 第 1 条
 * （2026-12-11 补）管的是同一族毛病：禁「某种／说不出的」这类给不出名字的说法、
 * 要求把情绪写进身体反应与手上的动作——正的正好是本文件的 `anchorPerThousand`，反的正好是
 * `vaguePerThousand`（数字锚点那头生成端没有对应条款，是这条覆盖的边界）。
 * 本文件是**写完扫的那一份**，与那句话同口径；段落突发度没有对应的提示词条款——
 * 段落长短是人自己的呼吸，写成规则就变成另一种整齐。
 */

import { SENTENCE_SPREAD_MIN_SENTENCES } from "./ai-flavor.js";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 段落长度（字）：一段 = 一行**非空**正文，与 `ai-flavor.ts` 按行扫的口径一致；空行不算段。 */
function paragraphLengths(text: string): number[] {
  const out: number[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed !== "") out.push(trimmed.length);
  }
  return out;
}

/**
 * 段落长度突发度 `(σ − μ) / (σ + μ)`（2 位小数，越大越错落；−1 = 段段等长）。
 *
 * 公式与句长突发度同一个（`text-vitality.ts` 的 `sentenceBurstiness`），样本门槛也沿用句长节奏
 * 那一枚 `SENTENCE_SPREAD_MIN_SENTENCES`——**不另定一条**：段落样本本就比句子少一个量级，
 * 另编一个门槛就等于在边界上编数。不足门槛 ⇒ null（算不出就说算不出）。
 */
export function paragraphBurstiness(text: string): number | null {
  const lengths = paragraphLengths(text);
  if (lengths.length < SENTENCE_SPREAD_MIN_SENTENCES) return null;
  const mean = lengths.reduce((sum, length) => sum + length, 0) / lengths.length;
  if (mean <= 0) return null;
  const variance = lengths.reduce((sum, length) => sum + (length - mean) ** 2, 0) / lengths.length;
  const spread = round2(Math.sqrt(variance) / mean);
  return round2((spread - 1) / (spread + 1));
}

/**
 * 模糊限定词清单（**启发式**·定义只此一份，不导出——本刀没有第二个消费者）。
 *
 * 收的是**给不出名字**的那一批：无指代的「某种／一种」、说不出来的「说不出的／说不清／难以言喻」、
 * 没有来由的「莫名的／似乎」、没有形状的「什么东西」。
 * 刻意**不收**「仿佛／好像／宛如」——那三枚已由 `AI_FLAVOR_SIMILE_PATTERN` 单独计明喻密度，
 * 收进来只是把同一处命中数两遍。
 */
const TEXTURE_VAGUE_TERMS: readonly string[] = [
  "某种",
  "一种",
  "说不出的",
  "说不清",
  "难以言喻",
  "难以名状",
  "莫名的",
  "似乎",
  "什么东西"
];

/**
 * 身体锚点单字清单（**启发式**·定义只此一份，不导出）。
 *
 * 只收单字：把情绪演成身体反应是「像人」最直接的代理（生成端「别给情绪命名」那条约束的正向读数）。
 * 刻意不收复合词（心口／胸口／太阳穴／指节）：它们里的单字（口／指）已在清单内，
 * 复合词收进来只会把同一处命中数两遍；「太阳穴」这类没有单字可依的**漏掉是召回边界**，不硬补。
 */
const TEXTURE_BODY_ANCHOR_CHARS: readonly string[] = [
  "眼",
  "耳",
  "鼻",
  "口",
  "嘴",
  "唇",
  "牙",
  "舌",
  "手",
  "指",
  "腕",
  "臂",
  "肘",
  "肩",
  "背",
  "腰",
  "膝",
  "腿",
  "脚",
  "踝",
  "脸",
  "眉",
  "额",
  "颈",
  "喉"
];

/** 数字串：ASCII 与全角数字，一串算一处（`3道疤` 算一处，不是三处）。 */
const TEXTURE_DIGIT_RUN = /[0-9０-９]+/g;

/** 模糊限定词密度（每千字，2 位小数，越高越抽象）。无字 ⇒ null。 */
export function vaguePerThousand(text: string): number | null {
  if (text.length === 0) return null;
  let hits = 0;
  for (const term of TEXTURE_VAGUE_TERMS) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(term, from);
      if (at === -1) break;
      hits += 1;
      from = at + term.length;
    }
  }
  return round2((hits / text.length) * 1000);
}

/**
 * 身体与数字锚点密度（每千字，2 位小数，越高越具体）。无字 ⇒ null。
 *
 * 命中数 = 身体锚点单字命中 ＋ 数字串处数；两者都是**锚点**，方向一致，合在一起报一枚
 * （不拆两枚：拆开只是把同一件事的读数摊薄，没有第二个消费者要它们分开）。
 */
export function anchorPerThousand(text: string): number | null {
  if (text.length === 0) return null;
  let hits = 0;
  for (const char of TEXTURE_BODY_ANCHOR_CHARS) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(char, from);
      if (at === -1) break;
      hits += 1;
      from = at + char.length;
    }
  }
  hits += text.match(TEXTURE_DIGIT_RUN)?.length ?? 0;
  return round2((hits / text.length) * 1000);
}

export interface TextureReading {
  /** 与 `aiFlavorGate(t).charCount` 同一口径的字数（UTF-16 长度）。 */
  charCount: number;
  /** 段落长度突发度（2 位小数，越大越错落，−1 = 段段等长）；不足 10 段为 null。 */
  paragraphBurstiness: number | null;
  /** 模糊限定词密度（每千字，2 位小数）；无字为 null。 */
  vaguePerThousand: number | null;
  /** 身体与数字锚点密度（每千字，2 位小数）；无字为 null。 */
  anchorPerThousand: number | null;
}

/** 三枚读数一次算齐（`check_vitality` 每稿一行，逐枚调用不如装在一起）。 */
export function textureOf(text: string): TextureReading {
  return {
    charCount: text.length,
    paragraphBurstiness: paragraphBurstiness(text),
    vaguePerThousand: vaguePerThousand(text),
    anchorPerThousand: anchorPerThousand(text)
  };
}

/**
 * 信息密度的两枚**代理读数**（2026-12-05）：解释性起手密度 ＋ 交代性连接词密度。
 *
 * 【这一份是干什么的】前四份各管一层：`ai-flavor.ts` 管**用词与句式**（词表 ＋ 认知转述等正则）、
 * `text-vitality.ts` 管**活性**（熵／突发度／多样性）、`text-degeneration.ts` 管**塌平**（虚词被削平）、
 * `text-texture.ts` 管**段落错落与具体性**（段落突发度／模糊词／身体与数字锚点）。
 * 这一份管它们都够不着的那一层：**信息密度**——同一场戏里人只挑几样写，机器什么都交代。
 * 机器最露馅的两个形状：
 *   ① 替读者把话说白——「也就是说，」「这意味着，」起头的句子，把刚演完的事再解释一遍；
 *   ② 把因果与先后全铺出来——「于是／然后／随后／因此」颗颗都在，事件靠连接词串成一串。
 *
 * 【为什么只量叙述（引号外）】对白里「所以」「然后」「其实」是**活人说话的样子**，
 * 把它量进来，读数就跟着对白占比走：一章对话多，密度就虚高，与机器味无关。
 * 故分母与命中都取 `narrationOf`（`dialogue.ts` 的引号配对真身，不另立一套引号规则）。
 *
 * 【零阈值，只摆数】同前几份的范式：两枚读数**不进任何闸**——不进 `aiFlavorGate`、
 * 不进体检起报、不进 `rankDrafts` 的排序键；两枚之间也**不加权聚合成总分**
 * （解释起手与连接词是两种毛病，捏成一个「密度总分」得先编一套权重，那是编数）。
 * 判定仍由模型与用户看着数自己拍板。
 *
 * 【与词表不重复计数】`AI_FLAVOR_TERMS` 的 essay 类已经收了「换句话说／说到底／归根结底／
 * 总而言之／综上所述／从某种意义上／在某种程度上／由此可见／不难发现／这或许就是」——
 * 同一族毛病，本文件**一个字都不收**，收进来只是把同一处命中数两遍。
 * 明喻三枚（仿佛／好像／宛如）同理不收（`AI_FLAVOR_SIMILE_PATTERN` 已单独计）。
 *
 * 【刻意不收「其实」】它在人写的叙述里也常见，收进来读数的方向就说不清了（越高越机器？越高越像人？）。
 * 宁可少报一枚，不给一个说不清方向的数。
 *
 * 【已知偏差，不掩盖】分母是叙述的 UTF-16 长度（**含标点与换行**，与 `text-texture.ts`
 * 用 `text.length` 同一口径，不另洗一套）；密度随题材浮动大（推理与群像天然连接词多）。
 * 所以两枚读数只和**同一本书自己的另一版稿子**比，不和别人的书比、不当及格线。
 *
 * 【召回边界】解释性起手只认**句首**：句中的「他早就知道，也就是说，……」不计——
 * 那是这条读数的边界，不是漏数；放宽到句中会把「也就是说」当正常插入语的地方一并咬进来。
 *
 * 【生成端已有覆盖，写的时候拦一道】`prompt-craft.ts` 的 `WRITE_STRUCTURE_FLOOR` 末句
 * （「动作或对白写完，别紧跟一句解释它是什么意思」）与 `WRITE_LOOSENING_LINE`（段末别替读者收一下、
 * 换场别靠过渡词硬接）管的是同一族毛病。本文件是**写完扫的那一份**，与它们同口径。
 */

import { sentencesOf } from "./ai-flavor.js";
import { narrationOf } from "./dialogue.js";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 解释性起手清单（**启发式**·定义只此一份，不导出——本刀没有第二个消费者）。
 *
 * 收的是**替读者把话说白**的那一批：把刚演完的事再解释一遍、或直接给读者下结论。
 * 全部是句首构式（见 `explanatoryHits`），所以是**正则**不是词表——它绑在句首位置上，
 * 与 `AI_FLAVOR_COGNITIVE_PATTERN`（「他知道，」式转述）同一路数，但那一枚管心理转述、这一枚管解说。
 */
const DENSITY_EXPLANATORY_OPENINGS =
  /^(?:也就是说|这意味着|这说明|换言之|简单来说|简单地说|确切地说|说白了)/;

/**
 * 交代性连接词清单（**启发式**·定义只此一份，不导出）。
 *
 * 收的是**把因果与先后全铺出来**的那一批：因果（于是／因此／所以／导致／以致）＋
 * 时序（随后／接着／紧接着／然后／继而／从此／自此）。
 * 交替分支里长的排前面（`紧接着` 先于 `接着`），同一处只计一次——
 * 反过来会让「紧接着」被拆成「紧」＋「接着」数两遍。
 * 刻意不收「与此同时」（`AI_FLAVOR_TERMS` 的 essay 类已收）与虚词清单里那八枚连词
 * （`DEGENERATION_PARTICLE_CHARS` 已按单字计，那是「被削平」那一层的口径，不是这一层）。
 * 与 `dialogue-voice.ts` 的书面连接词清单**不是同一份**：那一份量的是**对白里**的叙述腔
 * （于是／因此／然而／继而……，口语的「所以／然后／接着」在它那里也不收），两份各管一侧、各有各的取舍。
 */
const DENSITY_CONNECTIVE_PATTERN = /紧接着|接着|于是|因此|所以|随后|然后|继而|导致|以致|从此|自此/g;

/** 句首判定前剥掉前置标点／符号／空白（与 `sentence-opening.ts` 的 `sentenceOpeningOf` 同一口径）。 */
const LEADING_NON_TEXT = /^[\p{P}\p{S}\s]+/u;

/** 叙述里以解释性词起头的句数。切句走 `sentencesOf`（不另切一遍）。 */
function explanatoryHits(narration: string): number {
  let hits = 0;
  for (const sentence of sentencesOf(narration)) {
    if (DENSITY_EXPLANATORY_OPENINGS.test(sentence.replace(LEADING_NON_TEXT, ""))) hits += 1;
  }
  return hits;
}

/** 叙述里交代性连接词的处数（`match` 带 g 每次调用都是全新状态，没有 lastIndex 串行坑）。 */
function connectiveHits(narration: string): number {
  return narration.match(DENSITY_CONNECTIVE_PATTERN)?.length ?? 0;
}

/**
 * 解释性起手密度（每千字，2 位小数，越高越像在替读者把话说白）。叙述为空 ⇒ null。
 *
 * 命中数 ÷ **叙述**字数 × 1000（分母不含引号内的字，见文件头「为什么只量叙述」）。
 */
export function explanatoryPerThousand(text: string): number | null {
  const narration = narrationOf(text);
  if (narration.length === 0) return null;
  return round2((explanatoryHits(narration) / narration.length) * 1000);
}

/** 交代性连接词密度（每千字，2 位小数，越高越像把每一步关系都铺出来）。叙述为空 ⇒ null。 */
export function connectivePerThousand(text: string): number | null {
  const narration = narrationOf(text);
  if (narration.length === 0) return null;
  return round2((connectiveHits(narration) / narration.length) * 1000);
}

export interface DensityReading {
  /** 与 `aiFlavorGate(t).charCount` 同一口径的字数（UTF-16 长度）。 */
  charCount: number;
  /** 引号外叙述的字数——两枚密度的**分母**（全是对白的稿子这里是 0，两枚因此为 null）。 */
  narrationChars: number;
  /** 解释性起手密度（每千字，2 位小数）；叙述为空为 null。 */
  explanatoryPerThousand: number | null;
  /** 交代性连接词密度（每千字，2 位小数）；叙述为空为 null。 */
  connectivePerThousand: number | null;
}

/**
 * 两枚读数一次算齐（`check_vitality` 每稿一行）。
 *
 * 叙述只取一遍：两枚密度的分母是同一份 `narrationOf`，各取一次就是把同一段字逐字符扫两遍
 * （同 `dialogue.ts` 里 `scanQuoted` 合并两趟扫描那条取舍）。
 */
export function densityOf(text: string): DensityReading {
  const narration = narrationOf(text);
  const empty = narration.length === 0;
  return {
    charCount: text.length,
    narrationChars: narration.length,
    explanatoryPerThousand: empty
      ? null
      : round2((explanatoryHits(narration) / narration.length) * 1000),
    connectivePerThousand: empty
      ? null
      : round2((connectiveHits(narration) / narration.length) * 1000)
  };
}

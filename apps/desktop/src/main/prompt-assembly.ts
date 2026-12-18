import {
  DIALOGUE_BALANCE,
  WEB_SEARCH_TOOL_NAME,
  WEB_READ_TOOL_NAME,
  WORK_MODE_LABELS,
  analyzeAiFlavor,
  bookProjectBrief,
  chapterTaskBrief,
  dialogueBalance,
  dialogueVerdict,
  narrationPersonOf,
  narrationPersonOfText,
  scanQuoted,
  sentenceOpeningsOf,
  styleProfileOf,
  type AgentProfile,
  type BookProject,
  type DialogueBalance,
  type DocRef,
  type StyleSample
} from "@mochen/contracts";
import type { AssembledContext } from "@mochen/agent-runtime";
// 对话回复口径（2026-11-10 拆到 prompt-dialogue.ts，理由见那边的文件头——
// 这一段连注释三十来行，留在本文件里当场 814 行，破了 800 行预算）。
// 从这里转出去，原来从 prompt-assembly 引它的地方不必改。
import { DIALOGUE_REPLY_INSTRUCTION } from "./prompt-dialogue.js";
// 写正文那七段（2026-11-12 拆到 prompt-craft.ts，理由见那边的文件头）：
// 补上公共前言与去重之后本文件当场 819 行，破了 800 行预算。从这里转出去，
// 原来从 prompt-assembly 引它们的地方不必改。
import {
  AI_FLAVOR_INSTRUCTION,
  DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
  DETAIL_AND_BEAT_INSTRUCTION,
  HUMAN_CRAFT_INSTRUCTION,
  HUMAN_DIALOGUE_INSTRUCTION,
  NARRATIVE_CRAFT_INSTRUCTION,
  QUALITY_INSTRUCTION,
  WRITING_CRAFT_LEAD,
  craftSectionsFor
} from "./prompt-craft.js";
// 感官通道读数（2026-11-16 拆到 prompt-sense-channels.ts，理由见那边的文件头）。
import { senseChannelSentence } from "./prompt-sense-channels.js";
// 朱雀 AI 味检测读数（2026-12-16）：软件刚测过的结果进系统提示，模型才能「直接读到并改」。
import { zhuqueReportBlock } from "./prompt-zhuque.js";
import type { ZhuqueReading } from "./zhuque-reading.js";
// 对白段落形态（2026-11-16 拆到 prompt-dialogue-paragraph.ts，理由见那边）。
import { dialogueParagraphSentence } from "./prompt-dialogue-paragraph.js";
// 对白复读（2026-11-16 拆到 prompt-dialogue-repeat.ts，理由见那边）。
import { dialogueRepeatSentence } from "./prompt-dialogue-repeat.js";
// 本章腔调偏离（2026-11-17 拆到 prompt-chapter-drift.ts，理由见那边）。
import { chapterDriftSentence } from "./prompt-chapter-drift.js";
// 反跨章自我复读（2026-12-05 拆到 prompt-self-repeat.ts）：统计近几章的高频四到六字短语。
import { selfRepeatSentence } from "./prompt-self-repeat.js";
// 写后精修三处落点（2026-12-05 拆到 prompt-polish.ts）：审稿档只动开头第一句、最长一段、章末一拍。
import { polishSpotSection } from "./prompt-polish.js";
// 本书正面样本族（2026-12-04 拆到 prompt-samples.ts，理由见那边文件头）：
// 装配层只留 re-export，老调用方仍从 prompt-assembly 引 BOOK_SAMPLE_CHARS / 两句级样本。
import {
  BOOK_SAMPLE_CHARS,
  BOOK_SAMPLE_MIN_SENTENCES,
  SAMPLE_ONLY_MARKS,
  authoredSampleSection,
  bookSampleSections,
  dialogueSampleSentence,
  finishedChaptersText,
  voiceSampleSentence
} from "./prompt-samples.js";

export {
  BOOK_SAMPLE_CHARS,
  BOOK_SAMPLE_MIN_SENTENCES,
  dialogueSampleSentence,
  voiceSampleSentence,
  AI_FLAVOR_INSTRUCTION,
  DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
  DETAIL_AND_BEAT_INSTRUCTION,
  DIALOGUE_REPLY_INSTRUCTION,
  HUMAN_CRAFT_INSTRUCTION,
  HUMAN_DIALOGUE_INSTRUCTION,
  NARRATIVE_CRAFT_INSTRUCTION,
  QUALITY_INSTRUCTION,
  WRITING_CRAFT_LEAD
};

/**
 * 提示词装配（2026-10-08 从 agent-service.ts 拆出）。
 *
 * 拆的理由只有一个、而且是硬的那种：agent-service.ts 贴着 800 行的行数预算
 * （tools/check-source-line-budget.mjs，超限门禁直接红）。这里放的是「把一轮的现场
 * 排成一段人读的话」那半件事，跟服务编排（跑 turn、管会话、裁决提案）没有共享状态，
 * 分开后两边都能各自长大。approval-read.ts、plugin-host.ts 是为同一道预算拆出去的。
 */

/** 这本书现在的规模：文稿总篇数、其中正文的章数、正文合计字数。 */
export interface BookCounts {
  docs: number;
  chapters: number;
  /** 剥掉 frontmatter 后的非空白码点合计（与 DocRef.chars 同源）。 */
  proseChars: number;
}

/** 装配一段系统提示词需要的全部现场——少任何一项都会拼出一段说错话的提示词。 */
export interface PromptContext {
  title: string;
  stageName: string;
  chapter: DocRef | null;
  permissionLabel: string;
  /** 工作模式（2026-10-05 批次 4）：`plan` 时追加「先讲打算，别动稿」那一段。 */
  workModeLabel: string;
  /** 解析出来的智能体档案（spec §5.1）。它的 prompt 决定这一轮的人设与写入范围上限。 */
  profile: AgentProfile;
  /** 装配好的上下文包（正文已切片）。渲染成提示词块的那一份。 */
  context: AssembledContext;
  /**
   * 这一轮联网搜索开关（2026-10-08）。
   *
   * 提示词必须跟着它走：关掉时出站 tools 里根本没有 `web_search`（映射在 wireToolsFor），
   * 再教模型「联网搜索用 web_search」就是让它去调一枚不存在的工具，换来一句「没有这个工具」。
   */
  webSearchEnabled: boolean;
  /**
   * 这本书现在的规模（2026-11-12）：文稿总篇数与其中正文的章数。
   *
   * 【为什么要进提示词】真机会话里翻到的：一本完全空的书上，模型连着调了
   * `book_outline` / `book_cast` / `list_docs` 三枚工具，三个都回「这本书还没有文稿」，
   * 它才开口——回复的第一段是「这本书目前是空的。没有大纲、没有人物、没有世界观」。
   * 那一段本质是**在向用户汇报自己刚做了什么检查**，而那正是对话里最重的那层 AI 腔；
   * 三枚工具的往返也是白烧的：这件事系统提示一句话就能说清。
   *
   * 可选：老夹具不给我这一格，就当「不知道规模」——宁可少一句，也不要凭空报一个 0。
   */
  bookCounts?: BookCounts;
  /**
   * 开书立项（W-07）：新建作品时填的六项约定（题材/平台/篇幅/节奏/雷点/卖点）。
   *
   * 可选：老书没有这一格、跳过立项的新书也不传——那种情况下摘要为空串、整句不加，
   * 提示词与升级前逐字一致。文案由 contracts 的 `bookProjectBrief` 一处生成。
   */
  project?: BookProject | undefined;
  /**
   * 作者范文库（2026-12-05）：作者亲手挑的好段落，按对话 / 叙述两档注入。
   * 只给写正文与改稿的档案（craftTier !== "none"）；世界观 / 总编 / 角色档案不摆范文。
   * 可选：老夹具与空库都不传，提示词与升级前逐字一致。
   */
  styleSamples?: readonly StyleSample[] | undefined;
  /**
   * 大纲兜底（2026-12-05）：本轮上下文没有 outline 条目时，由 agent-service 从盘上补读的
   * 卷纲 / 大纲正文。上下文已带大纲时为空数组，不会出现两份候选。
   */
  outlineTexts?: readonly string[] | undefined;
  /**
   * 朱雀 AI 味检测读数（2026-12-16）：软件内的检测页刚测出的一份结果，按书根缓存在主进程
   * （`zhuque-reading.ts`）。可选：没测过 / 换了一本书 / 测的是示例文本时整段不出现，
   * 提示词与没有这一格时逐字一致。
   */
  zhuqueReport?: ZhuqueReading | null | undefined;
  /**
   * 创作空间主智能体提示词（2026-12-17）：用户在设置页「创作空间」编辑、按作品类型存的那份人设。
   * 可选——老路径 / 没配过时不传，提示词与升级前逐字一致。传了就**取代**内置档案人设那一段，
   * 因为两者都是「这一轮你是谁」，同时摆两份会让模型不知道听谁的；工具边界、对象寻址、
   * 写盘审批那些段仍由本函数照常追加，不受这份可编辑文字影响。
   */
  workspacePrompt?: string | undefined;
}

/**
 * 从 scanBook 的完整 DocRef 上数书稿规模（2026-11-12）。
 *
 * 【为什么不放在装配层】`assembleContext` 收的 docs 是精简形状（relPath/kind/title/opening），
 * 压根没有 `chars`；而「空不空」要按正文字数判，只有 `DocRef.chars`（剥 frontmatter 后的
 * 非空白码点）是准的。装配结果描述的是「这一轮装进上下文的东西」，也不该夹带整本书的元信息。
 * 放在这儿，agent-service 只多一行调用，不必为 800 行预算把同一段 reduce 抄两份。
 */
export function bookCountsOf(docs: readonly Pick<DocRef, "kind" | "chars">[]): BookCounts {
  return {
    docs: docs.length,
    chapters: docs.filter((doc) => doc.kind === "chapter").length,
    // chars 缺省一律当 0：老书 / scan 读不到的文稿，宁可判「没内容」，不可凭空报一个字数。
    proseChars: docs.reduce((sum, doc) => sum + (doc.chars ?? 0), 0)
  };
}

/**
 * 书稿规模那一句（2026-11-12）。
 *
 * 空书刻意写成一句**指令**而不是一句陈述：只说「这本书现在是空的」，模型照样会去确认一遍
 * （它不信任提示词里的现状描述）；点明「别再调工具确认」并给出下一步该问什么，它才会直接开口。
 * 有文稿时只报数——那时 `list_docs` 是它真要看清单，不该拦。
 *
 * 【「空」按字数判，不按篇数】用户点两下「新建章节」文件夹里就有文件了，内容仍是零字——
 * 按篇数判会说「有 3 篇文稿」，模型于是 read_doc 一篇篇读回来，读到的全是空白。
 */
export function bookScaleSentence(counts: BookCounts | undefined): string {
  if (counts === undefined) return "";
  if (counts.proseChars === 0) {
    return counts.docs === 0
      ? "这本书现在一篇文稿都没有（空书）。别再调工具去确认有没有文稿——" +
          "直接问用户想从哪儿开始：先定方向、先搭卷纲与人物，还是直接写第一章。"
      : `这本书现在有 ${counts.docs} 篇文稿，但都还没有内容（合计 0 字）。` +
          "别再挨篇读一遍确认——直接问用户想从哪儿开始。";
  }
  return `这本书现在有 ${counts.docs} 篇文稿，其中正文 ${counts.chapters} 章。`;
}

/**
 * 计划模式那一段的措辞（2026-10-05 批次 4）。
 *
 * 为什么要单独一段而不是只靠 writeVerdict 拦：闸只在**模型已经想动手**的时候才拦得住，
 * 而模型是看不到闸的。不先告诉它「这一轮别动稿」，它会照常起草再吃一个拒，
 * 然后换个写法重试几轮——白白烧 token，还把对话搅浑。
 *
 * 这段话的落点必须是**可批准的东西**：改哪几篇、每篇改什么、为什么。
 * 只说「别写」模型会转而输出一段散文式的建议，用户批不了。
 */
export const PLAN_MODE_INSTRUCTION =
  "这一轮是「先计划」：不要写入、不要提改动方案，只把打算讲清楚——" +
  "要改哪几篇文稿、每一篇具体改什么、为什么这么改，以及有没有你不确定的地方。" +
  "用编号列出，等用户批准后才会真正落盘。";

/**
 * 联网那段措辞（只在开关打开时进提示词）。
 *
 * 工具名从 contracts 拼，不手抄字符串：提示词里教的名字和出站 tools 里那枚 function
 * 的名字必须是同一个真身，否则模型照着提示词调一枚不存在的工具。
 * 2026-10-11 起 出网两枚：web_search 拿清单，web_read 读其中一条的正文——
 * 两枚一起教，教清分工（先搜后读），模型才不会拿搜索摘要冒充全文。
 */
export const WEB_SEARCH_INSTRUCTION =
  `联网搜索用 ${WEB_SEARCH_TOOL_NAME}（免费源）：query 用 2–4 个关键词（例：「漕运制度」「科幻 黑暗森林 设定」），` +
  "别把整句问题原样塞进去——源只认开头的词，整句会被拆成词义查询，回来的资料跟问题对不上。" +
  `需要某一条来源的正文时用 ${WEB_READ_TOOL_NAME} 读它（url 传搜索结果里的链接，只收 http/https；` +
  "同一页读完不必重复读）。搜到的资料要保存时，整理成文稿写进 materials/ 或 skills/。";

/**
 * 角色约束（2026-10-22）：把人物卡上写明的两格念给这一轮——专属说法与退场章。
 *
 * 为什么值得一段：`QUALITY_INSTRUCTION` 第 4 条只说「对话要贴人物卡」，可人物卡上的
 * `voice` / `exit` 是**frontmatter**，装配时已被剥掉，模型根本看不见——写出来的对话
 * 于是只照本书语感样本，不照这个人。这里把作者声明过的东西原样念出来，不新增任何推断。
 *
 * 两条纪律写进段里：专属说法**只在他说的话里用**（别人说不算），退场之后要写他
 * **得交代清楚是谁在回忆/转述**（那是作者的合法选择，不是禁止）。没有声明就不注入空段。
 */
export function castConstraintSentence(assembled: AssembledContext): string {
  const notes = (assembled.characterNotes ?? []).filter(
    (note) => note.voice.length > 0 || note.exit !== ""
  );
  if (notes.length === 0) return "";
  const lines = notes.map((note) => {
    const parts: string[] = [];
    if (note.voice.length > 0) {
      parts.push(
        `专属说法：${note.voice.map((one) => `「${one}」`).join("、")}` +
          "——只在他自己说的话里用，别让别的角色也这么说"
      );
    }
    if (note.exit !== "") {
      parts.push(
        `已在「${note.exit}」退场——之后不要再让他当场出场；` +
          "回忆、转述、别人提起都可以，但要在文中写清是谁在提"
      );
    }
    return `- ${note.title}：${parts.join("；")}。`;
  });
  return (
    "角色约束（这一轮上下文里的人物卡上作者写明的，写对话与安排出场时照这个来）：\n" +
    lines.join("\n") +
    "\n这些是作者自己定的，不是建议：和你的临场想法冲突时按它写。"
  );
}

/**
 * 本书套话回流（2026-10-10 三段）：把体检真身跑在**已装配的上下文**上，
 * 拿这本书自己的高频命中点名叮嘱——词库管的是「天下通病」，这段管的是「这本书的病」。
 *
 * 为什么跑在 assembled.items 上：上下文包里装的就是当前章正文、前情尾部、人物卡等
 * 也就是这一轮模型真正看得见的文字——它刚看过的写法就是它最容易模仿的写法，
 * 点名避开这些，比抽象说「别重复」有用得多。没有命中就返回空串（不注入空段）。
 */
export function bookFlavorSentence(assembled: AssembledContext): string {
  const report = analyzeAiFlavor(assembled.items.map((item) => item.text));
  const top = report.entries.slice(0, 5);
  if (top.length === 0) return "";
  return (
    "本书写法提醒（扫描自上下文，括号内是出现次数）：下面这些写法在书里已经用多了——" +
    top.map((entry) => `${entry.term}（${entry.count} 次）`).join("、") +
    "；你写新内容时避开它们，或换成别的写法。复读用滥的词句是最显眼的机器味。"
  );
}

/**
 * 各章开头防套路回流（2026-10-10 四段）：把已写各章的开头句点名摆出来，
 * 叮嘱新内容换进法。AI 连写多章最显眼的流水线味就是「每章都从同一种起手式进入」
 * （夜色深沉/雨下个不停/××睁开眼），不点名它自己意识不到。少于 2 章不注入——
 * 一章谈不上「套路」，两章起步才叫模式。
 */
export function openingsSentence(openings: readonly string[]): string {
  if (openings.length < 2) return "";
  const shown = openings
    .slice(-5)
    .map((line) => `「${line}」`)
    .join("、");
  return (
    `前面各章的开头分别是：${shown}。写新内容时开头**换一种进法**——` +
    "不必凑花样，该从哪儿进就从哪儿进；只要别连续几章同一套起手式，读者一眼就看穿是流水线。"
  );
}

/**
 * 各章结尾防套路回流（2026-11-15）：与 `openingsSentence` 对称，管「怎么出去」。
 *
 * AI 连写多章常把每章都收在总结或感叹上；把这本书自己的结句摆出来，它才看得见重复。
 * 少于 2 章不注入（一章谈不上「套路」）；纯标点/符号的分隔行（`***`）不算章尾样本。
 */
export function closingsSentence(closings: readonly string[]): string {
  const usable = closings.filter(
    (line) => line.trim() !== "" && !SAMPLE_ONLY_MARKS.test(line.trim())
  );
  if (usable.length < 2) return "";
  const shown = usable
    .slice(-5)
    .map((line) => `「${line}」`)
    .join("、");
  return (
    `前面各章的结尾分别是：${shown}。写新内容时**换一种收法**——` +
    "不必凑花样，该收在动作就收在动作，该收在半句话就收在半句；" +
    "只要别每章都用同一种收尾（尤其别每章都收在总结或感叹上）。"
  );
}

/**
 * 对话占比反馈（2026-10-10 五段）：正文过话痨或过闷都给一句提醒。
 *
 * 为什么值得喂给模型：全是对话的章没有呼吸（动作、环境、内心全缺席），
 * 全是叙述的章没有戏——这是编辑看稿的第一指标，但模型自己没有「本章说了多少话」
 * 的感觉，量出来了它才知道要往哪边找补。只统计 chapter 类条目（人物卡里的对话不算）；
 * 上下文不足 500 字不判定（样本太少）；占比在 0.03~0.65 之间是常态，不吭声。
 *
 * 2026-10-11 起：占比的量与判线真身下沉 contracts/dialogue（dialogueBalance + dialogueVerdict），
 * 与体检第六类「对话占比」同一份口径——这里只负责把判读说成人话。
 */
/** 这次上下文里所有章节正文（含当前章）：对白占比与腔调摘要共用这一份样本（2026-11-16）。 */
function chaptersText(assembled: AssembledContext): string {
  return assembled.items
    .filter((item) => item.kind === "chapter")
    .map((item) => item.text)
    .join("\n");
}

export function dialogueBalanceSentence(
  assembled: AssembledContext,
  precomputed?: DialogueBalance
): string {
  const balance = precomputed ?? dialogueBalance(chaptersText(assembled));
  if (dialogueVerdict(balance) !== "dense" && dialogueVerdict(balance) !== "silent") return "";
  const percent = Math.round(balance.ratio * 100);
  if (balance.ratio > DIALOGUE_BALANCE.denseRatio)
    return (
      `对话占比提醒：当前上下文里对话占了约 ${percent}%——话太密了。` +
      "往对话之间垫进动作、环境与内心节拍（谁在做什么、屋子什么样、空气什么味道），" +
      "别让一整章只剩你一句我一句。"
    );
  return (
    `对话占比提醒：当前上下文里几乎没有对话（约 ${percent}%）——全是叙述，戏出不来。` +
    "想想这一场有没有能让人物开口的交锋，用对话推进关系与冲突。"
  );
}

/**
 * 本书腔调摘要（2026-10-19 六段 · P0-③）：把技能库《给这本书立一本文风手册》
 * （`skill-catalog-data/bodies/文风/style-handbook.md`）的六维拆法里**量得出来的四维**
 * ——句子长度、标点脾气、对白与叙述比例、每段的收法——从已完稿正文现量出来喂给这一轮。
 *
 * 为什么值得下沉：技能原文治的是长篇最常见的退化——「每一章都在写好，于是每一章都不像前面那些章」。
 * 但那份手册此前只是「用户手动挂进技能栏才生效」的技能，默认那一轮模型根本看不见它。
 * 与另三段动态段的分工：`bookFlavorSentence` 管「避开书里用滥的写法」（向下拉）、
 * `openingsSentence` 管「开头换进法」（防流水线）、`dialogueBalanceSentence` 只在这章过密／全叙述时出声；
 * 这一段报的是**这本书自己的常态**，叮嘱保持（防漂移）——常态不吭声的三段管不着「这一章和前二十章不像」。
 *
 * 两条纪律必须写进段里，缺哪条都会反噬：
 * ① 手册只描述这本书自己的句子，**不许变成「优秀小说的写法」**（技能原文的纪律）；
 * ② 与上面那六段文风硬约束冲突时**硬约束优先**——否则模型会拿「本书习惯」当免死金牌去写禁句式。
 * 量不出来的两维（叙述距离、冲突戏写情绪还是动作）如实说「本段不报」，不硬凑一个数（§一百零五 取舍）。
 * 样本不足（非空白不足 500 字）返回空串：开书之前没有样本可拆，不注入空段。
 */
export function styleProfileSentence(
  assembled: AssembledContext,
  precomputed?: { text: string; balance: DialogueBalance }
): string {
  const text = precomputed?.text ?? chaptersText(assembled);
  const profile = styleProfileOf([text], precomputed?.balance);
  if (profile === null) return "";
  const parts: string[] = [];
  if (profile.rhythm !== null)
    parts.push(
      `句子平均 ${profile.rhythm.mean} 字、句长波动 ${profile.rhythm.spread}` +
        "（0.9 上下算有起伏，0.3 以下偏匀）"
    );
  // 段长（2026-11-15）：段不够 10 段时 paragraph 为 null，不报（样本门槛，不是质量线）。
  if (profile.paragraph !== null)
    parts.push(
      `段落平均 ${profile.paragraph.mean} 字、段长波动 ${profile.paragraph.spread}` +
        "（越大越参差；段落全一样长是机器味）"
    );
  parts.push(
    `标点脾气：每千字约 ${profile.punctuation.dash} 处破折号、` +
      `${profile.punctuation.semicolon} 处分号、${profile.punctuation.ellipsis} 处省略号`
  );
  parts.push(`对白约占 ${Math.round(profile.dialogueRatio * 100)}%（引号内字数占正文）`);
  if (profile.endsOnQuote.total > 0)
    parts.push(
      `段末标点：问号 ${Math.round(profile.endMarkShare.question * 100)}%、` +
        `感叹号 ${Math.round(profile.endMarkShare.exclamation * 100)}%、` +
        `省略号 ${Math.round(profile.endMarkShare.ellipsis * 100)}%（其余句号或其他）`
    );
  if (profile.endsOnQuote.total > 0) {
    const { count, total } = profile.endsOnQuote;
    parts.push(`收在台词上的段落 ${count}/${total} 段（约 ${Math.round((count / total) * 100)}%）`);
  }
  return (
    "本书腔调摘要（从已完稿正文实测；这是这本书自己的习惯，不是「优秀小说该有的样子」）：" +
    parts.join("；") +
    "。写新内容时保持同一腔调——句长别忽然整齐、标点别忽然换一套、对白比例别大幅偏离；" +
    "这些是这本书的底子，不是验收表：写的时候不必逐条对，读着不像这本书了再回头查是哪条偏了。" +
    "交稿时系统会量一次，只把偏得厉害的项报出来，不拦稿——偏了就偏了，别为了对齐读数把这一章写僵。" +
    "与上面的文风硬约束冲突时硬约束优先：那是下限，这条只是这本书自己的习惯。" +
    "叙述距离、冲突戏写情绪还是写动作，这两样读不出来，本段不报——按前文自己的写法来。"
  );
}

/* ────────────────── 本书正面样本族已拆到 prompt-samples.ts（2026-12-04） ────────────────── */

// 句首的刻度与「用滥」定义已下沉到 contracts（2026-11-17）：界面「本书腔调档案」要读同一份数，
// 而渲染进程不能 import main。这里原样转出去，既有从 prompt-assembly 引这三枚常量的地方不必改。
export {
  SENTENCE_OPENING_CHARS,
  SENTENCE_OPENING_MIN_COUNT,
  SENTENCE_OPENING_TOP
} from "@mochen/contracts";

/**
 * 句首趋同自查（2026-10-21）：把这本书**句子的开头**数一遍，点名用滥的那几个。
 *
 * 【为什么单开一段】`openingsSentence` 只数**章**的开头（每章第一句），`bookFlavorSentence` 数的是
 * **词**（词库命中）；「每句都从同一个主语或同一个副词起头」这两种都管不到——它不靠词表，靠节律，
 * 却是中文 AI 文最显眼、读者最先感觉到的机器味（连着三句「他没…」「她站…」，读到第三句就出戏）。
 *
 * 【口径】只取**已完稿**正文（`finishedChaptersText`，当前章半截草稿不算——同 §一百四十一）；
 * 量法住 contracts 的 `sentenceOpeningsOf`（切句、句首刻度、≥2 次的定义都在那边一处），
 * 这里只把结果说成人话。
 *
 * 【只摆不判】不进任何闸、不进体检、不新增扫描判据——没有「重复率多少算病」的判据（那要语料分位）。
 */
export function sentenceOpeningSentence(
  assembled: AssembledContext,
  precomputedText?: string
): string {
  const top = sentenceOpeningsOf([precomputedText ?? finishedChaptersText(assembled)]);
  if (top.length === 0) return "";
  return (
    "本书句首提醒（扫描自这本书已完稿的正文，括号内是出现次数）：下面这几个句子开头在书里出现得偏多——" +
    top.map(({ opening, count }) => `「${opening}」（${count} 次）`).join("、") +
    "。同一个起头在书里出现几次不奇怪，别在一段里连用——连着三句同一个词开路才出戏；" +
    "不必为了换而换：该省主语就省，从物件、声音或别人的话起也行，但别凑花样。"
  );
}

/**
 * 叙述人称读数（2026-11-15）：把这本书**叙述部分**（引号外）的第一／第三人称代词数报出来。
 *
 * 为什么值得一段：`styleProfileSentence` 量句长、标点、段长、对白比，都不管人称。而 AI 连写多章
 * 最容易犯的一种断裂，是第三人称的书里忽然整段用「我」讲——读者当场以为换了个叙述者。
 * 代词统计是代理读数（人名会替代第三人称，`third` 是下界），所以文案只报数、宣布动作，
 * 不写「本书是第一人称小说」这种判决（那要读完整章的叙述距离，见 §一百零五 取舍）。
 *
 * 口径：只取已完稿正文（当前章半截草稿不算，同 §一百四十一）；剥引号走 contracts 的
 * `narrationPersonOf`（内部复用 `narrationOf`）。样本不足或无代词返回空串。
 */
export function narrationPersonSentence(
  assembled: AssembledContext,
  precomputed?: { narration: string }
): string {
  const person = precomputed
    ? narrationPersonOfText(precomputed.narration)
    : narrationPersonOf(
        assembled.items
          .filter((item) => item.kind === "chapter" && !item.active)
          .map((item) => item.text)
      );
  if (person === null || person.dominant === "none") return "";
  const { first, third } = person;
  let base: string;
  if (first === 0)
    base =
      `本书叙述人称：已完稿正文的叙述里一个「我」都没有（第三人称代词 ${third} 处）。` +
      "这是第三人称视角——新内容别忽然改成「我」来讲（人物说的话里的「我」不算，" +
      "这里数的是引号外的叙述）；写内心也用第三人称，能演就别直接写「他想」。";
  else if (person.dominant === "tie")
    base =
      `本书叙述人称：已完稿正文的叙述里第一人称 ${first} 处、第三人称 ${third} 处，两路都在用。` +
      "新内容沿用前面章节的用法，别在同一章里来回换人称。";
  else if (third === 0)
    base =
      `本书叙述人称：已完稿正文的叙述里只有第一人称（「我」${first} 处），没有第三人称代词。` +
      "新内容保持这个视角，别忽然滑成「他/她」在讲。";
  else if (person.dominant === "first")
    base =
      `本书叙述人称：已完稿正文的叙述里第一人称 ${first} 处、第三人称 ${third} 处，以第一人称为主。` +
      "新内容沿用这个视角，别在同一章里不知不觉滑成「他/她」讲。";
  else
    base =
      `本书叙述人称：已完稿正文的叙述里第一人称 ${first} 处、第三人称 ${third} 处，以第三人称为主。` +
      "新内容跟着这个视角走，别让叙述忽然用「我」开口（人物说的话里的「我」不算）。" +
      "人名承担了多数第三人称指代，这个数只是下界。";
  // 本章漂移（2026-11-16）：只比「这一章已写的部分」与全书主视角。半截草稿同样过 500 字门槛，
  // 不够就不说——开写头几行就断言换了人称，只会变成噪音。
  const draft = assembled.items.find((item) => item.kind === "chapter" && item.active);
  const inChapter = draft ? narrationPersonOf([draft.text]) : null;
  if (inChapter === null || inChapter.dominant === "none") return base;
  if (first === 0 && inChapter.first > 0)
    return (
      `${base}另外，这一章已写的部分里「我」出现了 ${inChapter.first} 次，前面各章的叙述里却一个` +
      "「我」都没有——不是人物在引号里说话，就是叙述换了人称：改回「他/她」，" +
      "心里的话用动作、细节带出来，别换成「我」讲。"
    );
  if (person.dominant === "first" && inChapter.first === 0 && inChapter.third > 0)
    return (
      `${base}另外，这一章已写的部分里一个「我」都没有，前面各章却是第一人称——` +
      "别把叙述滑成「他/她」讲。"
    );
  return base;
}

/**
 * 档案的写入范围说成一句人话（spec §5.1 约束 3：写入范围是**上限**，不是授权）。
 *
 * 为什么这句必须在这里而不是 agent-service：它和上面两段一样，是「排成一段人读的话」，
 * 不参与裁决与落盘；而闸（`checkWritePermission`）在 service 那边照旧独立生效——
 * 模型听没听懂都拦得住它，这句只是让它少撞几次墙、也少给用户解释一遍为什么。
 */
export function writeScopeSentence(profile: AgentProfile): string {
  const scope = profile.writeScope;
  if (scope.kind === "none") return `本轮你是「${profile.name}」，只出批注式提案，不直接改文稿。`;
  if (scope.kind === "current-chapter") {
    return scope.appendOnly === true
      ? `本轮你是「${profile.name}」，改动只限当前章，且默认只在文末追加；改前文要单独提案。`
      : `本轮你是「${profile.name}」，改动只限当前章。`;
  }
  return `本轮你是「${profile.name}」，改动只限：${scope.kinds.join(" / ")}。`;
}

/**
 * Plan 2 的临时装配：只带作品名、阶段名、当前文稿与权限档。
 * Plan 3 起在末尾接上「档案提示词 + 上下文包」——spec §5 的上下文包（#6 档案线）由
 * agent-runtime 的 assembleContext 装，本函数只负责把它排成一段人读的话。
 */
export function defaultPromptFor(context: PromptContext): string {
  // 本书套话回流与开头防套路先各算一次（判定与取值同源，不跑两遍）。
  const bookFlavor = bookFlavorSentence(context.context);
  const openingHint = openingsSentence(context.context.openings ?? []);
  // 各章结尾防套路（2026-11-15）：与开头那段对称，管「怎么出去」——少于两章不加。
  const closingHint = closingsSentence(context.context.closings ?? []);
  // 对白占比与腔调摘要共用一次拼串、一次引号扫描（2026-11-16）。
  const allText = chaptersText(context.context);
  const allScan = scanQuoted(allText);
  const dialogueHint = dialogueBalanceSentence(context.context, allScan.balance);
  // 本书腔调摘要（六段 · P0-③）：把《文风手册》六维里量得出来的四维报给模型，防「写着写着不像自己」。
  const styleProfile = styleProfileSentence(context.context, {
    text: allText,
    balance: allScan.balance
  });
  // 「已完稿正文」是叙述人称与三段原句样本的共同样本（当前章半截草稿不算）：
  // 拼一次、扫一次，引号外的叙述直接喂给人称段（2026-11-16）。
  const finishedText = finishedChaptersText(context.context);
  const finishedScan = scanQuoted(finishedText);
  // 本章腔调偏离（2026-11-17）：拿这一章已写的部分与已完稿正文的常态比一次——
  // 交稿回执里本来就会比，这里让模型在续写时先看见。样本不足（这章不到 300 字 /
  // 本书不到 500 字）返回空串，不注入。
  const activeDraftText =
    context.context.items.find((item) => item.kind === "chapter" && item.active)?.text ?? "";
  // 叙述人称（2026-11-15）：报这本书引号外的第一/第三人称代词数，防一章里悄悄换人称。无样本不加。
  const narrationPerson = narrationPersonSentence(context.context, {
    narration: finishedScan.narration
  });
  const chapterDrift = chapterDriftSentence(finishedText, activeDraftText);
  // 本书正面样本（2026-12-04 ③）：整段样本 + 对白窗口，取自已完稿正文（不含当前章）。
  // 两段合计 ≤700 字（展示额度，不是判据），超了先砍对白窗口，见 prompt-samples.bookSampleSections。
  const { paragraph: paragraphSample, dialogue: dialogueWindow } = bookSampleSections(
    context.context,
    finishedText
  );
  // 作者范文库（2026-12-05）：只给写正文/改稿的档案，不污染世界观、总编、角色档案。
  const authoredSamples =
    context.profile.craftTier === "none" ? "" : authoredSampleSection(context.styleSamples ?? []);
  // 对白段落形态（2026-11-16）：台词单独成段还是带动作节拍——照这本书自己的排法写。
  const dialogueParagraph = dialogueParagraphSentence(finishedText);
  // 对白复读（2026-11-16）：同一句台词被反复当反应——点出来，有意的保持间隔、无意的换一句。
  const dialogueRepeat = dialogueRepeatSentence(finishedText);
  // 反跨章自我复读（2026-12-05）：近几章反复用的四到六字说法——不是禁词，只提醒换一个。
  const selfRepeat = selfRepeatSentence(context.context);
  // 句首趋同自查（九段，2026-10-21）：这本书句子开头用滥了哪几个——补 openingsSentence 只数章首、
  // bookFlavorSentence 只数词的那一层（节律层）。没有重复项就不加。
  const openingRepeat = sentenceOpeningSentence(context.context, finishedText);
  // 感官通道读数（十段，2026-10-21）：这本书偏「看」还是也写闻到／摸到／疼到——细腻层的读数。
  const senseChannels = senseChannelSentence(finishedText);
  // 角色约束（2026-10-22）：人物卡 frontmatter 里的专属说法与退场章，剥围栏后模型看不见，这里原样念。
  const castHint = castConstraintSentence(context.context);
  // 书稿规模（2026-11-12）：空书时说清「别再调工具确认」。没有这一格（老夹具）就整句不加。
  const bookScale = bookScaleSentence(context.bookCounts);
  // 开书立项（W-07）：把「写给谁、发在哪、什么不能写」摆在最前面，替代开书后一轮轮口头交代。
  const projectBrief = bookProjectBrief(context.project);
  // 章级任务单（2026-12-05）：只给写正文/改稿的档案；匹配不上当前章就不加，绝不拿错章的纲。
  // 上下文里的 outline 优先；没有时用 agent-service 从盘上补读的兜底（context.outlineTexts）。
  const outlineTexts = [
    ...context.context.items.filter((item) => item.kind === "outline").map((item) => item.text),
    ...(context.outlineTexts ?? [])
  ];
  const chapterBrief =
    context.profile.craftTier === "none"
      ? ""
      : chapterTaskBrief(outlineTexts, context.chapter?.title ?? null);
  // 写后精修（2026-12-05）：审稿档拿到整章后只动三处，走既有 propose_patch 等用户批。
  // 只给 revise 档；当前章太短或只有一段时 polishSpotSection 自己返回空串，不注入空段。
  const polishSpots =
    context.profile.craftTier === "revise" ? polishSpotSection(activeDraftText) : "";
  // 朱雀检测读数：只给写正文 / 改稿的档案（世界观、总编、角色档案不搬这份读数）。
  const zhuqueBlock =
    context.profile.craftTier === "none" ? "" : zhuqueReportBlock(context.zhuqueReport);
  return [
    "你是墨宸 AI 的写作智能体，在用户本地的一本书上工作，能直接操控这本书的资料库。",
    // 人设：创作空间里用户编辑的那份优先（按作品类型存），没编辑过就用内置档案人设。
    // 两者都是「这一轮你是谁」，只摆一份；工具边界与写盘范围仍由下面的段落照常追加。
    ...(context.workspacePrompt?.trim()
      ? [context.workspacePrompt.trim()]
      : [context.profile.prompt]),
    `当前作品：《${context.title}》；创作阶段：${context.stageName}；` +
      `当前文稿：${context.chapter?.relPath ?? "（用户还没打开文稿）"}。`,
    // 规模紧跟在「当前作品」之后：模型的第一个疑问往往是「这本书写到哪了」。
    ...(bookScale === "" ? [] : [bookScale]),
    // 立项紧跟规模：先知道这本书写到哪，再知道它写给谁、什么不能写。
    ...(projectBrief === "" ? [] : [projectBrief]),
    // 章级任务单紧跟立项：具体到这一章要发生什么，比通用规矩更能压住模板感。
    ...(chapterBrief === "" ? [] : [chapterBrief]),
    `权限档：${context.permissionLabel}。提案只有在用户批准后才写入磁盘。`,
    // 工作模式：只在「先计划」时多这一段。动手模式不摆它——摆一句「你可以直接写」
    // 反而像在鼓励它动手，而那本来就是默认行为，不需要叮嘱。
    ...(context.workModeLabel === WORK_MODE_LABELS.plan ? [PLAN_MODE_INSTRUCTION] : []),
    "书稿共 12 类，目录即类型：chapters/章节、volumes/分卷、outline/大纲、worldview/世界观、" +
      "characters/人物、factions/势力组织、locations/地图、timeline/时间线、plot/剧情、" +
      "materials/素材库、glossary/专有名词、skills/技能库。",
    "用户让你生成或补全世界观、人物、设定等内容时，直接用 write_doc 写进对应目录" +
      "（如 worldview/北境.md），文件名用简短中文标题；用户批准后左侧文稿树会自动出现。",
    // 对话回复口径（2026-11-10）：排在这里而不是文风那几段中间——先定「怎么跟人说话」，
    // 再定「怎么写小说」。放后面会被七八段写作约束淹没，模型照着写正文的架势回话。
    DIALOGUE_REPLY_INSTRUCTION,
    // 写作规矩按档案分两遍（2026-12-04 ①）：写档只给方法与闸线，改档才给全量清单，
    // 世界 / 总编 / 角色一段不给。分档真身在 prompt-craft.ts 的 craftSectionsFor，
    // 这里只按档案的 craftTier 接进来——不加 `profile.id === "..."` 这类判断。
    ...craftSectionsFor(context.profile.craftTier),
    // 写后精修（2026-12-05）：紧跟在改稿七段之后，把这一轮要动的三处原样摆出来。
    ...(polishSpots === "" ? [] : [polishSpots]),
    // 朱雀检测读数（2026-12-16）：软件刚测出的结论与问题片段摆在这里，用户说「按朱雀结果改」
    // 时模型不必再问一份；没测过则整段不出现。
    ...(zhuqueBlock === "" ? [] : [zhuqueBlock]),
    // 本书套话回流（三段）：这一轮上下文里已用滥的写法点名避开。没命中就不加这段。
    ...(bookFlavor === "" ? [] : [bookFlavor]),
    // 各章开头防套路（四段）：已有起手式点名摆出，新内容换进法。少于两章不加。
    ...(openingHint === "" ? [] : [openingHint]),
    // 各章结尾防套路（2026-11-15）：把前几章的结句摆出来，叮嘱换收法。少于两章不加。
    ...(closingHint === "" ? [] : [closingHint]),
    // 对话占比反馈（五段）：过话痨或过闷都点一句，让模型自己找补节拍。常态不加。
    ...(dialogueHint === "" ? [] : [dialogueHint]),
    // 本书腔调摘要（六段 · P0-③）：这本书自己的常态读数（句长/标点/对白/段末收法），
    // 叮嘱保持同一腔调。样本不足不加——与三段「本书现场」动态段并列。
    ...(styleProfile === "" ? [] : [styleProfile]),
    // 正面样本紧跟腔调摘要：先给数（常态），再给这本书自己写的整段与对白窗口。
    // 句级两段（voiceSampleSentence / dialogueSampleSentence）在此**不再注入**：整段样本已覆盖
    // 长短与断句，对白窗口已覆盖对话呼吸；再摆两句级样本等于把同一件事说三遍，还把两段动态
    // 样本推过 700 字展示额度。两段函数保留导出只是兼容老调用方，不进这一轮提示词。
    ...(paragraphSample === "" ? [] : [paragraphSample]),
    ...(dialogueWindow === "" ? [] : [dialogueWindow]),
    // 作者亲手挑的范文（2026-12-05）：与自动样本并列，但优先级更高——作者认过的才算标杆。
    ...(authoredSamples === "" ? [] : [authoredSamples]),
    // 叙述人称（2026-11-15）：这本书引号外用的是第几人称，新内容别悄悄换。样本不足不加。
    ...(narrationPerson === "" ? [] : [narrationPerson]),
    // 本章腔调偏离（2026-11-17）：这一章写到这儿已经偏了哪几条——紧跟在本书常态之后。
    ...(chapterDrift === "" ? [] : [chapterDrift]),
    // 对白段落形态（2026-11-16）：台词与动作怎么排、纯对白段占多少——照这本书自己的骨架。
    ...(dialogueParagraph === "" ? [] : [dialogueParagraph]),
    // 对白复读（2026-11-16）：把书里已经反复出现的台词原话摆出来——别再当万能反应。
    ...(dialogueRepeat === "" ? [] : [dialogueRepeat]),
    // 反跨章自我复读（2026-12-05）：近几章的高频说法摆在对白复读旁边，同一层「别再自我复制」。
    ...(selfRepeat === "" ? [] : [selfRepeat]),
    // 句首趋同自查（九段，2026-10-21）：点这本书用滥的句子开头，叮嘱换起法。没有重复项不加。
    ...(openingRepeat === "" ? [] : [openingRepeat]),
    // 感官通道读数（十段，2026-10-21）：五枚密度全列，叮嘱「别只给画面、一处就够」。空正文不加。
    ...(senseChannels === "" ? [] : [senseChannels]),
    // 角色约束（2026-10-22）：人物卡上写明的专属说法与退场章。没写就不加这段。
    ...(castHint === "" ? [] : [castHint]),
    // 联网段跟着开关走：关掉时这枚工具根本不出站，留着这段就是教模型调一枚不存在的工具。
    ...(context.webSearchEnabled ? [WEB_SEARCH_INSTRUCTION] : []),
    "改动已有文稿用 propose_patch（给 doc/anchor/replace/why），整篇新建或重写用 write_doc。",
    "anchor 必须是文中逐字存在且唯一出现的片段；不确定就先 read_doc。",
    "只读档下不要承诺写入。"
  ].join("\n");
}

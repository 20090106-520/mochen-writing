import { z } from "zod";

/**
 * 设定提案（2026-11-20）。
 *
 * 与正文提案（`EditProposal`）刻意分成两种：正文提案带 docRelPath / anchor / 指纹，
 * 全部围绕「一段已存在的文字」；设定库是 `.mochen/data/story-bible.json` 里的一条 JSON，
 * 没有锚点也没有原稿可比。硬套 EditProposal 会让审批、指纹、差异三套判据都长出分支。
 *
 * 纪律相同：模型只提、用户批准才落盘；落盘仍走 `writeBookData` 那一条通路。
 */
export const BIBLE_PROPOSAL_TYPES = ["character", "location", "timeline", "stance"] as const;
export type BibleProposalType = (typeof BIBLE_PROPOSAL_TYPES)[number];

/**
 * 人物「语言指纹」两格（2026-12-05）：`voice` = 他怎么说话（口头禅、惯用句长、说不说敬语、
 * 会不会打断人），`taboo` = 他绝不会说出口的话。
 *
 * 【为什么走提案而不是只留在提示词里】人物卡与设定库早就有这两格（`BibleEntry.voice/taboo`，
 * 装配时念成「说话：…／绝不做：…」），可模型**自己建的人物**此前只能提 title/content——
 * 指纹没地方落，下一章它就把这个人写成另一个人。AI 稿最刺眼的假之一正是「所有人都说作者腔」，
 * 而指纹必须**跟着这本书存下来**才有约束力：批准一次，之后每一轮装配都自动带上。
 *
 * 【为什么是可选】老会话里已经落盘的提案事件没有这两格；写成必填会把历史回放全部判读不懂。
 * 只对 `type=character` 有意义，别的类型带不带由宿主那一侧丢弃（不悄悄丢：回执会说明）。
 */
export const bibleProposalSchema = z.object({
  id: z.string().min(1),
  threadKey: z.string().min(1),
  turnId: z.string().min(1),
  type: z.enum(BIBLE_PROPOSAL_TYPES),
  title: z.string().min(1),
  content: z.string(),
  /** 人物怎么说话（口头禅、句长、敬语、打断人）；只对 character 有意义。 */
  voice: z.string().optional(),
  /** 人物绝不会说出口的话；只对 character 有意义。 */
  taboo: z.string().optional(),
  why: z.string().min(1),
  createdAt: z.string().min(1)
});
export type BibleProposal = z.infer<typeof bibleProposalSchema>;

/**
 * 四类的中文名（界面与回执同一份，别处不再各写一张表）。
 *
 * 【2026-12-05 加 stance】作者立场走的是同一条提案通道：模型只提、用户批准一次，
 * 之后每一轮装配都自动带上（装配层把它排在最前，不靠「本章提到」才生效）。
 */
export const BIBLE_PROPOSAL_TYPE_LABELS: Record<BibleProposalType, string> = {
  character: "人物",
  location: "地点",
  timeline: "时间线",
  stance: "作者立场"
};

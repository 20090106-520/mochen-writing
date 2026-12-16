import type { IconName } from "../types/icons";

/**
 * 右栏「审稿」下拉里的九项（P0-5 的五项 + 2026-12-11 的 AI 审稿 / AI 复审 / 自动修订
 * + 2026-12-16 黄金三章诊断）。
 *
 * 分组之前它们是八枚平铺按钮里的一半；收敛之后**入口一个都没少**，只是从平铺挪进了这颗
 * 「审稿」按钮下面。清单只住这一处：菜单行、图标、悬停那句都从这里读，
 * 组件与测试各抄一份的话，改一处就会有一处说旧话。
 */
export type ReviewToolId =
  | "ai-review"
  | "ai-recheck"
  | "auto-revise"
  | "slop"
  | "review"
  | "timeline"
  | "cast"
  | "foreshadow"
  | "golden3";

export interface ReviewTool {
  id: ReviewToolId;
  /** 菜单行上的字（读屏与悬停也用这一句，不再另写一份）。 */
  label: string;
  icon: IconName;
  /** 说清它查什么，不是「打开面板」这种没有信息的话。 */
  hint: string;
}

export const REVIEW_TOOLS: readonly ReviewTool[] = [
  {
    id: "ai-review",
    label: "AI 审稿",
    icon: "shield",
    hint: "让审稿 AI 通读本章，按逻辑、人物、节奏、连续性出修改提案"
  },
  {
    id: "ai-recheck",
    label: "AI 复审",
    icon: "check",
    hint: "修改采纳后，让审稿 AI 复核上一轮的问题是否解决，没解决再提最少修改"
  },
  {
    id: "auto-revise",
    label: "自动修订",
    icon: "sparkles",
    hint: "审稿→自动采纳→复审，最多两轮修订；会连跑最多 3 次模型，通过就停"
  },
  {
    id: "slop",
    label: "去 AI 味",
    icon: "wand",
    hint: "查这一篇里像 AI 写的句子，并给改写建议"
  },
  {
    id: "review",
    label: "审稿打分",
    icon: "chart",
    hint: "按维度给这一篇打分，指出最该改的地方"
  },
  {
    id: "timeline",
    label: "时间线核对",
    icon: "arrow-up",
    hint: "核对正文里的时间与事件顺序对不对得上"
  },
  {
    id: "cast",
    label: "人物设定核对",
    icon: "user",
    hint: "核对正文里的人物与设定表有没有冲突"
  },
  {
    id: "foreshadow",
    label: "伏笔台账",
    icon: "pin",
    hint: "看埋下的伏笔回收了没有，别漏在结局外"
  },
  {
    id: "golden3",
    label: "黄金三章",
    icon: "book",
    hint: "纯本地规则诊断前 3 章：字数、对话占比、章末钩子、开场钩子、设定灌输与冲突密度；不出网、不花 token"
  }
] as const;

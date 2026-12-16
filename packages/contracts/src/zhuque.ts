/**
 * 朱雀 AI 文本检测的读数（2026-12-16）。
 *
 * 【为什么单开一份】检测页是腾讯的远程站点，界面嵌在 `WebContentsView` 里；真正去「读」
 * 那一页的是主进程（`zhuque-read.ts` 在页面里探一次结果，再把数据洗干净递回来）。渲染层
 * 拿到的必须是**洗过的**结构化数据：远程页面是不受信的，它回来的任何字段都不能原样透传给界面。
 *
 * 【三段口径】
 * - `aiRate` 是页面自己算的「AI 生成占比」（0-100，含疑似），页面饼图上画的就是它；
 * - `humanRate` / `aiGeneratedRate` / `suspectRate` 是页面按片段切出来的三档占比
 *   （label 0 = 人工、1 = AI 生成、2 = 疑似 AI），加起来约 100；
 * - `segments` 是逐段的判定：界面据此列出「哪些段落 AI 味重」——也就是用户说的「找到问题」。
 */
export type ZhuqueVerdictLevel = "ai" | "suspect" | "human" | "unknown";

export interface ZhuqueSegment {
  /** 页面给的第几段（从 1 起）。 */
  order: number;
  level: ZhuqueVerdictLevel;
  /** 0 = 人工、1 = AI 生成、2 = 疑似 AI（页面原始 label，保留下来方便核对）。 */
  label: number;
  /** 置信度 0-1（页面没给时 0）。 */
  confidence: number;
  /** 这一段原文（远程页面给的字，已截断上限）。 */
  text: string;
}

export interface ZhuqueReport {
  /** 检测页有没有载入到可读状态（还没打开 / 还在加载时是 false）。 */
  ready: boolean;
  /** 页面上有没有一份能读的结果（还没测过 / 清空了就是 false）。 */
  hasResult: boolean;
  /** 页面此刻是不是正在检测。 */
  processing: boolean;
  /** 页面给的结论句（如「人工创作特征显著」）；读不到时是空串。 */
  verdict: string;
  /** 结论的严重度：ai = AI 味重、suspect = 可疑、human = 人工特征显著、unknown = 认不出。 */
  level: ZhuqueVerdictLevel;
  /** 页面给的 AI 生成占比（0-100）。 */
  aiRate: number | null;
  /** 人工片段占比（0-100）。 */
  humanRate: number | null;
  /** 明确判为 AI 生成的片段占比（0-100）。 */
  aiGeneratedRate: number | null;
  /** 疑似 AI 的片段占比（0-100）。 */
  suspectRate: number | null;
  segments: ZhuqueSegment[];
  /** 今日页面剩余检测次数；读不到 null。 */
  remaining: number | null;
  /** 被检测文本字数。 */
  chars: number;
  /** 当前读的是不是页面自带的示例文本（不是用户自己填的）。 */
  isExample: boolean;
}

/** 读一次的结果。`ok:false` 时 `message` 一定是一句中文（检测页没开 / 读失败）。 */
export interface ZhuqueReadResult {
  ok: boolean;
  message: string;
  report: ZhuqueReport | null;
}

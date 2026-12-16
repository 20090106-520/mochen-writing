import type { ZhuqueReport } from "@mochen/contracts";
import { installedChannelTrustDeps } from "./channel-trust.js";

/**
 * 朱雀检测读数的主进程缓存（2026-12-16）。
 *
 * 【为什么要有这一格】检测页的 `WebContentsView` 在面板收起时就会销毁；但用户关掉面板回到对话里，
 * 常会说「按刚才朱雀测的结果把 AI 味改掉」。那一份读数得留在主进程，下一轮装配系统提示时才能
 * 把它交给模型——渲染层手里那份 `report` 会随关面板清掉，模型也递不进来。
 *
 * 【三道闸】
 * - 只收「真正测出来的一份」：页面已载入、有结果、不在检测中、不是页面自带示例文本；
 * - 按书根分账：换了一本书，上一本的检测读数不该混进这一轮的提示词。书根取自
 *   `channel-trust` 里那枚已装上的 `currentBookRoot` 查询器——判据真身在 book-service，不另抄一份；
 * - 同一份读数重复读到（面板开着时每 2 秒轮询一次）不刷新 `at`：不然「检测于 …」永远显示成刚刚，
 *   旧读数会冒充刚测的。
 */
export interface ZhuqueReading {
  report: ZhuqueReport;
  /** 这份读数第一次被读到的时间（ISO 8601）。提示词里如实说「检测于 …」。 */
  at: string;
}

let latest: { reading: ZhuqueReading; root: string | null; signature: string } | null = null;

/** 当前书根：借通道授权那枚已装上的查询器（没装上时按「没有书」处理，读数不会被取用）。 */
function currentRootOf(): string | null {
  return installedChannelTrustDeps()?.currentBookRoot() ?? null;
}

/** 这一份读数值不值得留给对话用（示例文本、还没测完、没结果的都不算）。 */
export function usableZhuqueReport(
  report: ZhuqueReport | null | undefined
): report is ZhuqueReport {
  return (
    report !== null &&
    report !== undefined &&
    report.ready &&
    report.hasResult &&
    !report.processing &&
    !report.isExample
  );
}

/** 读数指纹：只看「结论、占比、字数、逐段标签与长度」，用来认出是不是同一份结果。 */
function signatureOf(report: ZhuqueReport): string {
  const segments = report.segments
    .map((seg) => `${String(seg.order)}:${String(seg.label)}:${String(seg.text.length)}`)
    .join(",");
  return [
    report.verdict,
    report.level,
    String(report.aiRate),
    String(report.aiGeneratedRate),
    String(report.suspectRate),
    String(report.humanRate),
    String(report.chars),
    segments
  ].join("|");
}

/** 主进程从检测页读到一份可用读数时调这里；不可用的直接忽略，不抹掉上一份好的。 */
export function rememberZhuqueReading(report: ZhuqueReport | null | undefined, at: string): void {
  if (!usableZhuqueReport(report)) return;
  const root = currentRootOf();
  const signature = signatureOf(report);
  // 同一本书、同一份结果：只保留最初的时间，轮询不刷新。
  if (latest !== null && latest.root === root && latest.signature === signature) return;
  latest = { reading: { report, at }, root, signature };
}

/** 当前这本书最近一次检测读数；书对不上 / 没测过时回 null（提示词里整段不出现）。 */
export function latestZhuqueReading(): ZhuqueReading | null {
  const root = currentRootOf();
  if (latest === null || root === null || latest.root !== root) return null;
  return latest.reading;
}

/** 测试用：清掉缓存（模块级状态，用例之间互不串味）。 */
export function resetZhuqueReading(): void {
  latest = null;
}

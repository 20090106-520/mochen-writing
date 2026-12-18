/**
 * 失败条的人话摘要（2026-12-17 从 AgentTimeline.vue 拆出）。
 *
 * 【为什么拆出来】免费模型限流时，原始错误是一大段英文（`Free usage limit reached…`）
 * 或一整串 OpenRouter 报错；直接丢到失败条上，用户只看到「用不了」。这里把它收敛成
 * 一句能行动的话：**额度用完了、几点后再试、或者换一个模型**。
 *
 * 判据只有这一份：AgentTimeline 只负责把结果渲染出来（铁律 6）。
 * 完整原文仍留在 `block.text`（模板的 title 上），排查时悬停可见。
 */
const MODEL_ERROR = /^模型服务端返回\s*(\d{3})\s*[：:]/;

/** 免费车道的几种拒绝话术：OpenCode 额度、OpenRouter 上游限流、本地车道锁。 */
const QUOTA_REJECTION =
  /Free usage limit reached|rate-limited upstream|open quota window|holding this lane shut locally/i;

/** 上游通常在句子里给出恢复时间：`retry after …Z` / `it lifts at …Z`。 */
const RETRY_AT = /(?:retry after|it lifts at)\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/i;

function clockOf(iso: string): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return "";
  const hh = String(at.getHours()).padStart(2, "0");
  const mm = String(at.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function quotaSentence(text: string): string {
  const iso = RETRY_AT.exec(text)?.[1];
  const clock = iso === undefined ? "" : clockOf(iso);
  return clock === ""
    ? "免费模型额度用完了：稍后再试，或在模型选择里换一个模型"
    : `免费模型额度用完了：${clock} 后再试，或在模型选择里换一个模型`;
}

export function summarizeError(text: string): string {
  const code = MODEL_ERROR.exec(text)?.[1];
  if (code !== undefined) {
    if (code === "429" || QUOTA_REJECTION.test(text)) return quotaSentence(text);
    return `模型服务暂时不可用（${code}）`;
  }
  if (QUOTA_REJECTION.test(text)) return quotaSentence(text);
  return text.replace(/\s*[（(]request id:[^)）]*[)）]/i, "").trim();
}

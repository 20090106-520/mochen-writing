/**
 * 每一轮的处理耗时（对齐 deepwrite 原版助手消息顶部的「已处理 2秒」状态行）。
 *
 * ## 判据为什么单独成一处
 * 中栏时间线的 `buildTimeline` 输出被 timeline.test.ts 逐块精确断言钉住，
 * 加一个字段或一种块都会把那批断言全打红。耗时行是**呈现**层的东西——
 * 它不需要进块序列，只要在渲染那一轮时按 user 块的 id 查得到即可。
 * ⇒ 这里从已落盘事件算一张 `user 事件 id → 耗时` 的表，模板只读这张表。
 *
 * ## 耗时怎么算
 * 事件的时间戳是**逐事件**生成的（agent-runtime 的 `stamp()` 每次 emit 都调 `deps.now()`），
 * 所以一轮里第一条 user-message 到最后一条 message 的差，就是这一轮真实的处理时长。
 * 取 message 而不是最后一条任意事件：工具/reasoning 都发生在正文之前，
 * message 落盘的那一刻才是「处理完成」。
 *
 * ## 为什么只认「已产出 message」的轮次
 * 正在处理的那一轮由 ThinkingWindow（空窗期）与 live thinking 卡接管——
 * 那边是每秒跳动的实时态；这里画的是**已完成轮次的定格耗时**，两者不能同时出现。
 * 没产出 message 的轮（被打断、只有工具卡的历史回放）没有「完成」的时刻，不画。
 */
import type { AgentEvent } from "@mochen/contracts";

export interface TurnElapsedView {
  /** 向上取整、至少 1 秒。 */
  seconds: number;
  /** 唯一文案来源：「已处理 2秒」/「已处理 1分5秒」。模板不许自己拼第二份。 */
  label: string;
}

/** 秒数 → 人话。**只有这一处说了算**（铁律 6：判据与文案只留一份）。 */
export function turnElapsedLabel(seconds: number): string {
  const whole = Math.max(1, Math.floor(seconds));
  if (whole < 60) return `已处理 ${whole}秒`;
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return rest === 0 ? `已处理 ${minutes}分` : `已处理 ${minutes}分${rest}秒`;
}

/**
 * 按 user-message 事件的 id 索引每一轮的耗时。
 * 用无原型表：事件 id 是来自盘面/推送的任意串，普通 {} 遇到 "toString" 这类键
 * 会命中继承成员（同 turnAnchors 的顾虑）。
 */
export function buildTurnElapsed(items: AgentEvent[]): Record<string, TurnElapsedView> {
  const out: Record<string, TurnElapsedView> = Object.create(null);
  const starts = new Map<string, { userId: string; ts: number }>();
  const ends = new Map<string, { lastTs: number; done: boolean }>();

  for (const event of items) {
    const ts = Date.parse(event.ts);
    if (event.type === "user-message") {
      const start = starts.get(event.turnId);
      if (Number.isFinite(ts) && start === undefined) {
        starts.set(event.turnId, { userId: event.id, ts });
      }
      continue;
    }
    if (!Number.isFinite(ts)) continue;
    let end = ends.get(event.turnId);
    if (end === undefined) {
      end = { lastTs: ts, done: false };
      ends.set(event.turnId, end);
    } else if (ts > end.lastTs) {
      end.lastTs = ts;
    }
    if (event.type === "message") end.done = true;
  }

  for (const [turnId, start] of starts) {
    const end = ends.get(turnId);
    if (end === undefined || !end.done) continue;
    const seconds = Math.max(1, Math.ceil((end.lastTs - start.ts) / 1000));
    out[start.userId] = { seconds, label: turnElapsedLabel(seconds) };
  }
  return out;
}

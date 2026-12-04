/**
 * 停止这一轮（2026-12-03 从 useAgentStore 拆出：那一份已贴 800 行预算）。
 *
 * 搬出来时顺手补上一个反馈缺口：主进程没有 controller（这一轮其实已经结束）
 * 时旧代码只返回 false，用户按了停止却什么也看不到。现在两条「没停成」都写一句人话。
 */
import type { ThreadView } from "../utils/agent-thread";
import { reasonOf } from "../utils/agent-thread";

export interface StopHost {
  notice: string;
}

/** 没停成时唯一那句反馈（无活动轮与主进程拒绝共用，别造第二种说法）。 */
const STOPPED_NOTICE = "这一轮已经结束。";

export async function stopTurn(thread: ThreadView | undefined, host: StopHost): Promise<boolean> {
  const turnId = thread?.turnId;
  if (!turnId) {
    host.notice = STOPPED_NOTICE;
    return false;
  }
  try {
    const accepted = await window.mochen.interruptTurn(turnId);
    if (!accepted) host.notice = STOPPED_NOTICE;
    return accepted;
  } catch (error) {
    const reason = reasonOf(error);
    if (thread) thread.lastError = reason;
    host.notice = `打断没能送达主进程：${reason}`;
    return false;
  }
}

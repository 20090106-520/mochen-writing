/**
 * 长对话的「消息定位」条目（2026-12-01）。
 *
 * 【它解决什么】一条几十轮的对话里，想回到「第 7 轮那句提问」只能一路往上滚。
 * 这里把**每一轮的用户原话**折成目录项：`第 7 轮 · 收紧比喻`，点一下就滚到那一条。
 *
 * 【判据不另起一份】轮次序号与截断都走 `utils/timeline.ts` 的 `turnAnchors` / `cardTurnLabel`：
 * 那是卡头「第 N 轮」的同一份来源。这里再数一遍轮次，定位目录和卡头就会出现两种编号。
 * 同一轮里只取第一条 user-message（`seen` 去重）——回放或重试可能让同一 turnId 出现两条，
 * 目录里重复两次只会让人多点一次。
 */
import type { AgentEvent } from "@mochen/contracts";
import { cardTurnLabel, turnAnchors } from "./timeline";

export interface ConversationLocatorEntry {
  /** 对应 `.agent-block` 的 `data-block-id`（用户消息块的 id 就是事件 id）。 */
  id: string;
  turnId: string;
  /** 与卡头同一句：`第 7 轮 · 收紧比喻`。 */
  label: string;
}

export function conversationLocatorEntries(items: AgentEvent[]): ConversationLocatorEntry[] {
  const anchors = turnAnchors(items);
  const seen = new Set<string>();
  const entries: ConversationLocatorEntry[] = [];
  for (const item of items) {
    if (item.type !== "user-message" || seen.has(item.turnId)) continue;
    seen.add(item.turnId);
    entries.push({ id: item.id, turnId: item.turnId, label: cardTurnLabel(anchors, item.turnId) });
  }
  return entries;
}

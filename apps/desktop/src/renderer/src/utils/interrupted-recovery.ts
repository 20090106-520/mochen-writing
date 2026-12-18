/**
 * 被打断之后：这一截写了一半的正文去哪里（2026-12-18）。
 *
 * 【病灶】作者点「停止」以后，模型已经吐出来的那半截只留在对话流里挂着「已打断」——
 * 既不能顺手拿去接着改，也没有一个「从这里再往下写」的入口。
 *
 * 【这一族只回答两件事】
 *   ① 哪条消息是「写了一半被打断」的正文（interruptedDraftOf）——空正文不算，普通消息不算；
 *   ② 能对它做什么（INTERRUPTED_RECOVERY_ACTIONS）——动作清单只有这一份，组件只渲染。
 *
 * 【动作的边界】两枚都不直接改正文、也不自动发送：都是「把一段字放进输入框」
 * （走 store 的 prefillComposer 唯一入口），发送权仍留在作者手里。
 */
import type { TimelineBlock } from "./timeline";

/** 恢复动作的编号。 */
export type InterruptedRecoveryId = "keep-draft" | "continue-write";

/** 一枚恢复动作的呈现。 */
export interface InterruptedRecoveryAction {
  id: InterruptedRecoveryId;
  label: string;
  title: string;
}

/** 能过一眼的块形状（RenderBlock 里的 elapsed 也满足它，非 message 一律返回 null）。 */
export interface InterruptedBlockLike {
  kind: TimelineBlock["kind"] | string;
  text?: string;
  interrupted?: boolean;
}

/** 「接着写」填进输入框的那一句：被打断的正文已经在同一线程历史里，不重复贴原文。 */
export const CONTINUE_WRITE_PROMPT = "接着上面被打断的地方继续写，不要重复已经写出来的内容。";

/** 打断后能做的两件事：一截留在输入框里当草稿，或让模型从断点接着写。 */
export const INTERRUPTED_RECOVERY_ACTIONS: readonly InterruptedRecoveryAction[] = [
  {
    id: "keep-draft",
    label: "存为草稿",
    title: "把这段写了一半的文字放进输入框，接着改或接着写"
  },
  {
    id: "continue-write",
    label: "接着写",
    title: "把「接着上面停下的地方继续写」填进输入框，回车即发"
  }
];

/** 这条块是不是「写了一半被打断的助手正文」：是就连原文一起交回，不是就 null（空正文不算）。 */
export function interruptedDraftOf(block: InterruptedBlockLike): string | null {
  if (block.kind !== "message" || block.interrupted !== true) return null;
  const text = block.text ?? "";
  return text.trim() === "" ? null : text;
}

/** 点一枚恢复动作之后要填进输入框的那段字。 */
export function recoveryTextOf(id: InterruptedRecoveryId, draft: string): string {
  return id === "keep-draft" ? draft : CONTINUE_WRITE_PROMPT;
}

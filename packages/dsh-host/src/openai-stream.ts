/**
 * DSH 的流式块 → OpenAI 的 `chat.completion.chunk` / `chat.completion`。
 *
 * 【口径对着谁】对着本仓自己的客户端（`packages/agent-runtime/src/provider-client.ts`）：
 * 它只读 `choices[0].delta.content` / `delta.reasoning_content` / `delta.tool_calls[]`
 * （`{index, id, function:{name, arguments}}`）与 `choices[0].finish_reason`，
 * 用量要 `prompt_tokens` / `completion_tokens` / `total_tokens` 三枚齐全才认。
 * 所以这里发**这三样**，多发的一概不发——多出来的字段对它是噪音，对别的客户端是没人测过的路径。
 *
 * 【错误怎么出】流已经开出去了（HTTP 200 已发），只能在带内出：
 * `{"error":{"message":…}}` 这一帧正是客户端 `inBandError` 认得的那一种。
 */
import type { DshChunk, DshFailure, DshTokenUsage } from "./types.js";

export interface CompletionMeta {
  readonly id: string;
  readonly model: string;
  readonly created: number;
}

function finishReasonOf(failure: boolean, kind: string): string {
  if (failure) return "stop";
  if (kind === "tool-calls") return "tool_calls";
  if (kind === "max-tokens") return "length";
  return "stop";
}

/** 用量帧：三枚数齐了才发（与客户端 `readUsage` 的口径一致，宁可不报也不凑一个）。 */
export function usagePayload(usage: DshTokenUsage): Record<string, number> {
  const promptTokens =
    usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
  const completionTokens = usage.outputTokens;
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: usage.totalTokens ?? promptTokens + completionTokens
  };
}

export function errorFrameOf(failure: DshFailure): string {
  return JSON.stringify({
    error: {
      message: failure.message,
      code: failure.code,
      ...(failure.status === undefined ? {} : { status: failure.status })
    }
  });
}

/** 流式那一侧：把每个块摊成若干帧 JSON（不含 `data: ` 前缀）。 */
export class CompletionWriter {
  /** DSH 的 block index → OpenAI 的 tool_calls 序号。两边编号不是一回事，必须自己对一次。 */
  private readonly ordinals = new Map<number, number>();
  private nextOrdinal = 0;
  private finished = false;

  constructor(private readonly meta: CompletionMeta) {}

  private frame(delta: Record<string, unknown>, finishReason: string | null): string {
    return JSON.stringify({
      id: this.meta.id,
      object: "chat.completion.chunk",
      created: this.meta.created,
      model: this.meta.model,
      choices: [{ index: 0, delta, finish_reason: finishReason }]
    });
  }

  push(chunk: DshChunk): string[] {
    if (this.finished) return [];
    switch (chunk.type) {
      case "text-delta":
        return chunk.text === "" ? [] : [this.frame({ content: chunk.text }, null)];
      case "reasoning-delta":
        return chunk.text === "" ? [] : [this.frame({ reasoning_content: chunk.text }, null)];
      case "tool-call-delta": {
        let ordinal = this.ordinals.get(chunk.index);
        if (ordinal === undefined) {
          ordinal = this.nextOrdinal;
          this.nextOrdinal += 1;
          this.ordinals.set(chunk.index, ordinal);
        }
        const fn: Record<string, unknown> = { arguments: chunk.argumentsDelta };
        // 名字只在第一片带上；OpenAI 的约定如此，客户端也只在这里读它。
        if (chunk.name !== undefined && chunk.name !== "") fn.name = chunk.name;
        const call: Record<string, unknown> = { index: ordinal, type: "function", function: fn };
        if (chunk.id !== "") call.id = chunk.id;
        return [this.frame({ tool_calls: [call] }, null)];
      }
      case "usage":
        return [
          JSON.stringify({
            id: this.meta.id,
            object: "chat.completion.chunk",
            created: this.meta.created,
            model: this.meta.model,
            choices: [],
            usage: usagePayload(chunk.usage)
          })
        ];
      case "finish": {
        this.finished = true;
        if (chunk.reason.kind === "error" || chunk.reason.kind === "aborted") {
          return [errorFrameOf(chunk.reason.failure)];
        }
        return [this.frame({}, finishReasonOf(false, chunk.reason.kind))];
      }
      default:
        // block-start / block-end 在 OpenAI 这一侧没有对应物：客户端靠 delta 自己拼块。
        return [];
    }
  }

  /** 流断了却没有 finish 块（正常不会发生）：补一帧 stop，别让客户端一直等。 */
  close(): string[] {
    if (this.finished) return [];
    this.finished = true;
    return [this.frame({}, "stop")];
  }
}

export interface CollectedToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

export interface CollectedCompletion {
  readonly content: string;
  readonly reasoning: string;
  readonly toolCalls: readonly CollectedToolCall[];
  readonly finishReason: string;
  readonly usage: Record<string, number> | undefined;
  readonly failure: DshFailure | undefined;
}

/** 非流式那一侧：把整条流收成一条完整回答。 */
export class CompletionCollector {
  private readonly text: string[] = [];
  private readonly thinking: string[] = [];
  private readonly calls = new Map<number, { id: string; name: string; args: string }>();
  private finishReason = "stop";
  private usage: Record<string, number> | undefined;
  private failure: DshFailure | undefined;

  push(chunk: DshChunk): void {
    switch (chunk.type) {
      case "text-delta":
        this.text.push(chunk.text);
        return;
      case "reasoning-delta":
        this.thinking.push(chunk.text);
        return;
      case "tool-call-delta": {
        const held = this.calls.get(chunk.index) ?? { id: "", name: "", args: "" };
        if (chunk.id !== "") held.id = chunk.id;
        if (chunk.name !== undefined && chunk.name !== "") held.name = chunk.name;
        held.args += chunk.argumentsDelta;
        this.calls.set(chunk.index, held);
        return;
      }
      case "usage":
        this.usage = usagePayload(chunk.usage);
        return;
      case "finish":
        if (chunk.reason.kind === "error" || chunk.reason.kind === "aborted") {
          this.failure = chunk.reason.failure;
          // 非流式这一侧没有「中途」可言：错了整条回 502（见 gateway 的 writeWhole），
          // finish_reason 只是占位，不给客户端看。
          this.finishReason = "stop";
          return;
        }
        this.finishReason = finishReasonOf(false, chunk.reason.kind);
        return;
      default:
        return;
    }
  }

  result(): CollectedCompletion {
    const toolCalls: CollectedToolCall[] = [...this.calls.entries()]
      .sort(([left], [right]) => left - right)
      .map(([index, held]) => ({
        id: held.id === "" ? `call_${index}` : held.id,
        name: held.name,
        arguments: held.args
      }))
      .filter((call) => call.name !== "");
    return {
      content: this.text.join(""),
      reasoning: this.thinking.join(""),
      toolCalls,
      finishReason: this.finishReason,
      usage: this.usage,
      failure: this.failure
    };
  }
}

/** 非流式的响应体。`reasoning` 只在确有推理内容时才带（客户端不读它，别塞空串）。 */
export function completionBody(
  collected: CollectedCompletion,
  meta: CompletionMeta
): Record<string, unknown> {
  const message: Record<string, unknown> = { role: "assistant", content: collected.content };
  if (collected.reasoning !== "") message.reasoning_content = collected.reasoning;
  if (collected.toolCalls.length > 0) {
    message.tool_calls = collected.toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments }
    }));
  }
  return {
    id: meta.id,
    object: "chat.completion",
    created: meta.created,
    model: meta.model,
    choices: [{ index: 0, message, finish_reason: collected.finishReason }],
    ...(collected.usage === undefined ? {} : { usage: collected.usage })
  };
}

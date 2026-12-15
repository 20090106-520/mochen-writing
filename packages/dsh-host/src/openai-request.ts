/**
 * OpenAI 兼容请求 → DSH 请求。
 *
 * 【为什么这一层必须存在】应用发出去的是 OpenAI 的 wire 形状（见 `agent-runtime/chat-message.ts`）：
 * `{ role, content }`、工具结果是 `{ role:"tool", tool_call_id }`、assistant 带 `tool_calls`。
 * DSH 认的是自己的消息树（内容块数组 + `source`）。两边**不能互相透传**，也不该在
 * 应用那一侧改——那一侧同时要对接各家真 OpenAI 端点。所以映射只做在这里一次。
 *
 * 【转换只做「形状」，不做「语义」】不猜模型、不补 system 提示、不裁历史：
 * 用户在应用里看到什么，就原样交给通道什么。截断与拼装属于模板那一层的事。
 */
import type { DshToolSchema, MessageCreators } from "./types.js";

export interface ChatRoute {
  readonly provider: string;
  readonly model: string;
}

export interface ParsedChat {
  readonly model: string;
  readonly messages: readonly unknown[];
  readonly tools: readonly DshToolSchema[] | undefined;
  readonly temperature: number | undefined;
  readonly maxTokens: number | undefined;
  readonly stop: readonly string[] | undefined;
  /** 请求体里的 `stream`（缺省按 true：应用那条管道总是要流）。 */
  readonly stream: boolean;
}

export type ParseOutcome =
  | { readonly ok: true; readonly value: ParsedChat }
  | { readonly ok: false; readonly reason: string };

type Converted =
  | { readonly kind: "message"; readonly message: unknown }
  /** 这条消息转出来是空的（比如一条没有任何内容块的 assistant），跳过它而不是塞个空壳。 */
  | { readonly kind: "empty" }
  | { readonly kind: "error"; readonly reason: string };

/** 从请求体里先取出 model：挑通道要用它，出错时也用它报。 */
export function readModelOf(body: unknown): string {
  if (typeof body !== "object" || body === null) return "";
  const value = (body as Record<string, unknown>).model;
  return typeof value === "string" ? value.trim() : "";
}

function textOf(content: unknown): string | null {
  if (content === null || content === undefined) return "";
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    if (typeof part === "object" && part !== null) {
      // 只取文本段。图片段（`image_url`）在 DSH 里得先落成附件才有意义，
      // 而本仓的对话管道本来就只发文本；这里静默跳过而不是报错，免得一个老客户端带图就整轮失败。
      const text = (part as Record<string, unknown>).text;
      if (typeof text === "string") parts.push(text);
    }
  }
  return parts.join("");
}

interface WireToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

function toolCallsOf(value: unknown): readonly WireToolCall[] | null {
  if (!Array.isArray(value)) return null;
  const calls: WireToolCall[] = [];
  for (const [index, raw] of value.entries()) {
    if (typeof raw !== "object" || raw === null) return null;
    const item = raw as Record<string, unknown>;
    const fn = item.function;
    if (typeof fn !== "object" || fn === null) return null;
    const name = (fn as Record<string, unknown>).name;
    if (typeof name !== "string" || name === "") return null;
    const args = (fn as Record<string, unknown>).arguments;
    const id = typeof item.id === "string" && item.id !== "" ? item.id : `call_${index}`;
    calls.push({ id, name, arguments: typeof args === "string" ? args : "" });
  }
  return calls;
}

/** 一条 OpenAI 消息 → 一条 DSH 消息。 */
function convertMessage(raw: unknown, creators: MessageCreators, route: ChatRoute): Converted {
  if (typeof raw !== "object" || raw === null)
    return { kind: "error", reason: "messages 里有一条不是对象。" };
  const message = raw as Record<string, unknown>;
  const role = message.role;
  const text = textOf(message.content);
  if (text === null)
    return { kind: "error", reason: "有一条消息的 content 既不是字符串也不是内容块数组。" };

  if (role === "system" || role === "developer") {
    return { kind: "message", message: creators.system(text) };
  }
  if (role === "user") {
    return { kind: "message", message: creators.user(text) };
  }
  if (role === "tool") {
    const callId = message.tool_call_id;
    if (typeof callId !== "string" || callId === "") {
      return {
        kind: "error",
        reason: "有一条工具结果消息缺 tool_call_id，接不回它对应的那次调用。"
      };
    }
    return { kind: "message", message: creators.tool(callId, text) };
  }
  if (role === "assistant") {
    const calls = toolCallsOf(message.tool_calls);
    if (calls === null) return { kind: "error", reason: "assistant 消息的 tool_calls 形状不对。" };
    const blocks: unknown[] = [];
    if (text !== "") blocks.push({ type: "text", text });
    for (const call of calls) {
      blocks.push({ type: "tool-call", id: call.id, name: call.name, arguments: call.arguments });
    }
    if (blocks.length === 0) return { kind: "empty" };
    return { kind: "message", message: creators.assistant(blocks, route) };
  }
  return { kind: "error", reason: `这条消息的 role「${String(role)}」认不出来。` };
}

function toolsOf(value: unknown): readonly DshToolSchema[] | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return null;
  const tools: DshToolSchema[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) return null;
    const item = raw as Record<string, unknown>;
    const fn = item.function;
    if (typeof fn !== "object" || fn === null) return null;
    const shape = fn as Record<string, unknown>;
    const name = shape.name;
    if (typeof name !== "string" || name === "") return null;
    const parameters = shape.parameters;
    tools.push({
      name,
      description: typeof shape.description === "string" ? shape.description : "",
      parameters:
        typeof parameters === "object" && parameters !== null
          ? (parameters as Record<string, unknown>)
          : { type: "object", properties: {} }
    });
  }
  return tools;
}

function positiveOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stopOf(value: unknown): readonly string[] | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value === "" ? undefined : [value];
  if (!Array.isArray(value)) return null;
  return value.filter((one): one is string => typeof one === "string" && one !== "");
}

/**
 * 把一次 `POST /v1/chat/completions` 的请求体转成 DSH 的请求参数。
 *
 * 出错一律回中文理由：这些字符串会原样进 `{ error: { message } }`，用户读到的是
 * 「哪一条消息不对」，而不是一个 400。
 */
export function parseChatRequest(
  body: unknown,
  creators: MessageCreators,
  route: ChatRoute
): ParseOutcome {
  if (typeof body !== "object" || body === null)
    return { ok: false, reason: "请求体不是一个 JSON 对象。" };
  const root = body as Record<string, unknown>;
  const model = readModelOf(body);
  if (model === "") return { ok: false, reason: "请求里没有 model 字段，不知道要调哪个模型。" };
  if (!Array.isArray(root.messages) || root.messages.length === 0) {
    return { ok: false, reason: "请求里没有 messages，没有什么可发的。" };
  }

  const messages: unknown[] = [];
  for (const raw of root.messages) {
    const converted = convertMessage(raw, creators, route);
    if (converted.kind === "error") return { ok: false, reason: converted.reason };
    if (converted.kind === "message") messages.push(converted.message);
  }
  if (messages.length === 0)
    return { ok: false, reason: "这一轮里没有一条能转成模型看得懂的消息。" };

  const tools = toolsOf(root.tools);
  if (tools === null)
    return {
      ok: false,
      reason:
        'tools 数组的形状不对（要 OpenAI 的 { type:"function", function:{ name, parameters } }）。'
    };
  const stop = stopOf(root.stop);
  if (stop === null) return { ok: false, reason: "stop 只能是字符串或字符串数组。" };

  const maxTokens = positiveOf(root.max_tokens) ?? positiveOf(root.max_completion_tokens);

  return {
    ok: true,
    value: {
      model,
      messages,
      tools,
      temperature: positiveOf(root.temperature),
      maxTokens,
      stop,
      stream: root.stream !== false
    }
  };
}

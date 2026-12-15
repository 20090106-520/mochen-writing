/**
 * `@mochen/dsh-host` 的出口。
 *
 * 两件事：
 * ① 起一个真 DeepSeek Harness 内核（cordis + dsh-llm）并挂 DSH 插件；
 * ② 把它的 `ctx.llm` 摊成本机 OpenAI 兼容网关，应用里按「本机端点」接进来即可。
 */
export { createDshHost } from "./host.js";
export { parseChatRequest, readModelOf } from "./openai-request.js";
export {
  CompletionCollector,
  CompletionWriter,
  completionBody,
  errorFrameOf,
  usagePayload
} from "./openai-stream.js";
export { startGateway } from "./gateway.js";
export type {
  GatewayBackend,
  GatewayHandle,
  GatewayModelRow,
  GatewayOptions,
  OpenedChat
} from "./gateway.js";
export type { ChatRoute, ParsedChat, ParseOutcome } from "./openai-request.js";
export type { CollectedCompletion, CollectedToolCall, CompletionMeta } from "./openai-stream.js";
export type {
  DshBundleInfo,
  DshChangeResult,
  DshChunk,
  DshContext,
  DshFailure,
  DshFinishReason,
  DshGenerateOptions,
  DshHost,
  DshHostOptions,
  DshHostStatus,
  DshLlm,
  DshModelInfo,
  DshPluginState,
  DshProviderCatalog,
  DshProviderInfo,
  DshToolSchema,
  DshTokenUsage,
  MessageCreators
} from "./types.js";

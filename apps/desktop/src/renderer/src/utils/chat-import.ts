/**
 * 聊天记录 / 旧对话导入（2026-12-15）。
 *
 * 对应 nwflower/dsh-chat-import 的「导入会话进作品资料」：
 * 认常见导出的纯文本（微信 / QQ 的「时间 + 昵称」头、`昵称：内容`、`**昵称**：内容`）
 * 与 JSON（[{sender, content}] 或 ChatGPT 的 {messages:[{author:{role},content:{parts}}]}）。
 * 解析成说话人 + 时间 + 正文，再排成一份可以放进素材库的 markdown。
 * 只做解析与排版，不调模型、不猜没写出来的说话人（认不出的行归「未署名」）。
 */

export type ChatLogFormat = "json" | "wechat" | "qq" | "markdown" | "inline" | "plain";

export interface ChatMessage {
  speaker: string;
  time: string;
  text: string;
}

export interface ChatParseResult {
  format: ChatLogFormat;
  messages: ChatMessage[];
  speakers: string[];
}

export interface ChatImportPreview {
  format: ChatLogFormat;
  messageCount: number;
  speakers: string[];
  first: ChatMessage[];
}

const EMPTY_RESULT: ChatParseResult = { format: "plain", messages: [], speakers: [] };

function cleanSpeaker(raw: string): string {
  return raw
    .replace(/^\*\*|\*\*$/g, "")
    .replace(/[(（]\d+[)）]\s*$/, "")
    .replace(/[：:]\s*$/, "")
    .trim();
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function contentOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((part) => {
        if (typeof part === "string") return part;
        if (part !== null && typeof part === "object") {
          return asString((part as Record<string, unknown>)["text"]);
        }
        return "";
      })
      .filter((part) => part !== "")
      .join("\n");
  }
  if (raw !== null && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    return asString(record["text"]) || contentOf(record["parts"]);
  }
  return "";
}

function messageFromJson(raw: unknown): ChatMessage | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const author = record["author"];
  const authorObj =
    author !== null && typeof author === "object" ? (author as Record<string, unknown>) : null;
  const speaker =
    asString(record["speaker"]) ||
    asString(record["sender"]) ||
    asString(record["name"]) ||
    asString(record["from"]) ||
    asString(record["user"]) ||
    asString(record["nickname"]) ||
    asString(authorObj?.["name"]) ||
    asString(authorObj?.["role"]) ||
    asString(record["author"]) ||
    "未署名";
  const time =
    asString(record["time"]) ||
    asString(record["date"]) ||
    asString(record["timestamp"]) ||
    asString(record["created_at"]) ||
    asString(record["createTime"]) ||
    "";
  const text =
    contentOf(record["content"]) ||
    asString(record["text"]) ||
    asString(record["message"]) ||
    asString(record["msg"]) ||
    asString(record["body"]);
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return { speaker, time, text: trimmed };
}

function tryParseJson(raw: string): ChatParseResult | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) return null;
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return null;
  }
  let list: unknown[] = [];
  if (Array.isArray(data)) list = data;
  else if (data !== null && typeof data === "object") {
    const record = data as Record<string, unknown>;
    for (const key of ["messages", "data", "records", "chat", "items"]) {
      const value = record[key];
      if (Array.isArray(value)) {
        list = value;
        break;
      }
    }
  }
  const messages = list.map(messageFromJson).filter((m): m is ChatMessage => m !== null);
  if (messages.length === 0) return null;
  return { format: "json", messages, speakers: speakersOf(messages) };
}

export function speakersOf(messages: readonly ChatMessage[]): string[] {
  const out: string[] = [];
  for (const message of messages) {
    if (message.speaker !== "" && !out.includes(message.speaker)) out.push(message.speaker);
  }
  return out;
}

const HEADER_RIGHT =
  /^(.{1,30}?)\s+((?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?\s+)?\d{1,2}:\d{2}(?::\d{2})?)$/u;
const HEADER_LEFT =
  /^((?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?\s+)?\d{1,2}:\d{2}(?::\d{2})?)\s+(.{1,30}?)$/u;
const INLINE_BRACKET = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^：:]{1,20})[：:]\s*(.*)$/u;
const INLINE_MARKDOWN = /^\*\*(.+?)\*\*\s*[：:]\s*(.*)$/u;
const INLINE_COLON = /^([^\s：:]{1,16})\s*[：:]\s*(.*)$/u;

function parseText(raw: string): ChatParseResult {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const messages: ChatMessage[] = [];
  let format: ChatLogFormat = "plain";
  let current: ChatMessage | null = null;

  const flush = (): void => {
    if (current !== null && current.text.trim() !== "") {
      messages.push({ ...current, text: current.text.trim() });
    }
    current = null;
  };
  const start = (speaker: string, time: string, text = ""): void => {
    flush();
    current = { speaker: speaker === "" ? "未署名" : speaker, time, text };
  };
  const append = (line: string): void => {
    if (current === null) start("未署名", "", line);
    else current.text = current.text === "" ? line : `${current.text}\n${line}`;
  };

  for (const line of lines) {
    if (line.trim() === "") {
      // TS 的控制流分析看不见闭包（start / append）对 current 的赋值，会把这里窄成 never；
      // 显式取回联合类型再判，口径与运行时一致。
      const open = current as ChatMessage | null;
      if (open !== null) open.text += "\n";
      continue;
    }
    let match: RegExpExecArray | null;

    if ((match = INLINE_BRACKET.exec(line)) !== null) {
      if (format === "plain") format = "inline";
      start(cleanSpeaker(match[2] ?? ""), match[1] ?? "", match[3] ?? "");
      flush();
      continue;
    }
    if ((match = INLINE_MARKDOWN.exec(line)) !== null) {
      format = "markdown";
      start(cleanSpeaker(match[1] ?? ""), "", match[2] ?? "");
      flush();
      continue;
    }
    if ((match = HEADER_LEFT.exec(line)) !== null) {
      format = "qq";
      start(cleanSpeaker(match[2] ?? ""), match[1] ?? "");
      continue;
    }
    if ((match = HEADER_RIGHT.exec(line)) !== null) {
      if (format === "plain") format = "wechat";
      start(cleanSpeaker(match[1] ?? ""), match[2] ?? "");
      continue;
    }
    if ((match = INLINE_COLON.exec(line)) !== null) {
      if (format === "plain") format = "inline";
      start(cleanSpeaker(match[1] ?? ""), "", match[2] ?? "");
      flush();
      continue;
    }
    append(line);
  }
  flush();
  return { format, messages, speakers: speakersOf(messages) };
}

export function parseChatLog(raw: string): ChatParseResult {
  if (raw.trim() === "") return { ...EMPTY_RESULT };
  const json = tryParseJson(raw);
  if (json !== null) return json;
  return parseText(raw);
}

export function chatImportPreview(result: ChatParseResult, limit = 4): ChatImportPreview {
  return {
    format: result.format,
    messageCount: result.messages.length,
    speakers: result.speakers,
    first: result.messages.slice(0, limit)
  };
}

export const CHAT_FORMAT_LABELS: Record<ChatLogFormat, string> = {
  json: "JSON 会话",
  wechat: "微信式（昵称 + 时间）",
  qq: "QQ 式（时间在前）",
  markdown: "Markdown 粗体说话人",
  inline: "昵称：内容",
  plain: "纯文本（未认出的行归未署名）"
};

/** 排成能放进素材库的 markdown：保留说话人、时间与原文换行。 */
export function chatToMarkdown(title: string, result: ChatParseResult, sourceName = ""): string {
  const cleanTitle = title.trim() === "" ? "聊天记录" : title.trim();
  const speakers = result.speakers.length === 0 ? "（没有认出说话人）" : result.speakers.join("、");
  const head = [
    "---",
    `title: ${cleanTitle}`,
    "importedFrom: chat-log",
    ...(sourceName.trim() === "" ? [] : [`source: ${sourceName.trim()}`]),
    `messageCount: ${result.messages.length}`,
    "---",
    "",
    `# ${cleanTitle}`,
    "",
    `> 导入自聊天记录（${CHAT_FORMAT_LABELS[result.format]}）· ${result.messages.length} 条消息 · 说话人：${speakers}`,
    "",
    "## 对话",
    ""
  ];
  const body = result.messages.map((message) => {
    const time = message.time.trim() === "" ? "" : `（${message.time.trim()}）`;
    return `**${message.speaker}**${time}：  \n${message.text}`;
  });
  return [...head, ...body].join("\n\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

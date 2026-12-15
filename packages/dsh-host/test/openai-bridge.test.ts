/**
 * 网关两头（请求怎么进来、块怎么出去）的纯函数用例。
 *
 * 【为什么只测这一层】真正「插件在不在、通道通不通」靠真机验（那要装 Bun / 撞上游限额），
 * 不适合进 CI；而这里测的是**我们自己的翻译层**——它错了的表现是「模型明明答了，
 * 应用里一个字都不显示」，且没有任何报错，属于最难查的一类。所以两个方向的帧形状都钉死。
 */
import { describe, expect, it } from "vitest";
import { parseChatRequest, readModelOf } from "../src/openai-request.js";
import {
  CompletionCollector,
  CompletionWriter,
  completionBody,
  usagePayload
} from "../src/openai-stream.js";
import type { DshChunk, DshFinishReason, MessageCreators } from "../src/types.js";

const creators: MessageCreators = {
  system: (text) => ({ role: "system", text }),
  user: (text) => ({ role: "user", text }),
  assistant: (content, source) => ({ role: "assistant", content, source }),
  tool: (callId, text) => ({ role: "tool", callId, text })
};

const route = { provider: "our-free-model", model: "deepseek-v4.1-flash-free" };

function parse(body: unknown): ReturnType<typeof parseChatRequest> {
  return parseChatRequest(body, creators, route);
}

describe("parseChatRequest", () => {
  it("四种 role 各转成对应的 DSH 消息", () => {
    const result = parse({
      model: "m1",
      messages: [
        { role: "system", content: "你是编辑器" },
        { role: "user", content: "改一句" },
        {
          role: "assistant",
          content: "好的",
          tool_calls: [
            { id: "c1", type: "function", function: { name: "read_doc", arguments: "{}" } }
          ]
        },
        { role: "tool", tool_call_id: "c1", content: "正文" }
      ]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.messages).toEqual([
      { role: "system", text: "你是编辑器" },
      { role: "user", text: "改一句" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "好的" },
          { type: "tool-call", id: "c1", name: "read_doc", arguments: "{}" }
        ],
        source: { provider: "our-free-model", model: "deepseek-v4.1-flash-free" }
      },
      { role: "tool", callId: "c1", text: "正文" }
    ]);
  });

  it("内容块数组只取文本段，工具声明转成 DSH 的 {name,description,parameters}", () => {
    const result = parse({
      model: "m1",
      messages: [{ role: "user", content: [{ type: "text", text: "甲" }, { type: "image_url" }] }],
      tools: [
        {
          type: "function",
          function: { name: "read_doc", description: "读", parameters: { type: "object" } }
        }
      ],
      temperature: 0.3,
      max_tokens: 256,
      stop: "###"
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.messages).toEqual([{ role: "user", text: "甲" }]);
    expect(result.value.tools).toEqual([
      { name: "read_doc", description: "读", parameters: { type: "object" } }
    ]);
    expect(result.value.temperature).toBe(0.3);
    expect(result.value.maxTokens).toBe(256);
    expect(result.value.stop).toEqual(["###"]);
    // 没写 stream 时按流式走：应用那条管道永远要流。
    expect(result.value.stream).toBe(true);
  });

  it("坏请求各回一句中文理由，而不是 400 空白", () => {
    expect(parse({ messages: [] })).toEqual({
      ok: false,
      reason: "请求里没有 model 字段，不知道要调哪个模型。"
    });
    expect(parse({ model: "m" })).toEqual({
      ok: false,
      reason: "请求里没有 messages，没有什么可发的。"
    });
    expect(parse({ model: "m", messages: [{ role: "nope", content: "x" }] })).toEqual({
      ok: false,
      reason: "这条消息的 role「nope」认不出来。"
    });
    expect(parse({ model: "m", messages: [{ role: "tool", content: "x" }] })).toEqual({
      ok: false,
      reason: "有一条工具结果消息缺 tool_call_id，接不回它对应的那次调用。"
    });
  });

  it("一条内容全空的 assistant 直接跳过，不塞空壳", () => {
    const result = parse({
      model: "m",
      messages: [
        { role: "user", content: "问" },
        { role: "assistant", content: "", tool_calls: [] }
      ]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.messages).toHaveLength(1);
  });

  it("readModelOf 只认字符串并去掉首尾空白", () => {
    expect(readModelOf({ model: "  m1 " })).toBe("m1");
    expect(readModelOf({ model: 3 })).toBe("");
    expect(readModelOf(null)).toBe("");
  });
});

describe("CompletionWriter", () => {
  const meta = { id: "chatcmpl-1", model: "m1", created: 1700000000 };

  function framesOf(chunks: readonly DshChunk[]): Record<string, unknown>[] {
    const writer = new CompletionWriter(meta);
    return chunks.flatMap((chunk) => writer.push(chunk)).map((line) => JSON.parse(line));
  }

  it("文本增量是 choices[0].delta.content，fixture 里没有别的字段", () => {
    const frames = framesOf([{ type: "text-delta", index: 0, text: "你好" }]);
    expect(frames).toEqual([
      {
        id: "chatcmpl-1",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: "m1",
        choices: [{ index: 0, delta: { content: "你好" }, finish_reason: null }]
      }
    ]);
  });

  it("工具调用按块序号重新编号，名字只出第一片", () => {
    const frames = framesOf([
      { type: "tool-call-delta", index: 3, id: "c1", name: "read_doc", argumentsDelta: '{"a"' },
      { type: "tool-call-delta", index: 3, id: "c1", argumentsDelta: ":1}" },
      { type: "tool-call-delta", index: 7, id: "c2", name: "write_doc", argumentsDelta: "" }
    ]);
    const calls = frames.map(
      (frame) => (frame.choices as { delta: { tool_calls: unknown[] } }[])[0]?.delta.tool_calls[0]
    );
    expect(calls).toEqual([
      { index: 0, type: "function", id: "c1", function: { name: "read_doc", arguments: '{"a"' } },
      { index: 0, type: "function", id: "c1", function: { arguments: ":1}" } },
      { index: 1, type: "function", id: "c2", function: { name: "write_doc", arguments: "" } }
    ]);
  });

  it("usage 帧的 choices 是空的，三枚数按缓存折进 prompt", () => {
    const frames = framesOf([
      { type: "usage", usage: { inputTokens: 10, outputTokens: 4, cacheReadTokens: 6 } }
    ]);
    expect(frames).toEqual([
      {
        id: "chatcmpl-1",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: "m1",
        choices: [],
        usage: { prompt_tokens: 16, completion_tokens: 4, total_tokens: 20 }
      }
    ]);
  });

  it("finish 给 finish_reason；错误在带内出一帧 error", () => {
    const stop = framesOf([{ type: "finish", reason: { kind: "tool-calls" } }]);
    expect((stop[0]?.choices as { finish_reason: string }[])[0]?.finish_reason).toBe("tool_calls");
    const length = framesOf([{ type: "finish", reason: { kind: "max-tokens" } }]);
    expect((length[0]?.choices as { finish_reason: string }[])[0]?.finish_reason).toBe("length");

    const failure = { message: "没额度了", code: "RATE_LIMIT", status: 429 } as const;
    const error: DshFinishReason = { kind: "error", failure };
    const frames = framesOf([{ type: "finish", reason: error }]);
    expect(frames).toEqual([{ error: { message: "没额度了", code: "RATE_LIMIT", status: 429 } }]);
  });

  it("finish 之后不再吐帧；close 只补一次 stop", () => {
    const writer = new CompletionWriter(meta);
    writer.push({ type: "finish", reason: { kind: "stop" } });
    expect(writer.push({ type: "text-delta", index: 0, text: "晚到的" })).toEqual([]);
    expect(writer.close()).toEqual([]);

    const idle = new CompletionWriter(meta);
    expect(idle.close()).toHaveLength(1);
    expect(idle.close()).toEqual([]);
  });
});

describe("CompletionCollector", () => {
  const meta = { id: "chatcmpl-2", model: "m1", created: 1700000000 };

  it("把分片的文本、推理、工具调用收成一条完整回答", () => {
    const collector = new CompletionCollector();
    for (const chunk of [
      { type: "reasoning-delta", index: 0, text: "想" },
      { type: "text-delta", index: 1, text: "答" },
      { type: "text-delta", index: 1, text: "案" },
      { type: "tool-call-delta", index: 2, id: "c1", name: "read_doc", argumentsDelta: "{}" },
      { type: "usage", usage: { inputTokens: 1, outputTokens: 2 } },
      { type: "finish", reason: { kind: "stop" } }
    ] satisfies DshChunk[]) {
      collector.push(chunk);
    }
    const collected = collector.result();
    expect(collected.content).toBe("答案");
    expect(collected.reasoning).toBe("想");
    expect(collected.toolCalls).toEqual([{ id: "c1", name: "read_doc", arguments: "{}" }]);
    expect(collected.failure).toBeUndefined();

    expect(completionBody(collected, meta)).toEqual({
      id: "chatcmpl-2",
      object: "chat.completion",
      created: 1700000000,
      model: "m1",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: "答案",
            reasoning_content: "想",
            tool_calls: [
              { id: "c1", type: "function", function: { name: "read_doc", arguments: "{}" } }
            ]
          },
          finish_reason: "stop"
        }
      ],
      usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 }
    });
  });

  it("出错时留下 failure，让网关回 502 而不是一条空回答", () => {
    const collector = new CompletionCollector();
    collector.push({
      type: "finish",
      reason: { kind: "error", failure: { message: "上游 429", code: "RATE_LIMIT", status: 429 } }
    });
    expect(collector.result().failure).toEqual({
      message: "上游 429",
      code: "RATE_LIMIT",
      status: 429
    });
  });

  it("usagePayload 给了 totalTokens 就用它的，不自己加", () => {
    expect(usagePayload({ inputTokens: 5, outputTokens: 5, totalTokens: 99 })).toEqual({
      prompt_tokens: 5,
      completion_tokens: 5,
      total_tokens: 99
    });
  });
});

/**
 * 网关这一层的真机用例（真起一个 HTTP 服务、真读 SSE 帧）。
 *
 * 【为什么不塞假 fetch】这一层最容易坏在「HTTP 细节」上：响应头、SSE 分行、断流后的关闭、
 * 浏览器来源拦截。这些在纯函数的用例里一条都测不到，而坏了的表现是应用里
 * 「请求发出去了，一直转圈」——所以这里真开端口、真发请求。
 */
import { afterEach, describe, expect, it } from "vitest";
import { startGateway, type GatewayBackend, type GatewayHandle } from "../src/gateway.js";
import type { DshChunk } from "../src/types.js";

let handle: GatewayHandle | null = null;

afterEach(async () => {
  await handle?.close();
  handle = null;
});

function backendOf(
  chunks: readonly DshChunk[],
  models: readonly string[] = ["m1"]
): GatewayBackend {
  return {
    models: async () => models.map((id) => ({ id, ownedBy: "fake" })),
    open: async () => ({
      model: "m1",
      provider: "fake",
      wantStream: true,
      chunks: (async function* () {
        yield* chunks;
      })()
    })
  };
}

async function start(backend: GatewayBackend): Promise<string> {
  handle = await startGateway(backend, { port: 0, log: () => undefined });
  return `http://127.0.0.1:${handle.port}`;
}

async function readSse(response: Response): Promise<string[]> {
  const text = await response.text();
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice("data: ".length));
}

describe("startGateway", () => {
  it("GET /v1/models 把通道的模型摊成 OpenAI 的 list", async () => {
    const base = await start(backendOf([], ["a", "b"]));
    const response = await fetch(`${base}/v1/models`);
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      object: string;
      data: { id: string; owned_by: string }[];
    };
    expect(payload.object).toBe("list");
    expect(payload.data).toEqual([
      { id: "a", object: "model", owned_by: "fake" },
      { id: "b", object: "model", owned_by: "fake" }
    ]);
  });

  it("POST /v1/chat/completions 流式：内容帧 + finish + [DONE]", async () => {
    const base = await start(
      backendOf([
        { type: "text-delta", index: 0, text: "你" },
        { type: "text-delta", index: 0, text: "好" },
        { type: "usage", usage: { inputTokens: 2, outputTokens: 3 } },
        { type: "finish", reason: { kind: "stop" } }
      ])
    );
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "m1", messages: [{ role: "user", content: "hi" }] })
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const frames = await readSse(response);
    expect(frames.at(-1)).toBe("[DONE]");
    const parsed = frames.slice(0, -1).map((frame) => JSON.parse(frame) as Record<string, unknown>);
    const contents = parsed
      .map((frame) => (frame.choices as { delta: { content?: string } }[])[0]?.delta.content)
      .filter((text): text is string => typeof text === "string");
    expect(contents).toEqual(["你", "好"]);
    expect(parsed.at(-1)).toMatchObject({ choices: [{ finish_reason: "stop" }] });
    expect(parsed.some((frame) => frame.usage !== undefined)).toBe(true);
  });

  it("内核报错时在带内出一帧 error（HTTP 早已 200，只能这样告诉客户端）", async () => {
    const base = await start(
      backendOf([
        {
          type: "finish",
          reason: { kind: "error", failure: { message: "没额度了", code: "RATE_LIMIT" } }
        }
      ])
    );
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      body: JSON.stringify({ model: "m1", messages: [{ role: "user", content: "hi" }] })
    });
    const frames = await readSse(response);
    expect(JSON.parse(frames[0] ?? "{}")).toEqual({
      error: { message: "没额度了", code: "RATE_LIMIT" }
    });
    expect(frames.at(-1)).toBe("[DONE]");
  });

  it("请求本身不对（内核挑不出通道）回 400，理由原样带出去", async () => {
    const base = await start({
      models: async () => [],
      open: async () => {
        throw new Error("找不到模型「nope」属于哪条通道。");
      }
    });
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      body: JSON.stringify({ model: "nope", messages: [] })
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { message: "找不到模型「nope」属于哪条通道。", code: "400" }
    });
  });

  it("带 Origin 的一律回 403（这条是挡住网页页面拿免费额度的闸）", async () => {
    const base = await start(backendOf([]));
    const response = await fetch(`${base}/v1/models`, {
      headers: { origin: "https://evil.example" }
    });
    expect(response.status).toBe(403);
  });

  it("不是合法 JSON 的请求体回 400，而不是把主进程拖死", async () => {
    const base = await start(backendOf([]));
    const response = await fetch(`${base}/v1/chat/completions`, { method: "POST", body: "{oops" });
    expect(response.status).toBe(400);
  });

  it("没这个接口回 404", async () => {
    const base = await start(backendOf([]));
    const response = await fetch(`${base}/v1/embeddings`, { method: "POST", body: "{}" });
    expect(response.status).toBe(404);
  });
});

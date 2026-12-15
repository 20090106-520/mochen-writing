/**
 * 本机 OpenAI 兼容网关（只监听回环）。
 *
 * 【为什么要网关】应用这一侧的模型管道是 OpenAI over HTTP（`provider-client.ts`），
 * 它只认 baseURL + 密钥 + SSE。把 DSH 内核的 `ctx.llm.stream()` 摊成一个
 * `POST /v1/chat/completions`，应用那边就**一行都不用改**——和接本机 Ollama 同一种接法。
 *
 * 【为什么只绑 127.0.0.1，还要挡住浏览器的 Origin】
 * 这个口子不需要密钥（密钥没有意义：本机回环、随应用起停）。代价是：任何网页都能向
 * `http://127.0.0.1:<port>` 发 POST。所以再加一条——**带 `Origin` 头的请求一律拒绝**。
 * 浏览器对跨源请求必然带这颗头，而应用主进程的 `fetch` 不带；这条判据只挡网页，不挡我们自己。
 * `Host` 头也一并核对：防 DNS rebinding 把 `evil.com` 解到 127.0.0.1。
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import {
  CompletionCollector,
  CompletionWriter,
  completionBody,
  errorFrameOf
} from "./openai-stream.js";
import type { DshChunk } from "./types.js";

/** 请求体上限：整段对话都会被重发，给足；但别让一个坏客户端把主进程撑爆。 */
const BODY_LIMIT_BYTES = 32 * 1024 * 1024;

export interface GatewayModelRow {
  readonly id: string;
  readonly ownedBy: string;
}

export interface OpenedChat {
  readonly model: string;
  readonly provider: string;
  /** 请求要不要流式。 */
  readonly wantStream: boolean;
  readonly chunks: AsyncIterable<DshChunk>;
}

export interface GatewayBackend {
  /** 现在能列出来的模型（拉模型名单那条通道用）。 */
  models(): Promise<readonly GatewayModelRow[]>;
  /** 按请求体挑通道并开出一条流；请求不对就抛，异常消息会原样进 `{ error: { message } }`。 */
  open(body: unknown, signal: AbortSignal): Promise<OpenedChat>;
}

export interface GatewayOptions {
  readonly port: number;
  readonly log: (line: string) => void;
}

export interface GatewayHandle {
  /** 真监听上的端口（传 0 时由系统分配，用例靠这一格拼地址）。 */
  readonly port: number;
  /** 关掉监听与所有在途连接（SSE 那些连接自己不会结束）。 */
  close(): Promise<void>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body)
  });
  response.end(body);
}

function sendError(response: ServerResponse, status: number, message: string): void {
  sendJson(response, status, { error: { message, code: String(status) } });
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_LIMIT_BYTES) {
        reject(new Error("请求体超过 32MB，这次没有发给内核。"));
        request.destroy();
        return;
      }
      parts.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    request.on("error", reject);
  });
}

/** 浏览器页面、非本机 Host：一条都别进来。 */
function refuseReasonOf(request: IncomingMessage, port: number): string | null {
  const origin = request.headers.origin;
  if (typeof origin === "string" && origin !== "") {
    return "这个本机网关只接受应用自己发的请求，不接受网页页面（带了 Origin 头）。";
  }
  const allowed = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
  const host = (request.headers.host ?? "").toLowerCase();
  if (!allowed.includes(host)) {
    return `这个本机网关只认 ${allowed[0]}（收到 Host: ${host === "" ? "空" : host}）。`;
  }
  return null;
}

export async function startGateway(
  backend: GatewayBackend,
  options: GatewayOptions
): Promise<GatewayHandle> {
  const sockets = new Set<Socket>();
  // 传 0 时由系统挑端口，所以 Host 判据必须按**真监听上的**那个数来核，不能用入参。
  let boundPort = options.port;

  async function writeStream(
    response: ServerResponse,
    opened: OpenedChat,
    signal: AbortSignal
  ): Promise<void> {
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    });
    const writer = new CompletionWriter({
      id: `chatcmpl-${randomUUID()}`,
      model: opened.model,
      created: Math.floor(Date.now() / 1000)
    });
    const write = (payloads: readonly string[]): void => {
      for (const payload of payloads) response.write(`data: ${payload}\n\n`);
    };
    try {
      for await (const chunk of opened.chunks) {
        if (signal.aborted) break;
        write(writer.push(chunk));
      }
      write(writer.close());
    } catch (error) {
      write([errorFrameOf({ message: `内核这一轮抛了错：${messageOf(error)}`, code: "HOST" })]);
    }
    response.write("data: [DONE]\n\n");
    response.end();
  }

  async function writeWhole(response: ServerResponse, opened: OpenedChat): Promise<void> {
    const collector = new CompletionCollector();
    for await (const chunk of opened.chunks) collector.push(chunk);
    const collected = collector.result();
    if (collected.failure !== undefined) {
      // 连接已经成功、错在内核里：502 比 200 带一条空回答诚实。
      sendError(response, 502, collected.failure.message);
      return;
    }
    sendJson(
      response,
      200,
      completionBody(collected, {
        id: `chatcmpl-${randomUUID()}`,
        model: opened.model,
        created: Math.floor(Date.now() / 1000)
      })
    );
  }

  async function handleChat(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let body: unknown;
    try {
      body = JSON.parse(await readBody(request));
    } catch (error) {
      sendError(response, 400, `请求体不是合法 JSON：${messageOf(error)}`);
      return;
    }
    const controller = new AbortController();
    // 客户端断开（用户按 Esc、窗口关了）就把上游也掐掉：不然内核那边还在烧免费额度。
    response.on("close", () => {
      if (!response.writableEnded) controller.abort();
    });
    let opened: OpenedChat;
    try {
      opened = await backend.open(body, controller.signal);
    } catch (error) {
      sendError(response, 400, messageOf(error));
      return;
    }
    if (opened.wantStream) {
      await writeStream(response, opened, controller.signal);
      return;
    }
    await writeWhole(response, opened);
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const refusal = refuseReasonOf(request, boundPort);
    if (refusal !== null) {
      sendError(response, 403, refusal);
      return;
    }
    // 地址栏里带不带 `/v1` 都认：契约常量写的是 `/v1/models`，而有人手填 baseURL 时会省掉它。
    const path = (request.url ?? "/").split("?")[0] ?? "/";
    const tail = path.replace(/\/+$/, "").replace(/^\/v1(?=\/|$)/, "") || "/";
    if (request.method === "GET" && tail === "/models") {
      try {
        const rows = await backend.models();
        sendJson(response, 200, {
          object: "list",
          data: rows.map((row) => ({ id: row.id, object: "model", owned_by: row.ownedBy }))
        });
      } catch (error) {
        sendError(response, 503, messageOf(error));
      }
      return;
    }
    if (request.method === "POST" && tail === "/chat/completions") {
      await handleChat(request, response);
      return;
    }
    sendError(response, 404, `本机网关没有这个接口：${request.method ?? ""} ${path}`);
  }

  const server = createServer((request, response) => {
    route(request, response).catch((error: unknown) => {
      options.log(`[DSH] 网关处理请求时抛了错：${messageOf(error)}`);
      if (!response.headersSent) sendError(response, 500, messageOf(error));
      else response.end();
    });
  });
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(options.port, "127.0.0.1");
  });

  const bound = server.address();
  if (bound !== null && typeof bound === "object") boundPort = bound.port;

  return {
    port: boundPort,
    async close() {
      // 先把在途连接砍掉：SSE 那些连接不会自己结束，`server.close()` 会一直等。
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}

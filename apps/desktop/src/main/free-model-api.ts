/**
 * 免费模型原生页面 ↔ 本机插件后端的那座桥（2026-12-16）。
 *
 * 【为什么不让渲染层直接 fetch】插件的数据在 DSH 的 web 服务上（随机端口），
 * 而 DSH 的接口认 `SameSite=Strict` 的会话 cookie：地址与进程 token 都只在主进程手里，
 * 渲染层既拿不到、也不该拿。这里由主进程用 `host.webUrl()` 的带 token 地址换一次 cookie，
 * 再代问 `/api/our-free-model/*`，把解析好的 JSON 递回渲染层。
 *
 * 【渲染层能说什么】只能说「问哪个端点、GET 还是 POST、这一层对象载荷」——端点必须落在
 * 下面两张白名单表里，服务器地址、鉴权、超时全由主进程按表决定；渲染层递不进 URL。
 */
import { IPC_CHANNELS, type FreeModelApiRequest, type FreeModelApiResult } from "@mochen/contracts";
import type { DshHost } from "@mochen/dsh-host";
import { handleTrusted } from "./ipc-guard.js";

/** 与 `dsh-plugin-ipc.ts` 同款：只用来登记通道，不直接依赖 electron。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/** 只读端点（GET）。整页原版前端（vendor/our-free-model）会问到的都在这儿。 */
const GET_PATHS: ReadonlySet<string> = new Set([
  "/summary",
  "/stats",
  "/perf",
  "/perf/series",
  "/outlet",
  "/subscriptions",
  "/subscriptions/discover",
  "/providers",
  "/combos",
  "/token-saver",
  "/local-optimize",
  "/clients",
  "/meta",
  "/eac/status",
  "/eac/login/poll",
  "/pool",
  "/disclaimer",
  "/announcement",
  "/announcements",
  "/picks",
  "/update/status",
  "/chan-gateway",
  "/chan-gateway/key",
  "/forward/key",
  "/forward/lan/key",
  "/forward/lan/addresses",
  "/feedback",
  "/extensions",
  "/extensions/cover",
  "/egress/url",
  "/engine/status"
]);

/** 会改状态或触发动作的端点（POST）。 */
const POST_PATHS: ReadonlySet<string> = new Set([
  "/settings",
  "/refresh",
  "/reprobe",
  "/lane/clear",
  "/lane/echo",
  "/reload-notice/ack",
  "/eac/login/start",
  "/eac/login/cancel",
  "/eac/logout",
  "/open-external",
  "/disclaimer/ack",
  "/announcement/ack",
  "/announcements/ack",
  "/announcements/refresh",
  "/update/check",
  "/update/apply",
  "/reload",
  "/providers",
  "/providers/remove",
  "/providers/test",
  "/providers/discover",
  "/combos",
  "/combos/preview",
  "/token-saver",
  "/token-saver/headroom-test",
  "/local-optimize",
  "/subscriptions/import",
  "/subscriptions/import-local",
  "/subscriptions/quota",
  "/subscriptions/enabled",
  "/subscriptions/remove",
  "/chan-gateway/apply",
  "/chan-gateway/rotate",
  "/forward/rotate",
  "/forward/lan/rotate",
  "/bench",
  "/feedback/start",
  "/feedback/poll",
  "/feedback/signout",
  "/feedback/submit",
  "/extensions/registry/refresh",
  "/extensions/install",
  "/extensions/uninstall",
  "/extensions/toggle",
  "/extensions/config",
  "/extensions/secret",
  "/extensions/self-test",
  "/engine/start",
  "/engine/refresh"
]);

/** 慢端点单独放宽超时：探测一整轮、测一次真实生成、装扩展、更新整包都不是几秒钟的事。 */
const TIMEOUT_MS: Readonly<Record<string, number>> = {
  "/refresh": 600_000,
  "/reprobe": 600_000,
  "/bench": 330_000,
  "/update/check": 60_000,
  "/update/apply": 600_000,
  "/engine/start": 120_000,
  "/engine/refresh": 60_000,
  "/providers/discover": 120_000,
  "/subscriptions/quota": 120_000,
  "/extensions/install": 120_000,
  "/extensions/registry/refresh": 120_000,
  "/eac/login/start": 30_000,
  "/eac/login/cancel": 30_000,
  "/eac/login/poll": 30_000,
  "/feedback/start": 30_000,
  "/feedback/poll": 30_000,
  "/feedback/submit": 30_000,
  "/lane/echo": 30_000
};

const DEFAULT_TIMEOUT_MS = 20_000;

/** 一轮内核进程里 token 不变，cookie 换一次就够用；内核重启（端口换了）由下一次请求现换。 */
interface Session {
  origin: string;
  cookie: string;
}
let session: Session | null = null;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function failure(message: string, status = 0): FreeModelApiResult {
  return { ok: false, status, data: null, message };
}

/** 错误体里那一句中文/英文原因；没有就空串。 */
function errorTextOf(data: unknown): string {
  if (typeof data !== "object" || data === null) return "";
  const raw = (data as { error?: unknown }).error;
  return typeof raw === "string" ? raw : "";
}

/** 带超时的 fetch：超时与网络错都抛出去，由调用方统一翻成中文。 */
async function timedFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 用带一次性 token 的地址换会话 cookie。
 *
 * `redirect: "manual"` 是为了拦住那一下 303：我们要的是 `set-cookie` 那一行，不是跟过去
 * 拿一页 HTML。换不到（内核还没 listen 完、token 对不上）时返回 null，绝不拿空 cookie 硬问。
 */
async function openSession(host: DshHost): Promise<Session | null> {
  const url = await host.webUrl();
  if (url === null) return null;
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }
  try {
    const response = await timedFetch(url, { redirect: "manual" }, DEFAULT_TIMEOUT_MS);
    const cookies =
      typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    const raw = cookies[0] ?? response.headers.get("set-cookie") ?? "";
    const pair = raw.split(";")[0]?.trim() ?? "";
    if (!pair.includes("=")) return null;
    return { origin, cookie: pair };
  } catch {
    return null;
  }
}

/** 按白名单把一次请求真正发出去（401/403 或连接失败时换一次 cookie 重试）。 */
async function send(
  host: DshHost,
  path: string,
  method: "GET" | "POST",
  body: unknown,
  timeoutMs: number,
  basePath = "/api/our-free-model"
): Promise<FreeModelApiResult> {
  const payload = method === "POST" && body !== undefined ? JSON.stringify(body) : undefined;
  let lastMessage = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (session === null) session = await openSession(host);
    const active = session;
    if (active === null) {
      return failure(
        "DSH 的 web 服务还没起来：内核还在启动，或 profile 里缺 web 这一层。稍等再试。"
      );
    }
    try {
      const response = await timedFetch(
        `${active.origin}${basePath}${path}`,
        {
          method,
          redirect: "error",
          headers: {
            cookie: active.cookie,
            ...(payload === undefined ? {} : { "content-type": "application/json" })
          },
          ...(payload === undefined ? {} : { body: payload })
        },
        timeoutMs
      );
      if ((response.status === 401 || response.status === 403) && attempt === 0) {
        session = null;
        continue;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (response.ok && contentType.startsWith("image/")) {
        const bytes = Buffer.from(await response.arrayBuffer());
        return {
          ok: true,
          status: response.status,
          data: {
            binary: true,
            mime: contentType.split(";")[0]?.trim() ?? "",
            base64: bytes.toString("base64")
          },
          message: ""
        };
      }
      const text = await response.text();
      let data: unknown = {};
      try {
        data = text === "" ? {} : (JSON.parse(text) as unknown);
      } catch {
        data = { error: text.slice(0, 200) };
      }
      return {
        ok: response.ok,
        status: response.status,
        data,
        message: response.ok ? "" : errorTextOf(data) || `插件接口回了 HTTP ${response.status}`
      };
    } catch (error) {
      session = null;
      lastMessage =
        error instanceof Error && error.name === "AbortError"
          ? `免费模型接口 ${Math.round(timeoutMs / 1000)} 秒没回话，先不等了。`
          : `免费模型接口没连上：${messageOf(error)}`;
    }
  }
  return failure(lastMessage || "免费模型接口没连上。");
}

function normalize(raw: unknown): FreeModelApiRequest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const one = raw as { path?: unknown; method?: unknown; body?: unknown };
  if (typeof one.path !== "string" || !one.path.startsWith("/")) return null;
  return {
    path: one.path,
    method: one.method === "POST" ? "POST" : "GET",
    body: one.body
  };
}

/**
 * 请求路径拆成「白名单查表用的 key」与「原样转发的 path+query」。
 *
 * 渲染层可以带查询串（`/perf/series?model=…`、`/eac/login/poll?link=…`、
 * `/extensions/cover?id=…`），但 key 只认路径本身、且必须先过 URL 解析——
 * 写成 `//evil` 或带空白的一律退回 null，不给拼接留缝。
 */
function splitPath(raw: string): { key: string; forward: string } | null {
  if (raw.startsWith("//")) return null;
  let url: URL;
  try {
    url = new URL(raw, "http://ofm.local");
  } catch {
    return null;
  }
  if (url.origin !== "http://ofm.local") return null;
  const key = url.pathname.replace(/\/+$/, "") || "/";
  return { key, forward: `${key}${url.search}` };
}

async function call(host: DshHost | null, raw: unknown): Promise<FreeModelApiResult> {
  if (host === null) {
    return failure("DSH 内核没装配起来（原因见日志里 [DSH] 那几行），免费模型页读不到数据。");
  }
  const request = normalize(raw);
  if (request === null) return failure("免费模型页的请求形状不对：要一个带端点路径的对象。");
  const method = request.method ?? "GET";
  const split = splitPath(request.path);
  if (split === null) return failure(`免费模型页没有这个接口（${method} ${request.path}）。`);
  // 渠道包（账号池 / 账本 / 渠道网关）挂在内核自己的 RPC 路由 `/api/channel-pack` 上：
  // 路径不进白名单表，只放这一条固定通道，载荷形状由渲染层按 DSH 的 RPC 信封构造。
  const isChannelRpc = method === "POST" && split.key === "/rpc/channel-pack";
  const allowed = method === "POST" ? POST_PATHS : GET_PATHS;
  if (!isChannelRpc && !allowed.has(split.key)) {
    return failure(`免费模型页没有这个接口（${method} ${request.path}）。`);
  }
  if (!host.status().running) {
    return failure("免费模型网关还没在跑：把开关关掉再打开一次，等它起来。");
  }
  if (isChannelRpc) {
    return send(host, "", method, request.body, 120_000, "/api/channel-pack");
  }
  const timeoutMs = TIMEOUT_MS[split.key] ?? DEFAULT_TIMEOUT_MS;
  return send(host, split.forward, method, request.body, timeoutMs);
}

/**
 * 模型工作台（magpie）引擎界面的协议代理（`mochen-ofm://engine/...`，接线见 ofm-engine-protocol.ts）。
 *
 * 不是通用代理：只放行 `/api/our-free-model/engine/ui` 前缀，方法只认 GET/POST/HEAD，
 * 上游地址与会话 cookie 仍只在主进程；响应保留流（引擎页面资源较多，一次性读进内存没必要）。
 */
export async function fetchOfmEngine(host: DshHost | null, request: Request): Promise<Response> {
  if (host === null) return new Response("DSH host unavailable", { status: 503 });
  if (!host.status().running) {
    return new Response("free model gateway is not running", { status: 503 });
  }
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return new Response("bad request", { status: 400 });
  }
  const prefix = "/api/our-free-model/engine/ui";
  if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) {
    return new Response("not found", { status: 404 });
  }
  if (request.method !== "GET" && request.method !== "POST" && request.method !== "HEAD") {
    return new Response("method not allowed", { status: 405 });
  }
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : new Uint8Array(await request.arrayBuffer());
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (session === null) session = await openSession(host);
    const active = session;
    if (active === null) return new Response("DSH web is not ready", { status: 503 });
    try {
      const headers: Record<string, string> = { cookie: active.cookie };
      const contentType = request.headers.get("content-type");
      if (contentType !== null) headers["content-type"] = contentType;
      const accept = request.headers.get("accept");
      if (accept !== null) headers.accept = accept;
      const upstream = await fetch(`${active.origin}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        ...(body === undefined ? {} : { body }),
        redirect: "manual"
      });
      if ((upstream.status === 401 || upstream.status === 403) && attempt === 0) {
        session = null;
        continue;
      }
      const outHeaders = new Headers();
      for (const name of [
        "content-type",
        "cache-control",
        "content-disposition",
        "accept-ranges",
        "content-range"
      ]) {
        const value = upstream.headers.get(name);
        if (value !== null) outHeaders.set(name, value);
      }
      const location = upstream.headers.get("location");
      if (location !== null && location.startsWith(active.origin)) {
        outHeaders.set("location", `mochen-ofm://engine${location.slice(active.origin.length)}`);
      }
      if (upstream.status === 204 || upstream.status === 304) {
        return new Response(null, { status: upstream.status, headers: outHeaders });
      }
      return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
    } catch (error) {
      session = null;
      lastError = messageOf(error);
    }
  }
  return new Response(`engine proxy failed: ${lastError}`, {
    status: 502,
    headers: { "content-type": "text/plain; charset=utf-8" }
  });
}

/** 一条通道：问免费模型页的数据与动作（白名单端点由主进程现判）。 */
export function registerFreeModelApiIpc(handle: Handler, host: DshHost | null): void {
  handleTrusted(handle, IPC_CHANNELS.dshFreeModelApi, (_event, raw) => call(host, raw));
}

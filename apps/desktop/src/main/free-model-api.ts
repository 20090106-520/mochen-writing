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

/** 只读端点（GET）。页面打开一次要拉的就是这几张表。 */
const GET_PATHS: ReadonlySet<string> = new Set([
  "/summary",
  "/stats",
  "/combos",
  "/token-saver",
  "/local-optimize",
  "/clients",
  "/chan-gateway",
  "/chan-gateway/key",
  "/providers",
  "/picks",
  "/meta",
  "/update/status",
  "/forward/key",
  "/forward/lan/key",
  "/forward/lan/addresses",
  "/outlet",
  "/announcements",
  "/disclaimer",
  "/eac/status",
  "/extensions"
]);

/** 会改状态或触发动作的端点（POST）。 */
const POST_PATHS: ReadonlySet<string> = new Set([
  "/refresh",
  "/reprobe",
  "/settings",
  "/token-saver",
  "/local-optimize",
  "/combos",
  "/chan-gateway/apply",
  "/chan-gateway/rotate",
  "/forward/rotate",
  "/forward/lan/rotate",
  "/bench",
  "/announcements/refresh",
  "/announcements/ack",
  "/announcement/ack",
  "/update/check"
]);

/** 慢端点单独放宽超时：探测一整轮、测一次真实生成、查更新都不是几秒钟的事。 */
const TIMEOUT_MS: Readonly<Record<string, number>> = {
  "/refresh": 600_000,
  "/reprobe": 600_000,
  "/bench": 330_000,
  "/update/check": 60_000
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
  timeoutMs: number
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
        `${active.origin}/api/our-free-model${path}`,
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

async function call(host: DshHost | null, raw: unknown): Promise<FreeModelApiResult> {
  if (host === null) {
    return failure("DSH 内核没装配起来（原因见日志里 [DSH] 那几行），免费模型页读不到数据。");
  }
  const request = normalize(raw);
  if (request === null) return failure("免费模型页的请求形状不对：要一个带端点路径的对象。");
  const method = request.method ?? "GET";
  const allowed = method === "POST" ? POST_PATHS : GET_PATHS;
  if (!allowed.has(request.path)) {
    return failure(`免费模型页没有这个接口（${method} ${request.path}）。`);
  }
  if (!host.status().running) {
    return failure("免费模型网关还没在跑：把开关关掉再打开一次，等它起来。");
  }
  const timeoutMs = TIMEOUT_MS[request.path] ?? DEFAULT_TIMEOUT_MS;
  return send(host, request.path, method, request.body, timeoutMs);
}

/** 一条通道：问免费模型页的数据与动作（白名单端点由主进程现判）。 */
export function registerFreeModelApiIpc(handle: Handler, host: DshHost | null): void {
  handleTrusted(handle, IPC_CHANNELS.dshFreeModelApi, (_event, raw) => call(host, raw));
}

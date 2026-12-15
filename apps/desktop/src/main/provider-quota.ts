import type { QuotaResult } from "@mochen/contracts";
import type { ProviderSettings } from "./provider-settings.js";
import { authHeadersOf, networkReason, type ListTarget } from "./provider-models.js";

export const QUOTA_TIMEOUT_MS = 8_000;

export interface QuotaFetcher {
  (
    url: string,
    init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal }
  ): Promise<Pick<Response, "ok" | "status"> & { json: () => Promise<unknown> }>;
}

export interface QuotaReader {
  read(connectionId: string): Promise<QuotaResult>;
}

/**
 * 候选额度端点（按这个顺序试，命中第一个能解析的为止）。
 *
 * 【为什么是这张表】额度接口**没有统一标准**，各家自定；实测本仓用户真实配的两条连接：
 * - Agnes AI Hub（`apihub.agnes-ai.com`）：`/v1/dashboard/billing/subscription` 与
 *   `/v1/dashboard/billing/usage` 返回 401（有端点、要密钥），`/v1/credits` 是 404；
 * - teleai（`api-maas.teleai.com.cn`）：八个候选全 404 ⇒ **这家没有额度接口**。
 *
 * 所以这不是「猜一个地址」，而是「把业界真在用的几种形状都试一遍，试不出来就如实说没有」。
 * 顺序按覆盖面排：OpenAI 官方口径最常见，DeepSeek 的余额接口次之，OpenRouter 的 credits 再次。
 *
 * 【为什么不把 401/403 当「有端点」继续试下一条】401 只说明那个地址上**有东西**，
 * 不说明它收这把密钥；同一家对另一个端点可能就放行了，所以要接着试。
 * 全部失败后才归类——`httpReasonOf` 会把「全是 404」判成 unsupported。
 */
const CANDIDATES: readonly { path: string; source: string; shape: QuotaShape }[] = [
  { path: "/dashboard/billing/subscription", source: "billing/subscription", shape: "openai" },
  { path: "/user/balance", source: "user/balance", shape: "deepseek" },
  { path: "/credits", source: "credits", shape: "credits" }
];

type QuotaShape = "openai" | "deepseek" | "credits";

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  // DeepSeek 的余额是**字符串**（`"12.34"`），不认就会一律显示「未知」。
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * 把各家外壳归一成「剩余 / 总额 / 已用」。认不出来一律回 null——
 * **绝不用 0 顶替**：把「读不到」显示成「额度 0」会让人以为钱花光了。
 */
function parseQuota(
  shape: QuotaShape,
  payload: unknown
): {
  remaining: number | null;
  total: number | null;
  used: number | null;
  currency: string;
} | null {
  const root = obj(payload);
  if (root === null) return null;

  if (shape === "openai") {
    // OpenAI 口径：`{ hard_limit_usd, system_hard_limit_usd }`，上限即总额；
    // 已用要另算（usage 那条），这里只认上限，拿不到就整条不认。
    const limit = num(root["hard_limit_usd"]) ?? num(root["system_hard_limit_usd"]);
    if (limit === null) return null;
    return { remaining: limit, total: limit, used: null, currency: "USD" };
  }

  if (shape === "deepseek") {
    // DeepSeek：`{ balance_infos: [{ currency, total_balance, granted_balance, topped_up_balance }] }`
    const infos = Array.isArray(root["balance_infos"]) ? (root["balance_infos"] as unknown[]) : [];
    const first = obj(infos[0]);
    if (first === null) return null;
    const remaining = num(first["total_balance"]);
    if (remaining === null) return null;
    const currency = typeof first["currency"] === "string" ? first["currency"] : "";
    return { remaining, total: null, used: null, currency };
  }

  // OpenRouter：`{ data: { total_credits, total_usage } }`
  const data = obj(root["data"]) ?? root;
  const total = num(data["total_credits"]);
  const used = num(data["total_usage"]);
  if (total === null && used === null) return null;
  return {
    remaining: total !== null && used !== null ? total - used : null,
    total,
    used,
    currency: "USD"
  };
}

/** 全程没有任何一条返回 200 ⇒ 这家没有可读的额度接口。 */
function unsupportedReason(statuses: number[]): string {
  if (statuses.length > 0 && statuses.every((status) => status === 404)) {
    return "这家服务没有提供额度接口（试过的地址都返回 404），额度只能在它的控制台里看。";
  }
  if (statuses.some((status) => status === 401 || status === 403)) {
    return "这个地址上的额度接口没认这把密钥（401/403），或者它不对外开放。";
  }
  return "这个 API 地址没有可读的额度接口，额度只能在服务商控制台里看。";
}

/**
 * 拉一次额度。只读、只出网，**不收渲染层递来的地址或密钥**——只用这条连接自己存的那一对，
 * 与 list-models 同一条铁律（已存密钥只发往它自己那条连接的地址）。
 *
 * 任何失败都收成 `{state, reason}`：这是给浮层摆一行字用的，不该变成渲染层的 unhandled rejection。
 */
export function createQuotaReader(deps: {
  settings: ProviderSettings;
  fetchImpl?: QuotaFetcher;
  timeoutMs?: number;
}): QuotaReader {
  const send: QuotaFetcher = deps.fetchImpl ?? ((url, init) => fetch(url, init));
  const timeoutMs = deps.timeoutMs ?? QUOTA_TIMEOUT_MS;

  return {
    async read(connectionId: string): Promise<QuotaResult> {
      const checkedAt = new Date().toISOString();
      let target: ListTarget;
      try {
        const stored = await deps.settings.connectionTarget(connectionId);
        if (stored === null) {
          return { state: "unreachable", reason: "没有找到这条连接，可能已经被删除。", checkedAt };
        }
        target = { baseURL: stored.baseURL, key: stored.key, authHeader: stored.authHeader };
      } catch (error) {
        // provider-settings 抛的已经是中文单句（配置文件被占用 / 缺字段），原样收成理由。
        return {
          state: "unreachable",
          reason: error instanceof Error ? error.message : networkReason(error),
          checkedAt
        };
      }

      const base = target.baseURL.replace(/\/+$/, "");
      if (base === "") {
        return { state: "unreachable", reason: "这条连接还没有填 API 地址。", checkedAt };
      }

      const statuses: number[] = [];
      let sawNetworkError: string | null = null;
      // baseURL 常带 `/v1`（Agnes 的计费端点就在 `/v1` 下），但 DeepSeek 的 `/user/balance` 在**根**上。
      // 两种都试：先按 baseURL 拼，再按 origin 拼；同一个 path 去重，别把同一发打两遍。
      const urls = new Set<string>();
      for (const candidate of CANDIDATES) {
        urls.add(`${base}${candidate.path}`);
        try {
          const origin = new URL(base).origin;
          urls.add(`${origin}${candidate.path}`);
        } catch {
          // baseURL 不是合法 URL 时 `new URL` 会抛；按 baseURL 拼的那一条已经试过了，不重复。
        }
      }

      for (const url of urls) {
        const candidate = CANDIDATES.find((entry) => url.endsWith(entry.path));
        if (candidate === undefined) continue;
        let response: Awaited<ReturnType<QuotaFetcher>>;
        try {
          response = await send(url, {
            method: "GET",
            headers: authHeadersOf(target),
            signal: AbortSignal.timeout(timeoutMs)
          });
        } catch (error) {
          // 一次网络失败不代表这家没接口：另一条候选可能通。先记着，全部试完再归类。
          sawNetworkError = networkReason(error);
          continue;
        }
        if (!response.ok) {
          statuses.push(response.status);
          continue;
        }
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          statuses.push(response.status);
          continue;
        }
        const parsed = parseQuota(candidate.shape, payload);
        if (parsed === null) {
          statuses.push(response.status);
          continue;
        }
        return { state: "ok", ...parsed, source: candidate.source, checkedAt };
      }

      if (sawNetworkError !== null && statuses.length === 0) {
        return { state: "unreachable", reason: sawNetworkError, checkedAt };
      }
      return { state: "unsupported", reason: unsupportedReason(statuses), checkedAt };
    }
  };
}

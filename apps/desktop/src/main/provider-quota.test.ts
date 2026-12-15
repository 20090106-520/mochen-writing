import { describe, expect, it, vi } from "vitest";
import { createQuotaReader, type QuotaFetcher } from "./provider-quota.js";

const CONNECTION_ID = "c-1";

/** 只认「这条连接自己存的那一对」的设置桩；没这条连接就回 null。 */
function stubSettings(target: { baseURL: string; key: string } | null) {
  return {
    async connectionTarget(id: string) {
      if (target === null || id !== CONNECTION_ID) return null;
      return { ...target, authHeader: "bearer" as const };
    }
  } as unknown as Parameters<typeof createQuotaReader>[0]["settings"];
}

function jsonResponder(routes: Record<string, { status?: number; body?: unknown }>): QuotaFetcher {
  return async (url) => {
    const path = Object.keys(routes).find((key) => url.endsWith(key));
    if (path === undefined) return { ok: false, status: 404, json: async () => ({}) };
    const hit = routes[path]!;
    const status = hit.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (hit.body === undefined) throw new Error("不是 JSON");
        return hit.body;
      }
    };
  };
}

describe("createQuotaReader · 拉模型额度", () => {
  it("连接不存在时如实回 unreachable，不出网", async () => {
    const send = vi.fn();
    const reader = createQuotaReader({
      settings: stubSettings(null),
      fetchImpl: send as unknown as QuotaFetcher
    });
    const result = await reader.read(CONNECTION_ID);
    expect(result.state).toBe("unreachable");
    expect(send).not.toHaveBeenCalled();
  });

  it("地址为空时回 unreachable，不去请求空地址", async () => {
    const send = vi.fn();
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "", key: "k" }),
      fetchImpl: send as unknown as QuotaFetcher
    });
    expect((await reader.read(CONNECTION_ID)).state).toBe("unreachable");
    expect(send).not.toHaveBeenCalled();
  });

  it("OpenAI 口径的 subscription 命中时取上限当剩余", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://hub.example.com/v1", key: "k" }),
      fetchImpl: jsonResponder({
        "/dashboard/billing/subscription": { body: { hard_limit_usd: 20 } }
      })
    });
    const result = await reader.read(CONNECTION_ID);
    expect(result).toMatchObject({ state: "ok", remaining: 20, total: 20, currency: "USD" });
    expect(result.state === "ok" && result.source).toBe("billing/subscription");
  });

  it("DeepSeek 的余额是字符串，照样认得出来（不认就一律显示未知）", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://api.deepseek.com/v1", key: "k" }),
      fetchImpl: jsonResponder({
        "/user/balance": {
          body: { balance_infos: [{ currency: "CNY", total_balance: "12.34" }] }
        }
      })
    });
    const result = await reader.read(CONNECTION_ID);
    expect(result).toMatchObject({ state: "ok", remaining: 12.34, currency: "CNY" });
  });

  it("OpenRouter 的 credits 算剩余 = 总额 − 已用", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://openrouter.ai/api/v1", key: "k" }),
      fetchImpl: jsonResponder({
        "/credits": { body: { data: { total_credits: 10, total_usage: 2.5 } } }
      })
    });
    expect(await reader.read(CONNECTION_ID)).toMatchObject({
      state: "ok",
      remaining: 7.5,
      total: 10,
      used: 2.5
    });
  });

  /** 实测 teleai：八个候选全 404 —— 必须说「没有接口」，不是「额度为 0」。 */
  it("全部候选 404 时回 unsupported，并说清只能在控制台看", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://api-maas.teleai.com.cn/v1", key: "k" }),
      fetchImpl: jsonResponder({})
    });
    const result = await reader.read(CONNECTION_ID);
    expect(result.state).toBe("unsupported");
    expect(result.state === "unsupported" && result.reason).toContain("控制台");
  });

  it("401/403 与 404 混在一起时说的是「没认这把密钥」", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://hub.example.com/v1", key: "k" }),
      fetchImpl: jsonResponder({ "/credits": { status: 401 } })
    });
    const result = await reader.read(CONNECTION_ID);
    expect(result.state).toBe("unsupported");
    expect(result.state === "unsupported" && result.reason).toContain("401");
  });

  it("200 但认不出形状时不当成有额度（不拿 0 顶替）", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://hub.example.com/v1", key: "k" }),
      fetchImpl: jsonResponder({
        "/dashboard/billing/subscription": { body: { 别的字段: 1 } },
        "/user/balance": { body: { balance_infos: [] } },
        "/credits": { body: { data: {} } }
      })
    });
    expect((await reader.read(CONNECTION_ID)).state).toBe("unsupported");
  });

  it("带 /v1 的 baseURL 也会试根路径（DeepSeek 的余额在根上）", async () => {
    const seen: string[] = [];
    const base: QuotaFetcher = async (url) => {
      seen.push(url);
      if (url === "https://api.deepseek.com/user/balance") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ balance_infos: [{ currency: "CNY", total_balance: "3" }] })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://api.deepseek.com/v1", key: "k" }),
      fetchImpl: base
    });
    expect(await reader.read(CONNECTION_ID)).toMatchObject({ state: "ok", remaining: 3 });
    expect(seen).toContain("https://api.deepseek.com/user/balance");
  });

  it("每个候选都出网失败时回 unreachable，并带上主进程那句人话", async () => {
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://hub.example.com/v1", key: "k" }),
      fetchImpl: async () => {
        throw new Error("connect ECONNREFUSED");
      }
    });
    const result = await reader.read(CONNECTION_ID);
    expect(result.state).toBe("unreachable");
    expect(result.state === "unreachable" && result.reason.length).toBeGreaterThan(0);
  });

  it("密钥只往这条连接自己的地址发", async () => {
    const seen: string[] = [];
    const reader = createQuotaReader({
      settings: stubSettings({ baseURL: "https://hub.example.com/v1", key: "sk-secret" }),
      fetchImpl: async (url, init) => {
        seen.push(url);
        expect(JSON.stringify(init.headers)).toContain("sk-secret");
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    await reader.read(CONNECTION_ID);
    expect(seen.length).toBeGreaterThan(0);
    for (const url of seen) expect(url.startsWith("https://hub.example.com")).toBe(true);
  });
});

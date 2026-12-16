import { afterEach, describe, expect, it, vi } from "vitest";
import type { DshHost } from "@mochen/dsh-host";

/**
 * 免费模型页 ↔ 本机插件后端的那座桥（2026-12-16）。
 *
 * 【要钉住的事】渲染层里跑的是插件原版前端（vendor/our-free-model），它只会说
 * 「问 `/api/our-free-model/<端点>`」。主进程这层是唯一能拿到内核地址与会话 cookie 的地方：
 * 白名单之外一个都不许转发、路径里的花样不许拼进上游 URL、渠道包只认 POST `/rpc/channel-pack`
 * 这一条固定通道、模型工作台协议只代理 `/engine/ui` 前缀。图片类响应（扩展封面）要转成
 * base64 回渲染层——CSP 的 `img-src` 不放 http，封面只能以 data URL 落到 `<img>` 上。
 */

const ORIGIN = "http://127.0.0.1:4321";
const WEB_URL = `${ORIGIN}/web?token=secret`;
const COOKIE = "dsh-auth-127.0.0.1=session-1";

interface RecordedCall {
  url: string;
  init: RequestInit;
}

type ApiRoute = (url: string, init: RequestInit) => Response | Promise<Response>;

async function load() {
  vi.resetModules();
  return import("./free-model-api.js");
}

function fakeHost(running = true): DshHost {
  return {
    webUrl: async () => WEB_URL,
    status: () => ({ running })
  } as unknown as DshHost;
}

/** 装一枚假 fetch：带 token 的地址回 303 + set-cookie（和真内核一样），其余交 route。 */
function stubFetch(route: ApiRoute): RecordedCall[] {
  const calls: RecordedCall[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const recorded = init ?? {};
    calls.push({ url, init: recorded });
    if (url === WEB_URL) {
      return new Response("", {
        status: 303,
        headers: { "set-cookie": `${COOKIE}; Path=/; HttpOnly; SameSite=Strict` }
      });
    }
    return route(url, recorded);
  });
  vi.stubGlobal("fetch", mock);
  return calls;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

/** 把 IPC 通道接到一张 Map 上，用夹具造一枚「自己人」的事件来调。 */
async function wire(host: DshHost | null) {
  const { registerFreeModelApiIpc } = await load();
  const { trustedRendererEvent } = await import("./ipc-trust-fixture.js");
  type Handler = (event: unknown, raw: unknown) => Promise<unknown>;
  let handler: Handler | null = null;
  registerFreeModelApiIpc((_channel, fn) => {
    handler = fn as Handler;
  }, host);
  return async (raw: unknown) => {
    if (handler === null) throw new Error("dsh:free-model-api 通道没登记上");
    return (await handler(trustedRendererEvent(), raw)) as {
      ok: boolean;
      status: number;
      data: unknown;
      message: string;
    };
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("免费模型接口代理", () => {
  it("GET 白名单端点：先换 cookie，再带 cookie 问上游，且不许跟随重定向", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true, free: 13 }));
    const invoke = await wire(fakeHost());
    const result = await invoke({ path: "/summary" });
    expect(result).toEqual({ ok: true, status: 200, data: { ok: true, free: 13 }, message: "" });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe(WEB_URL);
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(calls[1]?.url).toBe(`${ORIGIN}/api/our-free-model/summary`);
    expect(calls[1]?.init.method).toBe("GET");
    expect(calls[1]?.init.redirect).toBe("error");
    expect((calls[1]?.init.headers as Record<string, string>).cookie).toBe(COOKIE);
    expect((calls[1]?.init.headers as Record<string, string>)["content-type"]).toBeUndefined();
  });

  it("查询串原样带给上游、白名单按路径本身查：/perf/series?model=… 与 /extensions/cover?id=…", async () => {
    const calls = stubFetch(() => jsonResponse({ series: [] }));
    const invoke = await wire(fakeHost());
    await invoke({ path: "/perf/series?model=claude-sonnet" });
    expect(calls[1]?.url).toBe(`${ORIGIN}/api/our-free-model/perf/series?model=claude-sonnet`);
    await invoke({ path: "/extensions/cover?id=ai-studio" });
    expect(calls[2]?.url).toBe(`${ORIGIN}/api/our-free-model/extensions/cover?id=ai-studio`);
    // 末尾多写斜杠照样认：key 去掉尾斜杠后查表。
    await invoke({ path: "/summary/" });
    expect(calls[3]?.url).toBe(`${ORIGIN}/api/our-free-model/summary`);
  });

  it("白名单之外的方法与端点一律不转发：POST /summary、GET /rpc/channel-pack 都拒", async () => {
    const calls = stubFetch(() => jsonResponse({}));
    const invoke = await wire(fakeHost());
    const wrongMethod = await invoke({ path: "/summary", method: "POST" });
    expect(wrongMethod.ok).toBe(false);
    expect(wrongMethod.message).toContain("POST /summary");
    const rpcGet = await invoke({ path: "/rpc/channel-pack" });
    expect(rpcGet.ok).toBe(false);
    const unknown = await invoke({ path: "/admin/secret" });
    expect(unknown.ok).toBe(false);
    expect(unknown.message).toContain("GET /admin/secret");
    expect(calls).toHaveLength(0);
  });

  it("路径花样不给拼接留缝：协议相对地址、反斜杠、跨域绝对地址、点段回退都退回拒绝", async () => {
    const calls = stubFetch(() => jsonResponse({}));
    const invoke = await wire(fakeHost());
    for (const path of [
      "//evil.example/summary",
      "/\\evil.example/summary",
      "http://evil.example/summary",
      "/api/our-free-model/../../admin",
      "summary"
    ]) {
      const result = await invoke({ path });
      expect(result.ok, path).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });

  it("渠道包 RPC：只认 POST /rpc/channel-pack，转发到内核的 /api/channel-pack，信封原样往返", async () => {
    const envelope = {
      type: "client-request",
      rpcId: "rpc-1",
      method: "channel-pack",
      payload: { method: "account.list", payload: {} }
    };
    const reply = { type: "server-response", rpcId: "rpc-1", result: { ok: true, value: [] } };
    const calls = stubFetch(() => jsonResponse(reply));
    const invoke = await wire(fakeHost());
    const result = await invoke({ path: "/rpc/channel-pack", method: "POST", body: envelope });
    expect(result).toEqual({ ok: true, status: 200, data: reply, message: "" });
    expect(calls[1]?.url).toBe(`${ORIGIN}/api/channel-pack`);
    expect(calls[1]?.init.method).toBe("POST");
    expect(calls[1]?.init.body).toBe(JSON.stringify(envelope));
    expect((calls[1]?.init.headers as Record<string, string>)["content-type"]).toBe(
      "application/json"
    );
  });

  it("POST 常规端点带 JSON 载荷；响应非 2xx 时把插件的 error 那句话递回来", async () => {
    const calls = stubFetch((url) => {
      if (url.endsWith("/settings")) return jsonResponse({ saved: true });
      return jsonResponse({ error: "no cover for this extension" }, 404);
    });
    const invoke = await wire(fakeHost());
    const saved = await invoke({ path: "/settings", method: "POST", body: { theme: "dark" } });
    expect(saved).toEqual({ ok: true, status: 200, data: { saved: true }, message: "" });
    expect(calls[1]?.url).toBe(`${ORIGIN}/api/our-free-model/settings`);
    expect(calls[1]?.init.body).toBe(JSON.stringify({ theme: "dark" }));
    const missing = await invoke({ path: "/extensions/cover?id=nope" });
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe(404);
    expect(missing.message).toBe("no cover for this extension");
  });

  it("图片响应转 base64（扩展封面经 data URL 进 <img>，不依赖 http 图片来源）", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    stubFetch(
      () =>
        new Response(bytes, {
          status: 200,
          headers: { "content-type": "image/png; charset=binary" }
        })
    );
    const invoke = await wire(fakeHost());
    const result = await invoke({ path: "/extensions/cover?id=ai-studio" });
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({
      binary: true,
      mime: "image/png",
      base64: Buffer.from(bytes).toString("base64")
    });
  });

  it("401/403 换一次 cookie 重试，重试成功就交回数据", async () => {
    let apiCalls = 0;
    const calls = stubFetch(() => {
      apiCalls += 1;
      if (apiCalls === 1) return jsonResponse({ error: "unauthorized" }, 401);
      return jsonResponse({ ok: true });
    });
    const invoke = await wire(fakeHost());
    const result = await invoke({ path: "/summary" });
    expect(result.ok).toBe(true);
    expect(calls.map((one) => one.url)).toEqual([
      WEB_URL,
      `${ORIGIN}/api/our-free-model/summary`,
      WEB_URL,
      `${ORIGIN}/api/our-free-model/summary`
    ]);
  });

  it("没装配宿主机、网关没在跑、请求形状不对：各自有一句人话，不往上游发任何请求", async () => {
    const calls = stubFetch(() => jsonResponse({}));
    const noHost = await (await wire(null))({ path: "/summary" });
    expect(noHost.ok).toBe(false);
    expect(noHost.message).toContain("DSH 内核没装配起来");
    const stopped = await (await wire(fakeHost(false)))({ path: "/summary" });
    expect(stopped.ok).toBe(false);
    expect(stopped.message).toContain("免费模型网关还没在跑");
    const badShape = await (await wire(fakeHost()))({ path: 42 });
    expect(badShape.ok).toBe(false);
    expect(badShape.message).toContain("请求形状不对");
    expect(calls).toHaveLength(0);
  });
});

describe("模型工作台引擎界面协议代理（mochen-ofm://engine）", () => {
  it("只放行 /api/our-free-model/engine/ui 前缀，方法只认 GET/POST/HEAD", async () => {
    const calls = stubFetch(
      () => new Response("<html></html>", { headers: { "content-type": "text/html" } })
    );
    const { fetchOfmEngine } = await load();
    const host = fakeHost();
    const outside = await fetchOfmEngine(
      host,
      new Request("mochen-ofm://engine/api/our-free-model/summary")
    );
    expect(outside.status).toBe(404);
    const lookalike = await fetchOfmEngine(
      host,
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui-evil/x")
    );
    expect(lookalike.status).toBe(404);
    const put = await fetchOfmEngine(
      host,
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/x", { method: "PUT" })
    );
    expect(put.status).toBe(405);
    expect(calls).toHaveLength(0);
    const noHost = await fetchOfmEngine(
      null,
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/x")
    );
    expect(noHost.status).toBe(503);
    const stopped = await fetchOfmEngine(
      fakeHost(false),
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/x")
    );
    expect(stopped.status).toBe(503);
  });

  it("GET 透传引擎页面：带 cookie、保留查询串、只回传白名单响应头并改写同源 Location", async () => {
    const calls = stubFetch((url) => {
      if (url.endsWith("/redirect")) {
        return new Response(null, {
          status: 302,
          headers: { location: `${ORIGIN}/api/our-free-model/engine/ui/next?view=providers` }
        });
      }
      return new Response("<!doctype html><title>magpie</title>", {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "set-cookie": "leak=1",
          "x-frame-options": "DENY"
        }
      });
    });
    const { fetchOfmEngine } = await load();
    const host = fakeHost();
    const page = await fetchOfmEngine(
      host,
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/?mode=window&view=providers", {
        headers: { accept: "text/html" }
      })
    );
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("set-cookie")).toBeNull();
    expect(page.headers.get("x-frame-options")).toBeNull();
    expect(await page.text()).toContain("magpie");
    expect(calls[0]?.url).toBe(WEB_URL);
    expect(calls[1]?.url).toBe(
      `${ORIGIN}/api/our-free-model/engine/ui/?mode=window&view=providers`
    );
    expect(calls[1]?.init.method).toBe("GET");
    expect(calls[1]?.init.redirect).toBe("manual");
    expect((calls[1]?.init.headers as Record<string, string>).cookie).toBe(COOKIE);

    const redirected = await fetchOfmEngine(
      host,
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/redirect")
    );
    expect(redirected.status).toBe(302);
    expect(redirected.headers.get("location")).toBe(
      "mochen-ofm://engine/api/our-free-model/engine/ui/next?view=providers"
    );
  });

  it("POST 透传请求体与 content-type，供工作台刷新/切换供应商", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true }));
    const { fetchOfmEngine } = await load();
    const host = fakeHost();
    const response = await fetchOfmEngine(
      host,
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/api/refresh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"agent":"magpie"}'
      })
    );
    expect(response.status).toBe(200);
    expect(calls[1]?.init.method).toBe("POST");
    expect(calls[1]?.url).toBe(`${ORIGIN}/api/our-free-model/engine/ui/api/refresh`);
    const forwarded = calls[1]?.init.headers as Record<string, string>;
    expect(forwarded.cookie).toBe(COOKIE);
    expect(forwarded["content-type"]).toBe("application/json");
    expect(new TextDecoder().decode(calls[1]?.init.body as Uint8Array)).toBe('{"agent":"magpie"}');
  });

  it("上游连不上时回 502 文本，不把异常抛给协议层", async () => {
    stubFetch(() => {
      throw new Error("connect ECONNREFUSED");
    });
    const { fetchOfmEngine } = await load();
    const response = await fetchOfmEngine(
      fakeHost(),
      new Request("mochen-ofm://engine/api/our-free-model/engine/ui/x")
    );
    expect(response.status).toBe(502);
    expect(await response.text()).toContain("connect ECONNREFUSED");
  });
});

/**
 * 免费模型页的宿主桥（2026-12-16）：把插件原版前端挂到墨宸面板里。
 *
 * 【为什么直接跑插件自己的前端】用户要的是「和原来的功能、图片、所有东西都一样」。
 * `dsh-our-free-model@2.8.5` 的 `client.js` 是一份 React ModuleLoader 包，原样收在
 * `vendor/our-free-model/`，构建期由 `electron.vite.config.ts` 包成虚拟模块 `virtual:ofm-client`；
 * 这里只做四件事：
 *   ① 提供最小宿主环境 `ctx`（locale / effect / slots），拿到它注册的 settings.section 组件；
 *   ② 用 React 18 把它挂进面板容器；
 *   ③ 把它的 `/api/our-free-model/*` 请求改道主进程白名单代理（`window.mochen.freeModelApi`）——
 *      地址、cookie 与超时仍全在主进程；
 *   ④ 把扩展封面的图片地址换成主进程带回的 data URL（CSP 只放行 data:/blob:）。
 *
 * 原版脚本里的 SSE、外部打开、剪贴板都保持原样：SSE 在桌面壳里没有同源 cookie，用一个
 * 安静的 EventSource 占位（页面自身仍会调 /announcements 与 /meta 拿状态）；外链由窗口守卫
 * 交给系统浏览器；剪贴板走 Electron 渲染层的 navigator.clipboard。
 */
import React from "react";
import ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import { installOurFreeModel } from "virtual:ofm-client";

const NS = "settings.ourFreeModel";
const API_MARKER = "/api/our-free-model";
const COVER_PREFIX = `${API_MARKER}/`;

type Translate = (key: string) => string;
type SectionRender = (props: Record<string, unknown>) => unknown;
type Cleanup = () => void;

interface PluginExports {
  apply(ctx: unknown): void;
}

interface DictionaryTable {
  zh?: Record<string, string>;
  en?: Record<string, string>;
}

const dictionaries = new Map<string, DictionaryTable>();
let sectionRender: SectionRender | null = null;
let pluginInstalled = false;
let pluginError = "";
let bridgeInstalled = false;

function lookup(ns: string, key: string): string {
  const table = dictionaries.get(ns);
  const zh = table?.zh;
  if (zh !== undefined && Object.prototype.hasOwnProperty.call(zh, key)) return zh[key] ?? key;
  const en = table?.en;
  if (en !== undefined && Object.prototype.hasOwnProperty.call(en, key)) return en[key] ?? key;
  return key;
}

function makeTranslator(ns: string): Translate {
  const translate: Translate = (key) => lookup(ns, key);
  (translate as unknown as { locale: string }).locale = "zh";
  return translate;
}

function newRpcId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  }
}

/**
 * 原版页里的「渠道包」数据（EAC router 账号池、数据看板账本、运行日志、渠道网关）
 * 不走 `/api/our-free-model/*`，而是走 DSH 的连接 RPC 通道：`POST /api/channel-pack`，
 * 信封 `{type:'client-request', rpcId, method:'channel-pack', payload:{method, payload}}`，
 * 响应 `{type:'server-response', rpcId, result:{ok,value|error}}`。
 * 这里按同一协议经主进程白名单代理往返，`ctx.connection.rpc.call` 的契约与宿主一致。
 */
function createConnectionBridge(): Record<string, unknown> {
  const call = async (
    channel: string,
    endpoint: string,
    payload: unknown,
    signal?: AbortSignal
  ): Promise<unknown> => {
    if (channel !== "/api" || endpoint !== "channel-pack") {
      return {
        ok: false,
        error: {
          code: "unsupported",
          message: `不支持的连接通道：${channel}/${endpoint}`,
          details: {}
        }
      };
    }
    const callPayload = payload as { method?: unknown; payload?: unknown } | null;
    const method = typeof callPayload?.method === "string" ? callPayload.method : "";
    const rpcId = newRpcId();
    const result = await window.mochen.freeModelApi({
      path: "/rpc/channel-pack",
      method: "POST",
      body: {
        type: "client-request",
        rpcId,
        method: "channel-pack",
        payload: { method, payload: callPayload?.payload }
      }
    });
    if (signal?.aborted === true) throw abortError();
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: "transport",
          message: result.message || `HTTP ${result.status}`,
          details: {}
        }
      };
    }
    const envelope = result.data as { rpcId?: unknown; result?: unknown } | null;
    if (envelope === null || typeof envelope !== "object" || envelope.rpcId !== rpcId) {
      return {
        ok: false,
        error: { code: "transport", message: "rpcId mismatch", details: {} }
      };
    }
    return envelope.result;
  };
  return { rpc: { call } };
}

function makeContext(): Record<string, unknown> {
  const cleanups: Cleanup[] = [];
  const slots = {
    inject(name: string, factory: () => unknown): Cleanup {
      if (name === "settings.section" || name === "settings.onboarding") {
        try {
          factory();
        } catch (error) {
          console.warn("[免费模型页] 注册插槽失败：", error);
        }
      }
      return () => {};
    },
    register(definition: { name?: string }, render: SectionRender): Cleanup {
      if (definition?.name === "settings.section") sectionRender = render;
      return () => {};
    }
  };
  const locale = {
    register(ns: string, table: DictionaryTable): Cleanup {
      dictionaries.set(ns, table);
      return () => {};
    },
    bind(ns: string): Translate {
      return makeTranslator(ns);
    },
    getLocale(): { active: string } {
      return { active: "zh" };
    },
    getSnapshot(): { active: string } {
      return { active: "zh" };
    },
    locale: "zh"
  };
  return {
    locale,
    slots,
    connection: createConnectionBridge(),
    effect(run: () => unknown): unknown {
      const cleanup = run();
      if (typeof cleanup === "function") cleanups.push(cleanup as Cleanup);
      return cleanup;
    },
    get(): undefined {
      return undefined;
    }
  };
}

/** 安静的 EventSource：桌面壳里没有 DSH 同源会话，推送订阅不连网。 */
class QuietEventSource {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  readyState = 0;
  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void {}
}

function ensurePlugin(): void {
  if (pluginInstalled) return;
  pluginInstalled = true;
  const nativeEventSource = window.EventSource;
  const ctx = makeContext();
  let exportsObject: PluginExports | null = null;
  installOurFreeModel(
    (definition: { factory?: (require: (name: string) => unknown) => unknown }) => {
      if (typeof definition?.factory !== "function") return;
      const loaded = definition.factory((name: string) => {
        if (name === "react") return React;
        if (name === "react-dom") return ReactDOM;
        throw new Error(`免费模型页要了一个没提供的模块：${name}`);
      });
      exportsObject = loaded as PluginExports;
    }
  );
  if (
    exportsObject === null ||
    typeof (exportsObject as PluginExports | null)?.apply !== "function"
  ) {
    pluginError = "插件前端脚本没有导出 apply：vendor/our-free-model 可能被换成了不兼容的版本。";
    return;
  }
  try {
    // apply 里装着推送订阅；占位掉 EventSource，退出前恢复全局。
    Object.defineProperty(window, "EventSource", {
      configurable: true,
      writable: true,
      value: QuietEventSource
    });
    (exportsObject as PluginExports).apply(ctx);
    // 插件把 toast 与弹窗浮层（.ofm_scrim：使用须知、公告、扩展详情）都 portal 到 body，
    // 自带 z-index 1200 / 1000，都低于墨宸的抽屉层级 --z-drawer(1500)：不抬一下就会落在面板底下。
    // 两者都抬到 --z-toast(9999)——高于面板又不越过开机启动层；面板自己的弹窗（scrim 在 host 内）不受影响。
    const layerZ = document.createElement("style");
    layerZ.setAttribute("data-plugin", "mochen-ofm-bridge");
    layerZ.textContent =
      ".ofm_toasts{z-index:var(--z-toast)!important}.ofm_scrim{z-index:var(--z-toast)!important}";
    document.head.appendChild(layerZ);
  } catch (error) {
    pluginError = `插件页面初始化失败：${error instanceof Error ? error.message : String(error)}`;
    console.error("[免费模型页] 初始化失败：", error);
  } finally {
    Object.defineProperty(window, "EventSource", {
      configurable: true,
      writable: true,
      value: nativeEventSource
    });
  }
}

/** 把插件后端回的 JSON（或图片信封）伪装成标准 Response。 */
function toResponse(result: {
  ok: boolean;
  status: number;
  data: unknown;
  message: string;
}): Response {
  const status =
    Number.isInteger(result.status) && result.status >= 200 && result.status <= 599
      ? result.status
      : result.ok
        ? 200
        : 502;
  const payload = result.ok ? (result.data ?? {}) : { error: result.message || `HTTP ${status}` };
  let text: string;
  try {
    text = JSON.stringify(payload) ?? "{}";
  } catch {
    text = "{}";
  }
  if (status === 204 || status === 205) {
    return new Response(null, { status });
  }
  return new Response(text, {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

/**
 * 改道全局 fetch：只拦路径里带 `/api/our-free-model` 的请求，其它请求原样交给原生 fetch。
 * 用 indexOf 而不是 startsWith：打包态页面是 file://，插件按 baseURI 算出的前缀会带盘符。
 */
function installFetchBridge(): void {
  if (bridgeInstalled) return;
  bridgeInstalled = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let url: URL;
    try {
      url = new URL(rawUrl, window.location.href);
    } catch {
      return nativeFetch(input, init);
    }
    const at = url.pathname.indexOf(API_MARKER);
    if (at < 0) return nativeFetch(input, init);
    const method = (
      init?.method ??
      (typeof input === "object" && input !== null && "method" in input ? input.method : "GET")
    ).toUpperCase();
    if (method !== "GET" && method !== "POST") return nativeFetch(input, init);
    const path = `${url.pathname.slice(at + API_MARKER.length) || "/"}${url.search}`;
    let body: unknown;
    if (method === "POST" && typeof init?.body === "string" && init.body !== "") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const signal = init?.signal ?? undefined;
    if (signal?.aborted === true) return Promise.reject(abortError());
    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      const finish = (result: {
        ok: boolean;
        status: number;
        data: unknown;
        message: string;
      }): void => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        resolve(toResponse(result));
      };
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        reject(abortError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      window.mochen
        .freeModelApi({ path, method: method as "GET" | "POST", body })
        .then(finish)
        .catch((error: unknown) => {
          finish({
            ok: false,
            status: 0,
            data: null,
            message: error instanceof Error ? error.message : String(error)
          });
        });
    });
  }) as typeof window.fetch;
}

const ENGINE_SCHEME_ORIGIN = "mochen-ofm://engine";

/**
 * 把插件页面里的本机资源地址改道：扩展封面图换 data URL，工作台 iframe 换本地协议。
 *
 * 观察的是整张 `document.body` 而不是宿主容器：插件的扩展详情、使用须知/公告与「展开工作台」
 * 浮层都 portal 到 body 上（`.ofm_scrim` / `.ofm_engineoverlay`），它们里面的封面图与工作台
 * iframe 同样要走这两条改道，否则展开后的 iframe 仍指向 `/api/our-free-model/engine/ui` 而落空。
 * 只处理地址里带上面两个前缀的节点，别处的 DOM 变动与它无关。
 */
function watchPluginResources(): Cleanup {
  const seen = new Set<string>();
  const upgradeIframe = (frame: HTMLIFrameElement): void => {
    const raw = frame.getAttribute("src") ?? "";
    if (raw.startsWith(ENGINE_SCHEME_ORIGIN)) return;
    const at = raw.indexOf(`${API_MARKER}/engine/ui`);
    if (at < 0) return;
    frame.dataset.ofmEngine = "done";
    frame.src = `${ENGINE_SCHEME_ORIGIN}${raw.slice(at)}`;
  };
  const upgrade = (img: HTMLImageElement): void => {
    const raw = img.getAttribute("src") ?? "";
    const at = raw.indexOf(COVER_PREFIX);
    if (at < 0) return;
    if (img.dataset.ofmCover === "done" || img.dataset.ofmCover === "failed") return;
    if (seen.has(raw)) return;
    seen.add(raw);
    const path = raw.slice(at + API_MARKER.length);
    window.mochen
      .freeModelApi({ path })
      .then((result) => {
        const data = result.data as { binary?: unknown; mime?: unknown; base64?: unknown } | null;
        if (
          result.ok &&
          data !== null &&
          typeof data === "object" &&
          data.binary === true &&
          typeof data.base64 === "string"
        ) {
          const mime = typeof data.mime === "string" && data.mime !== "" ? data.mime : "image/png";
          img.dataset.ofmCover = "done";
          img.src = `data:${mime};base64,${data.base64}`;
        } else {
          img.dataset.ofmCover = "failed";
        }
      })
      .catch(() => {
        img.dataset.ofmCover = "failed";
      });
  };
  const scan = (): void => {
    for (const img of Array.from(document.querySelectorAll<HTMLImageElement>("img"))) upgrade(img);
    for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe"))) {
      upgradeIframe(frame);
    }
  };
  const upgradeTree = (node: Node): void => {
    if (node instanceof HTMLImageElement) {
      upgrade(node);
      return;
    }
    if (node instanceof HTMLIFrameElement) {
      upgradeIframe(node);
      return;
    }
    if (!(node instanceof Element)) return;
    for (const img of Array.from(node.querySelectorAll<HTMLImageElement>("img"))) upgrade(img);
    for (const frame of Array.from(node.querySelectorAll<HTMLIFrameElement>("iframe"))) {
      upgradeIframe(frame);
    }
  };
  scan();
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes") {
        if (mutation.target instanceof HTMLImageElement) upgrade(mutation.target);
        else if (mutation.target instanceof HTMLIFrameElement) upgradeIframe(mutation.target);
        continue;
      }
      for (const added of Array.from(mutation.addedNodes)) upgradeTree(added);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src"]
  });
  return () => observer.disconnect();
}

export interface FreeModelMount {
  unmount(): void;
}

/** 把原版 Our Free Model 页面挂进容器；失败时抛一句中文原因给面板展示。 */
export function mountFreeModelSection(container: HTMLElement): FreeModelMount {
  installFetchBridge();
  ensurePlugin();
  if (pluginError !== "") throw new Error(pluginError);
  if (sectionRender === null) {
    throw new Error("插件页面没有注册 settings.section：原版前端可能不完整。");
  }
  const props = { t: makeTranslator(NS), locale: "zh" };
  const element = (sectionRender as SectionRender)(props) as React.ReactNode;
  const root = createRoot(container);
  root.render(element);
  const stopResources = watchPluginResources();
  return {
    unmount(): void {
      stopResources();
      root.unmount();
    }
  };
}

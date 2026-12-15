import type { AuthHeader, ModelListQuery, ModelListResult } from "@mochen/contracts";
import { networkReason } from "@mochen/contracts";
import type { ProviderSettings } from "./provider-settings.js";

export const MODEL_LIST_TIMEOUT_MS = 10_000;

/** 出网那一发用到的字段：测试处传自记调用的假函数，生产处默认全局 fetch。 */
export interface ModelListFetcher {
  (
    url: string,
    init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal }
  ): Promise<Pick<Response, "ok" | "status"> & { json: () => Promise<unknown> }>;
}

export interface ModelLister {
  list(query?: ModelListQuery): Promise<ModelListResult>;
}

/** 一次出网要的三样：地址、密钥、**密钥放在哪个头里**。 */
export interface ListTarget {
  baseURL: string;
  key: string | null;
  authHeader: AuthHeader;
}

/**
 * 拉名单用哪个地址、带不带密钥（纯函数，单测钉守卫）：
 * ② 草稿地址 ⇒ 跟草稿配对（用户在对话框里现填的那一对）；
 * ③ 都没给 ⇒ 沿用传入的那份已存取数。
 *
 * **按连接取数（`connectionId`）不在这条线上**：那要 async 去读那条连接自己的密钥，
 * 由 `createModelLister` 在进门时就查好传进来。混进这个纯函数只会逼出一堆 `as never`。
 *
 * 铁律是「**已存密钥只发往它自己那条连接的地址**」：渲染层递进来的任意 URL 绝不能带上用户存好的密钥。
 * ② 里草稿带了密钥就用草稿的；草稿只改地址没带密钥时**裸连**，不拿已存密钥去配一个新地址。
 */
export function resolveModelListTarget(
  stored: ListTarget | null,
  query?: ModelListQuery
): ListTarget {
  const draftURL = query?.baseURL?.trim() ?? "";
  const draftKey = query?.apiKey?.trim() ?? "";
  const draftHeader = query?.authHeader ?? "bearer";
  if (draftURL === "") {
    // **只换了密钥、没改地址** ⇒ 拿新密钥去验已存地址。
    // 漏掉这一支的后果很具体：用户在对话框里换了一把密钥，点保存看到「已保存」，
    // 可实际验的还是旧那把——密钥填错也发现不了（2026-10-06 单测当场抓住的重写回退）。
    if (draftKey !== "" && stored !== null) {
      return { baseURL: stored.baseURL, key: draftKey, authHeader: stored.authHeader };
    }
    return stored ?? { baseURL: "", key: null, authHeader: "bearer" };
  }
  if (draftKey !== "") return { baseURL: draftURL, key: draftKey, authHeader: draftHeader };
  // 草稿改了地址却没给密钥 ⇒ 裸连，绝不把已存密钥发到新地址上。
  if (stored === null || draftURL !== stored.baseURL) {
    return { baseURL: draftURL, key: null, authHeader: draftHeader };
  }
  return { baseURL: draftURL, key: stored.key, authHeader: stored.authHeader };
}

/**
 * 密钥进哪个头。
 *
 * **不是所有 OpenAI 兼容端点都收 `Authorization: Bearer`**：小米 MiMo 官方文档的 curl 写的是
 * `--header "api-key: $MIMO_API_KEY"`。这条只有一个实现（provider-client 那边也照此），
 * 否则「选了 MiMo 永远 401」而代码里找不出原因。
 * 没有密钥时**连头都不发**（本机端点常常不需要它），而不是发一个 `Bearer undefined`。
 */
export function authHeadersOf(target: ListTarget): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = target.key?.trim() ?? "";
  if (key === "") return headers;
  if (target.authHeader === "api-key") headers["api-key"] = key;
  else headers["Authorization"] = `Bearer ${key}`;
  return headers;
}

/**
 * 与 agent-runtime 的 `chat/completions` 同一个拼接口径：吃掉 baseURL 尾部斜杠再接端点名。
 * 两处各写一次 `replace(/\/+$/,"")` 不是第二份决策表——真正的规则是「baseURL 以 /v1 结尾、
 * 端点名往后接」，这一条在本文件与 provider-client 里各自只出现一处。
 */
export function modelsUrlOf(baseURL: string): string {
  return `${baseURL.replace(/\/+$/, "")}/models`;
}

/**
 * 宽容解析：OpenAI 兼容端点的三种常见外壳都认（`{data:[{id}]}`、`{models:[…]}`、裸数组），
 * 项可以是 `{id}` 也可以是裸字符串。空白项与非字符串 id 直接丢，去重后按码元排序——
 * 与工具清单同一个排序口径，不引入 locale 比较（同一份输入在两台机器上必须给同一个列表）。
 */
export function modelIdsOf(payload: unknown): string[] {
  const root = payload as Record<string, unknown> | undefined;
  const raw = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.["data"])
      ? (root?.["data"] as unknown[])
      : Array.isArray(root?.["models"])
        ? (root?.["models"] as unknown[])
        : [];
  const ids = new Set<string>();
  for (const item of raw) {
    const candidate =
      typeof item === "string"
        ? item
        : typeof (item as { id?: unknown })?.id === "string"
          ? ((item as { id: string }).id as string)
          : "";
    const id = candidate.trim();
    if (id !== "") ids.add(id);
  }
  return [...ids].sort();
}

function httpReason(status: number): string {
  if (status === 401 || status === 403)
    return "密钥无效或没被授权拉取模型列表，在模型设置里核对这把密钥。";
  if (status === 404) return "这个 API 地址没有提供模型列表接口，可以在 Model ID 格里手填模型名。";
  return `拉取模型列表失败（HTTP ${status}）。`;
}

/**
 * 出网失败归类与那句人话的**真身住在 contracts**（`network-failure.ts`）。
 *
 * 搬走的理由只有一条：同一份判据的第二个消费者是**对话轮**
 * （`packages/agent-runtime/src/provider-client.ts`），而 agent-runtime 看不见 apps/desktop。
 * 留在这里就会长出第二份实现（铁律 6），两处对同一个 `cause.code` 说两种话。
 * 本文件只做转出：`provider-quota.ts` 与既有用例仍从这里取，取到的还是同一份。
 */
export { networkFailureOf, networkReason } from "@mochen/contracts";
export type { NetworkFailure } from "@mochen/contracts";

/**
 * 拉一次 `{baseURL}/models`。密钥只进请求头，绝不进 URL；没有密钥时连头都不发。
 * 任何失败都收成 `{ok:false, reason}`：这条通道是给弹层摆列表用的，不该变成渲染层的 unhandled rejection。
 */
export function createModelLister(deps: {
  settings: ProviderSettings;
  fetchImpl?: ModelListFetcher;
  timeoutMs?: number;
}): ModelLister {
  const send: ModelListFetcher = deps.fetchImpl ?? ((url, init) => fetch(url, init));
  const timeoutMs = deps.timeoutMs ?? MODEL_LIST_TIMEOUT_MS;

  return {
    async list(query?: ModelListQuery) {
      const draftURL = query?.baseURL?.trim() ?? "";
      // 进门先分清「按草稿试」与「按已存取」：
      // **添加模型时用户还没存过任何连接**，store 里必然一条连接都没有。
      // 那时若先查「有没有启用中的模型」就直接拒了，草稿拉名单根本没机会走到
      // （2026-10-06 单测当场抓住的回归：对话框首配流程直接失效）。
      const useDraft = query?.connectionId === undefined && draftURL !== "";
      let stored: ListTarget | null = null;
      try {
        // ① 指定了连接 ⇒ 就用那一条（体检与「按连接拉名单」都走这条）。
        if (query?.connectionId !== undefined) {
          const target = await deps.settings.connectionTarget(query.connectionId);
          if (target === null) return { ok: false, reason: "没有找到这条连接，可能已经被删除。" };
          stored = { baseURL: target.baseURL, key: target.key, authHeader: target.authHeader };
        } else if (!useDraft) {
          // ③ 什么都没给 ⇒ 走启用中那条（输入卡的「模型 ▾」浮层维持原判定）。
          const view = await deps.settings.view();
          const enabled = view.profiles.find((profile) => profile.enabled);
          const connectionId = enabled?.connectionId;
          if (connectionId === undefined) {
            return {
              ok: false,
              reason:
                view.profiles.length === 0
                  ? "还没有添加模型。先在模型设置里选一家供应商，填上地址与密钥。"
                  : "当前没有启用中的模型，先在模型设置里启用一个。"
            };
          }
          const target = await deps.settings.connectionTarget(connectionId);
          if (target === null)
            return { ok: false, reason: "启用中的模型找不到它那条连接，请重新添加一次。" };
          stored = { baseURL: target.baseURL, key: target.key, authHeader: target.authHeader };
        }
      } catch (error) {
        // provider-settings 抛的已经是中文单句（配置文件被占用 / 缺字段），原样收成理由。
        return { ok: false, reason: error instanceof Error ? error.message : networkReason(error) };
      }

      const target = resolveModelListTarget(stored, query);
      if (target.baseURL.trim() === "")
        return { ok: false, reason: "还没有配置 API 地址，先在模型设置里填好 baseURL。" };

      let response: Awaited<ReturnType<ModelListFetcher>>;
      try {
        response = await send(modelsUrlOf(target.baseURL), {
          method: "GET",
          headers: authHeadersOf(target),
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (error) {
        return { ok: false, reason: networkReason(error) };
      }
      if (!response.ok) return { ok: false, reason: httpReason(response.status) };

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        return {
          ok: false,
          reason: "这个地址回来的不是 JSON，多半不是 OpenAI 兼容接口。"
        };
      }
      const models = modelIdsOf(payload);
      if (models.length === 0) return { ok: false, reason: "这个 API 地址没有返回任何模型。" };
      return { ok: true, models };
    }
  };
}

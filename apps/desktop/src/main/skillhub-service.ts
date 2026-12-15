/**
 * SkillHub 原生插件广场的主进程真身（2026-12-14）。
 *
 * 【它是什么】只读地转接 SkillHub 的公开目录接口：分类 / 插件清单 / 安装计划。
 * 真正的装卸仍走 `dsh-plugin-ipc.ts` 那两条——把计划里的 `source` 原样交给 DSH 的
 * pluginManager，应用不自己拼仓库地址、不猜 commit。
 *
 * 【为什么不在渲染层 fetch】渲染层没有外网出口（CSP 只放行自身与模型端点），
 * 而且 `owner/name` 一旦能拼进任意 URL，目录接口就成了探测内网的旁路。
 * 这里把 API 地址写死、把名字过白名单、把超时与体积闸都收在一处。
 *
 * 【为什么只搬界面用得到的字段】上游一条记录有二十来格（头像、fork、话题……），
 * 全搬进契约等于替上游维护它的 JSON。界面只认名字、简介、星数、分类、许可与安装状态。
 */
import {
  IPC_CHANNELS,
  type SkillHubCategoryList,
  type SkillHubInstallPlan,
  type SkillHubPluginList,
  type SkillHubPluginQuery
} from "@mochen/contracts";
import { handleTrusted } from "./ipc-guard.js";

/** electron 的 ipcMain.handle 的窄形状（与本目录其它服务同款）。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}
export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal }
) => Promise<FetchResponseLike>;

const API_ROOT = "https://api.skillhub.cn";
const TIMEOUT_MS = 12000;
const MAX_BYTES = 512 * 1024;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export interface SkillHubService {
  categories(): Promise<SkillHubCategoryList>;
  plugins(query: SkillHubPluginQuery): Promise<SkillHubPluginList>;
  installPlan(owner: string, name: string): Promise<SkillHubInstallPlan>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}
function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function numberOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

export function createSkillHubService(deps: { fetchImpl?: FetchLike } = {}): SkillHubService {
  const doFetch: FetchLike =
    deps.fetchImpl ?? ((url, init) => fetch(url, init) as unknown as Promise<FetchResponseLike>);

  async function getJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await doFetch(url, {
        headers: { accept: "application/json", "user-agent": "mochen" },
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw = await response.text();
      if (Buffer.byteLength(raw, "utf8") > MAX_BYTES) throw new Error("目录回包太大，不读了");
      return JSON.parse(raw) as unknown;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`请求超时（${TIMEOUT_MS / 1000} 秒）`, { cause: error });
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async categories() {
      try {
        const json = asRecord(await getJson(`${API_ROOT}/api/v1/plugins/categories`));
        const raw = json !== null && Array.isArray(json.items) ? json.items : [];
        const items = raw
          .map((one) => {
            const row = asRecord(one);
            return {
              key: textOf(row?.key),
              displayName: textOf(row?.displayName)
            };
          })
          .filter((one) => one.key !== "" && one.displayName !== "");
        return { ok: true, items, message: "" };
      } catch (error) {
        return { ok: false, items: [], message: `SkillHub 分类没有列出来：${reasonOf(error)}` };
      }
    },

    async plugins(query) {
      const page = clampInt(query.page, 1, 10000, 1);
      const pageSize = clampInt(query.pageSize, 1, 50, 20);
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      const category = textOf(query.category);
      const keyword = textOf(query.query);
      if (category !== "") params.set("category", category);
      if (keyword !== "") params.set("q", keyword);
      try {
        const json = asRecord(await getJson(`${API_ROOT}/api/v1/plugins?${params.toString()}`));
        const raw = json !== null && Array.isArray(json.items) ? json.items : [];
        const items = raw
          .map((one) => {
            const row = asRecord(one);
            if (row === null || row.banned === true) return null;
            const owner = textOf(row.owner);
            const name = textOf(row.name);
            if (owner === "" || name === "") return null;
            return {
              owner,
              name,
              fullName: textOf(row.fullName) || `${owner}/${name}`,
              description: textOf(row.description),
              stars: numberOf(row.stars),
              categoryKey: textOf(row.categoryKey),
              license: textOf(row.license),
              installability: textOf(row.installability)
            };
          })
          .filter((one): one is NonNullable<typeof one> => one !== null);
        return {
          ok: true,
          items,
          page,
          pageSize,
          total: numberOf(json?.total),
          message: ""
        };
      } catch (error) {
        return {
          ok: false,
          items: [],
          page,
          pageSize,
          total: 0,
          message: `SkillHub 插件目录没有列出来：${reasonOf(error)}`
        };
      }
    },

    async installPlan(owner, name) {
      const safeOwner = textOf(owner);
      const safeName = textOf(name);
      const empty: SkillHubInstallPlan = {
        ok: false,
        fullName: `${safeOwner}/${safeName}`,
        source: "",
        steps: [],
        repositoryUrl: "",
        headSha: "",
        profile: "",
        message: ""
      };
      if (!NAME_RE.test(safeOwner) || !NAME_RE.test(safeName)) {
        return { ...empty, message: "插件名字不合法：只认 owner 与 name 两段。" };
      }
      try {
        const url = `${API_ROOT}/api/v1/plugins/${encodeURIComponent(safeOwner)}/${encodeURIComponent(safeName)}/install-plan`;
        const json = asRecord(await getJson(url));
        const plugin = asRecord(json?.plugin);
        const source = textOf(json?.source);
        if (source === "") throw new Error("上游没有给出可安装的 spec");
        const steps = Array.isArray(json?.steps)
          ? json.steps.map((one) => textOf(one)).filter((one) => one !== "")
          : [];
        return {
          ok: true,
          fullName: textOf(plugin?.fullName) || `${safeOwner}/${safeName}`,
          source,
          steps,
          repositoryUrl: textOf(plugin?.repositoryUrl),
          headSha: textOf(plugin?.headSha),
          profile: textOf(json?.profile),
          message: ""
        };
      } catch (error) {
        return { ...empty, message: `没取到安装计划：${reasonOf(error)}` };
      }
    }
  };
}

/** 三条只读通道。装卸仍归 DSH 插件那两条，不在这里开第二条写盘路径。 */
export function registerSkillHubIpc(handle: Handler, service: SkillHubService): void {
  handleTrusted(handle, IPC_CHANNELS.skillHubCategories, () => service.categories());
  handleTrusted(handle, IPC_CHANNELS.skillHubPlugins, (_event, query) =>
    service.plugins((query ?? {}) as SkillHubPluginQuery)
  );
  handleTrusted(handle, IPC_CHANNELS.skillHubInstallPlan, (_event, owner, name) =>
    service.installPlan(String(owner ?? ""), String(name ?? ""))
  );
}

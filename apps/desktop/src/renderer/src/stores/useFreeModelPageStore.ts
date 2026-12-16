import { defineStore } from "pinia";
import type { FreeModelApiResult } from "@mochen/contracts";
import {
  asRecord,
  fmtMs,
  fmtTps,
  type OfmChanGateway,
  type OfmClients,
  type OfmLocalOptimize,
  type OfmPicks,
  type OfmStats,
  type OfmSummary,
  type OfmTokenSaver
} from "../utils/ofm-shapes";

/**
 * 「免费模型」原生页面的数据状态（2026-12-16）。
 *
 * 【数据从哪来】全部经主进程一条通道 `freeModelApi` 去问本机插件的 `/api/our-free-model/*`
 * （地址与鉴权不出主进程）；这里只存页面要画的那几张表与正在做的动作。
 * 【刷新口径】打开面板先 `loadIfStale()`（8 秒内不重复拉）；每个写动作完成后重拉一次，
 * 屏上显示的永远是插件后端存下来的那一份，不是「点下去那一刻以为的样子」。
 */
async function call(path: string, method: "GET" | "POST" = "GET", body?: unknown) {
  try {
    return await window.mochen.freeModelApi({ path, method, body });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      message: `免费模型页没连上主进程：${err instanceof Error ? err.message : String(err)}`
    } satisfies FreeModelApiResult;
  }
}

export const useFreeModelPageStore = defineStore("freeModelPage", {
  state: () => ({
    summary: null as OfmSummary | null,
    stats: null as OfmStats | null,
    saver: null as OfmTokenSaver | null,
    local: null as OfmLocalOptimize | null,
    clients: null as OfmClients | null,
    gateway: null as OfmChanGateway | null,
    gatewayKey: "",
    forwardKey: "",
    lanKey: "",
    picks: null as OfmPicks | null,
    /** 首次读取中。 */
    loading: false,
    /** 正在做的动作名（刷新 / 测速 / 保存…）；空串＝空闲。 */
    busy: "",
    /** 读失败或动作失败的那句中文；空串＝没有错误。 */
    error: "",
    /** 动作成功的回执；空串＝此刻没有回执。 */
    notice: "",
    /** 上一次整体读取的时刻（毫秒）。 */
    loadedAt: 0
  }),
  actions: {
    /** 拉一遍页面要用的全部只读表。summary 读不到才算整页失败，其余缺一张只留空。 */
    async load(): Promise<void> {
      if (this.loading) return;
      this.loading = true;
      try {
        const [summary, stats, saver, local, clients, gateway, picks] = await Promise.all([
          call("/summary"),
          call("/stats"),
          call("/token-saver"),
          call("/local-optimize"),
          call("/clients"),
          call("/chan-gateway"),
          call("/picks")
        ]);
        if (summary.ok) {
          this.summary = asRecord<OfmSummary>(summary.data);
          this.error = "";
        } else {
          this.error = summary.message || "免费模型页没读到数据。";
        }
        if (stats.ok) this.stats = asRecord<OfmStats>(stats.data);
        if (saver.ok) this.saver = asRecord<OfmTokenSaver>(saver.data);
        if (local.ok) this.local = asRecord<OfmLocalOptimize>(local.data);
        if (clients.ok) this.clients = asRecord<OfmClients>(clients.data);
        if (gateway.ok) this.gateway = asRecord<OfmChanGateway>(gateway.data);
        if (picks.ok) this.picks = asRecord<OfmPicks>(picks.data);
        this.loadedAt = Date.now();
      } finally {
        this.loading = false;
      }
    },

    /** 打开面板时用：8 秒内已经拉过就不再打扰后端。 */
    async loadIfStale(): Promise<void> {
      if (this.loading) return;
      if (this.loadedAt > 0 && Date.now() - this.loadedAt < 8000) return;
      await this.load();
    },

    /** 只重读看板与日志（运行日志的「自动刷新」用）。 */
    async reloadStats(): Promise<void> {
      const result = await call("/stats");
      if (result.ok) this.stats = asRecord<OfmStats>(result.data);
    },

    /** 刷新清单 / 重新探测：两个都是慢动作（主进程那边放到十分钟）。 */
    async runCatalog(path: "/refresh" | "/reprobe"): Promise<void> {
      if (this.busy !== "") return;
      this.busy = path;
      this.error = "";
      this.notice = "";
      try {
        const result = await call(path, "POST");
        if (!result.ok) {
          this.error = result.message || "模型清单没刷新成功。";
          return;
        }
        this.notice = path === "/refresh" ? "模型清单已刷新。" : "已重新探测一遍可用性。";
        await this.load();
      } finally {
        this.busy = "";
      }
    },

    /** 改插件设置（启停、隐藏模型、转发端口…）：整包递过去，后端存完再整页重读。 */
    async applySettings(patch: Record<string, unknown>, done = "设置已保存。"): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "settings";
      this.error = "";
      this.notice = "";
      try {
        const result = await call("/settings", "POST", patch);
        if (!result.ok) {
          this.error = result.message || "设置没保存成功。";
          return;
        }
        this.notice = done;
        await this.load();
      } finally {
        this.busy = "";
      }
    },

    /** 省 Token 的开关（POST /token-saver 回的是存下来的那组开关）。 */
    async saveSaver(patch: Record<string, unknown>): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "saver";
      this.error = "";
      this.notice = "";
      try {
        const result = await call("/token-saver", "POST", patch);
        if (!result.ok) {
          this.error = result.message || "省 Token 设置没保存成功。";
          return;
        }
        const stored = asRecord<{ tokenSaver?: OfmTokenSaver }>(result.data).tokenSaver;
        if (stored !== undefined) {
          this.saver = { ...(this.saver ?? {}), ...stored };
        } else {
          const fresh = await call("/token-saver");
          if (fresh.ok) this.saver = asRecord<OfmTokenSaver>(fresh.data);
        }
        this.notice = "省 Token 设置已保存。";
      } finally {
        this.busy = "";
      }
    },

    /** 本地应答五类开关（POST /local-optimize）。 */
    async saveLocal(patch: Record<string, unknown>): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "local";
      this.error = "";
      this.notice = "";
      try {
        const result = await call("/local-optimize", "POST", patch);
        if (!result.ok) {
          this.error = result.message || "本地应答设置没保存成功。";
          return;
        }
        const stored = asRecord<{ localOptimize?: OfmLocalOptimize }>(result.data).localOptimize;
        if (stored !== undefined) this.local = stored;
        this.notice = "本地应答设置已保存。";
      } finally {
        this.busy = "";
      }
    },

    /** 局域网中继（POST /chan-gateway/apply 回的是应用后的 relay + gateway）。 */
    async applyRelay(patch: Record<string, unknown>, done = "中继设置已保存。"): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "relay";
      this.error = "";
      this.notice = "";
      try {
        const result = await call("/chan-gateway/apply", "POST", patch);
        if (!result.ok) {
          this.error = result.message || "中继设置没保存成功。";
          return;
        }
        this.gateway = asRecord<OfmChanGateway>(result.data);
        this.notice = done;
      } finally {
        this.busy = "";
      }
    },

    /** 检查插件有没有新版本（POST /update/check；安装与重载由插件包管理器负责）。 */
    async checkUpdate(): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "update";
      this.error = "";
      this.notice = "";
      try {
        const result = await call("/update/check", "POST");
        if (!result.ok) {
          this.error = result.message || "检查更新没成功。";
          return;
        }
        const raw = asRecord<{ status?: Record<string, unknown> }>(result.data);
        const status = raw.status ?? asRecord<Record<string, unknown>>(result.data);
        this.notice =
          status.available === true
            ? `发现新版本 ${String(status.latest ?? "")}（当前 ${String(status.current ?? "")}）。`
            : "已是最新版本。";
        await this.load();
      } finally {
        this.busy = "";
      }
    },

    /** 看/轮换中继密钥。 */
    async relayKey(rotate: boolean): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "relay-key";
      this.error = "";
      try {
        const result = await call(
          rotate ? "/chan-gateway/rotate" : "/chan-gateway/key",
          rotate ? "POST" : "GET"
        );
        if (!result.ok) {
          this.error = result.message || "中继密钥没读到。";
          return;
        }
        this.gatewayKey = String(asRecord<{ key?: unknown }>(result.data).key ?? "");
        if (rotate) this.notice = "中继密钥已重新生成；用旧 Key 的工具需要换成新 Key。";
      } finally {
        this.busy = "";
      }
    },

    /** 看/轮换免费车道转发端口的 Key。 */
    async forwardKeyAction(rotate: boolean): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "forward-key";
      this.error = "";
      try {
        const result = await call(
          rotate ? "/forward/rotate" : "/forward/key",
          rotate ? "POST" : "GET"
        );
        if (!result.ok) {
          this.error = result.message || "转发端口密钥没读到。";
          return;
        }
        this.forwardKey = String(asRecord<{ key?: unknown }>(result.data).key ?? "");
        if (rotate) this.notice = "转发端口 Key 已重新生成；用旧 Key 的工具需要换成新 Key。";
      } finally {
        this.busy = "";
      }
    },

    /** 看/轮换局域网转发的 Key（独立于本机转发 Key）。 */
    async lanKeyAction(rotate: boolean): Promise<void> {
      if (this.busy !== "") return;
      this.busy = "lan-key";
      this.error = "";
      try {
        const result = await call(
          rotate ? "/forward/lan/rotate" : "/forward/lan/key",
          rotate ? "POST" : "GET"
        );
        if (!result.ok) {
          this.error = result.message || "局域网 Key 没读到。";
          return;
        }
        this.lanKey = String(asRecord<{ key?: unknown }>(result.data).key ?? "");
        if (rotate) this.notice = "局域网 Key 已重新生成；用旧 Key 的设备需要换成新 Key。";
      } finally {
        this.busy = "";
      }
    },

    /** 给一个免费模型测一次速（真实发一条最短请求，可能要几十秒）。 */
    async bench(modelId: string): Promise<void> {
      if (this.busy !== "") return;
      this.busy = `bench:${modelId}`;
      this.error = "";
      this.notice = "";
      try {
        const result = await call("/bench", "POST", { model: modelId });
        if (!result.ok) {
          this.error = result.message || `模型 ${modelId} 没测成。`;
          return;
        }
        const row = asRecord<{
          ttftMs?: number;
          tokensPerSecond?: number;
          reasoningTokens?: number;
        }>(result.data);
        this.notice =
          `测速完成（${modelId}）：首帧 ${fmtMs(row.ttftMs)} · 速度 ${fmtTps(row.tokensPerSecond)}` +
          (typeof row.reasoningTokens === "number" ? ` · 推理 ${row.reasoningTokens} tok` : "");
        await this.load();
      } finally {
        this.busy = "";
      }
    },

    /** 清空整页数据（开关关掉 / 面板收起时）。 */
    reset(): void {
      this.$reset();
    }
  }
});

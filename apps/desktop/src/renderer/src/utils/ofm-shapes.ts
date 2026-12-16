/**
 * Our Free Model 原生页面的数据形状与展示口径（2026-12-16）。
 *
 * 字段口径照着本机插件（2.8.5）`/api/our-free-model/*` 的回包；只声明页面真正读的格子，
 * 其余一律当不存在——不替插件编默认值。格式化函数集中在这里，组件里不各写一份。
 */
export type OfmTone = "ok" | "warn" | "danger" | "muted";

export interface OfmModel {
  id: string;
  name: string;
  wire?: string;
  vision?: boolean;
  reasoning?: boolean;
  contextWindow?: number;
  maxOutput?: number;
  channel?: string;
  route?: string;
  availability?: string;
  availabilitySource?: string;
  detail?: string;
  pinned?: boolean;
  hiddenByUser?: boolean;
  hiddenByGroup?: boolean;
  latencyMs?: number;
  probedAt?: number;
}

export interface OfmForwardLan {
  enabled?: boolean;
  port?: number;
  running?: boolean;
  actualPort?: number;
  host?: string;
  error?: string;
  addresses?: string[];
}

export interface OfmForward {
  enabled?: boolean;
  host?: string;
  port?: number;
  running?: boolean;
  actualPort?: number;
  error?: string;
  notice?: string;
  lan?: OfmForwardLan;
}

export interface OfmSettings {
  enabled?: boolean;
  exposeRegionModels?: boolean;
  hideFreeModels?: boolean;
  hideEacModels?: boolean;
  hiddenModelIds?: string[];
  probeIntervalMinutes?: number;
  defaultMaxTokens?: number;
  forward?: OfmForward;
}

export interface OfmSummary {
  catalog?: OfmModel[];
  settings?: OfmSettings;
  egress?: { ip?: string; country?: string };
  outlet?: {
    running?: boolean;
    active?: boolean;
    node?: string;
    latencyMs?: number;
    error?: string;
  };
  lane?: { state?: string; message?: string };
  freeLane?: { proxyActive?: boolean; transport?: string };
  bun?: boolean;
  probedAt?: number;
  version?: string;
  laneAvailable?: boolean;
  eacAuth?: { available?: boolean; authorized?: boolean; login?: string };
  channels?: { state?: string; error?: string };
  extensions?: { installed?: unknown[] };
  update?: {
    available?: boolean;
    latest?: string;
    current?: string;
    checkedAt?: number;
    applying?: boolean;
    managed?: boolean;
  };
}

export interface OfmDayModel {
  model: string;
  input: number;
  output: number;
  reasoning?: number;
  cacheRead?: number;
  calls: number;
  failed: number;
}

export interface OfmDay {
  day: string;
  total: number;
  models?: OfmDayModel[];
}

export interface OfmModelStat {
  model: string;
  name?: string;
  input: number;
  output: number;
  reasoning: number;
  cacheRead?: number;
  calls: number;
  failed: number;
  turns?: number;
  failedTurns?: number;
  recoveredTurns?: number;
  tps?: number | null;
  avgTtftMs?: number | null;
}

export interface OfmSample {
  at: number;
  model: string;
  ok: boolean;
  input: number;
  output: number;
  ttftMs?: number | null;
  tps?: number | null;
  decodeMs?: number;
  decodeTokens?: number;
  effort?: string;
  origin?: string;
  elapsedMs?: number;
  code?: string;
  status?: number;
  detail?: string;
}

export interface OfmSavings {
  bytesBefore: number;
  bytesAfter: number;
  saved: number;
  blocks: number;
  calls: number;
  promptCalls: number;
  percent?: number;
  summary?: string;
}

export interface OfmStats {
  requests?: number;
  requestFailures?: number;
  turns?: number;
  failedTurns?: number;
  recoveredTurns?: number;
  days?: OfmDay[];
  models?: OfmModelStat[];
  samples?: OfmSample[];
  savings?: OfmSavings;
  grand?: {
    input?: number;
    output?: number;
    reasoning?: number;
    calls?: number;
    failed?: number;
    turns?: number;
    failedTurns?: number;
    recoveredTurns?: number;
  };
}

export interface OfmTokenSaver {
  enabled?: boolean;
  rtk?: boolean;
  prompts?: { caveman?: string; ponytail?: string };
  cavemanLevels?: string[];
  ponytailLevels?: string[];
  savings?: OfmSavings | null;
}

export interface OfmLocalOptimize {
  enabled?: boolean;
  quota?: boolean;
  prefix?: boolean;
  title?: boolean;
  suggestion?: boolean;
  filepath?: boolean;
}

export interface OfmSnippet {
  id: string;
  name: string;
  language?: string;
  body: string;
}

export interface OfmClients {
  running?: boolean;
  baseUrl?: string;
  lanUrl?: string;
  key?: string;
  models?: string[];
  snippets?: OfmSnippet[];
}

export interface OfmRelay {
  enabled?: boolean;
  running?: boolean;
  host?: string;
  port?: number;
  hasKey?: boolean;
  error?: string;
}

export interface OfmChanGateway {
  relay?: OfmRelay;
  gateway?: {
    port?: number;
    enabledByEnv?: boolean;
    keyFound?: boolean;
    keyFromEnv?: boolean;
    keyPath?: string;
  };
}

export interface OfmPicks {
  fetchedAt?: number;
  ok?: boolean;
  repos?: Array<{ id: string; repo: string; stars?: number; forks?: number; pushedAt?: number }>;
}

const FREE_POOL_STATES = [
  "available",
  "region-blocked",
  "unavailable",
  "throttled",
  "unknown"
] as const;
export type OfmPoolState = (typeof FREE_POOL_STATES)[number];

export const STATE_LABELS: Record<string, string> = {
  available: "可用",
  throttled: "限流",
  "region-blocked": "地区受限",
  unavailable: "暂不可用",
  unknown: "未探测"
};

export const LEVEL_LABELS: Record<string, string> = {
  off: "关闭",
  lite: "轻",
  full: "完整",
  ultra: "极致",
  "wenyan-lite": "文言 · 轻",
  wenyan: "文言",
  "wenyan-ultra": "文言 · 极致"
};

export const ORIGIN_LABELS: Record<string, string> = {
  chat: "对话",
  harness: "宿主",
  forward: "转发",
  bench: "测速"
};

/** 与插件同一口径：匿名免费、Kilo 与扩展渠道都算免费池。 */
export function isFreePoolModel(model: OfmModel): boolean {
  return (
    !model.channel ||
    model.channel === "anonymous" ||
    model.channel === "kilo" ||
    model.channel === "extension"
  );
}

/** 实测状态：清单直接列出来的（`listing`）算未探测。 */
export function stateOf(model: OfmModel): OfmPoolState {
  if (model.availabilitySource === "listing") return "unknown";
  const raw = model.availability ?? "";
  return (FREE_POOL_STATES as readonly string[]).includes(raw) ? (raw as OfmPoolState) : "unknown";
}

export function toneOfState(state: string): OfmTone {
  if (state === "available") return "ok";
  if (state === "throttled") return "warn";
  if (state === "region-blocked" || state === "unavailable") return "danger";
  return "muted";
}

/** 一个模型的状态中文名（`availability` 缺席时按未探测）。 */
export function stateLabel(raw: string | undefined): string {
  return STATE_LABELS[raw ?? "unknown"] ?? "未探测";
}

/** 状态徽标的完整类名（字面量都写在这里，样式表里的 `.is-*` 才有消费者）。 */
export function badgeClass(state: string | undefined): string {
  const tone = toneOfState(state ?? "unknown");
  if (tone === "ok") return "ofm-badge is-ok";
  if (tone === "warn") return "ofm-badge is-warn";
  if (tone === "danger") return "ofm-badge is-danger";
  return "ofm-badge is-muted";
}

/** 模型卡右上角那枚徽标的字：清单直接列出来的显示「已列出 · 未实测」，其余按实测状态。 */
export function badgeTextOf(model: OfmModel): string {
  if (model.availabilitySource === "listing") return "已列出 · 未实测";
  return stateLabel(stateOf(model));
}

/** 水位槽的档位类名（字面量写在这里，样式表里的 `.ofm-tank-*` 才有消费者）。 */
export function tankClass(level: OfmPoolView["level"]): string {
  if (level === "ok") return "ofm-tank-ok";
  if (level === "busy") return "ofm-tank-busy";
  return "ofm-tank-over";
}

/** 一档开关的胶囊类名。 */
export function pillClass(on: boolean): string {
  return on ? "ofm-pill is-strong is-ok" : "ofm-pill is-strong is-danger";
}

export interface OfmPoolView {
  rows: OfmModel[];
  counts: Record<OfmPoolState, number>;
  total: number;
  selectable: number;
  anonymous: number;
  kilo: number;
  pct: number | null;
  level: "ok" | "busy" | "over";
}

/** 免费池水位：照插件 `freePoolView` 的算法（受阻模型不抬高水位，隐藏模型不算可选）。 */
export function poolView(summary: OfmSummary | null): OfmPoolView {
  const rows = (summary?.catalog ?? []).filter(isFreePoolModel);
  const counts: Record<OfmPoolState, number> = {
    available: 0,
    "region-blocked": 0,
    unavailable: 0,
    throttled: 0,
    unknown: 0
  };
  for (const model of rows) counts[stateOf(model)] += 1;
  const blocked = new Set<string>(["throttled", "unavailable", "region-blocked"]);
  const settings = summary?.settings ?? {};
  const selectable =
    settings.enabled === false
      ? 0
      : rows.filter((model) => {
          const state = stateOf(model);
          return (
            !blocked.has(state) &&
            model.hiddenByUser !== true &&
            model.hiddenByGroup !== true &&
            (model.route === "our-free-model" ||
              (model.route === "our-free-model-region" && settings.exposeRegionModels !== false))
          );
        }).length;
  const total = rows.length;
  const ratio = total > 0 ? selectable / total : 0;
  const level: OfmPoolView["level"] = ratio >= 0.6 ? "ok" : ratio >= 0.3 ? "busy" : "over";
  return {
    rows,
    counts,
    total,
    selectable,
    anonymous: rows.filter((model) => model.channel !== "kilo").length,
    kilo: rows.filter((model) => model.channel === "kilo").length,
    pct: total > 0 ? Math.max(0, Math.min(100, Math.round((100 * selectable) / total))) : null,
    level
  };
}

/** 128K 那种简写。 */
export function kilo(value: number | null | undefined): string {
  const n = Math.round(Number(value) || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

export function fmtInt(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("zh-CN") : "—";
}

export function fmtPct(part: number | null | undefined, whole: number | null | undefined): string {
  if (typeof part !== "number" || typeof whole !== "number" || !Number.isFinite(part)) return "—";
  if (whole <= 0) return "—";
  return `${Math.round((100 * part) / whole)}%`;
}

/** 字节数（省 Token 的统计口径）：1024 进制，保留一位小数。 */
export function fmtBytes(value: number | null | undefined): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function fmtMs(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "—";
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
}

export function fmtTps(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "—";
  return `${value.toFixed(1)} tok/s`;
}

export function ago(ts: number | null | undefined): string {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return "—";
  const seconds = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.round(hours / 24)} 天前`;
}

export function formatTime(ts: number | null | undefined): string {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return "—";
  return new Date(ts).toLocaleString("zh-CN", { hour12: false });
}

/** 把插件回的 `unknown` 收成指定形状：不是对象就给一个空对象，字段逐个在组件里判 undefined。 */
export function asRecord<T>(raw: unknown): T {
  return (typeof raw === "object" && raw !== null ? raw : {}) as T;
}

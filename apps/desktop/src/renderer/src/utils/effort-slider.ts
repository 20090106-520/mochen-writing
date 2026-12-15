/**
 * 墨宸原生「Codex 推理滑条」的纯逻辑（从 dsh-codex-effort-slider 移植，2026-12-14）。
 *
 * 【为什么另起一份而不是调用 DSH 插件的 client.js】那份产物是给 DSH 的
 * `window.__ModuleLoader__` + React + `--dsw-*` 设计令牌写的，里面全是官方菜单的 DOM 锚点；
 * 墨宸的模型菜单是 Vue 组件，没有那些锚点。这里只搬**与宿主无关的那一部分**：
 * 档位↔百分比、吸附、渐变/能量配色、以及右键设置的读写。DOM 与交互在 EffortSlider.vue。
 *
 * 【纪律】本文件不碰 localStorage 之外的任何全局，也不 import Vue —— 可离线单测。
 */
import type { ThinkingLevel } from "@mochen/contracts";

/** 当前档在传入档位表里的下标；模型切档时表里可能没有它，退到 0 绝不越界。 */
export function levelIndex(levels: readonly ThinkingLevel[], level: ThinkingLevel): number {
  const found = levels.indexOf(level);
  return found < 0 ? 0 : found;
}

/** 下标 → 轨道百分比。只有一档时直接拉满（那一档就是最大，不是最左的关闭）。 */
export function pctOfIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  const safe = Math.max(0, Math.min(count - 1, index));
  return safe / (count - 1);
}

/** 百分比 → 最近档位下标（滑条连续、档位离散，必须吸附）。 */
export function indexOfPct(pct: number, count: number): number {
  if (count <= 1) return 0;
  const value = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 0));
  return Math.round(value * (count - 1));
}

/**
 * 带滞回的拖动的落点：向右越过当前格 +1/3 才进一格，向左退回当前格 −2/3 才退一格。
 * 与插件的「快速动画」判定同口径，防止指针在格边微抖就跳档。
 */
export function detentIndex(pos: number, current: number, count: number): number {
  if (count <= 1) return 0;
  const third = 1 / 3;
  const cur = Math.max(0, Math.min(count - 1, current));
  const p = Math.max(0, Math.min(count - 1, Number.isFinite(pos) ? pos : cur));
  if (p >= cur + third) return Math.min(count - 1, Math.max(cur + 1, Math.round(p)));
  if (p <= cur - (1 - third)) return Math.max(0, Math.min(cur - 1, Math.round(p)));
  return cur;
}

type RGB = readonly [number, number, number];

const rgbOf = ([r, g, b]: RGB): string => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
const mixOf = (from: RGB, to: RGB, k: number): RGB => [
  from[0] + (to[0] - from[0]) * k,
  from[1] + (to[1] - from[1]) * k,
  from[2] + (to[2] - from[2]) * k
];

const FILL_BLUE: RGB = [77, 147, 248];
const FILL_VIOLET: RGB = [147, 51, 234];
const FILL_DEEP: RGB = [76, 29, 149];
const TEXT_VIOLET: RGB = [139, 92, 246];

/** 填充色：蓝 → 紫罗兰 → 深紫，左端恒蓝、右端跟着旋钮走。 */
export function fillBackground(pct: number): string {
  const t = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 0));
  let end: RGB = FILL_BLUE;
  if (t > 1 / 3 && t <= 2 / 3) end = mixOf(FILL_BLUE, FILL_VIOLET, (t - 1 / 3) / (1 / 3));
  else if (t > 2 / 3) end = mixOf(FILL_VIOLET, FILL_DEEP, (t - 2 / 3) / (1 / 3));
  return `linear-gradient(90deg, ${rgbOf(FILL_BLUE)}, ${rgbOf(end)})`;
}

/** 能量强度：第二档起渐入，最高档为 1（紫色星云与粒子的总开关）。 */
export function energyOf(pct: number): number {
  const t = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 0));
  return Math.max(0, Math.min(1, (t - 1 / 3) / (2 / 3)));
}

/** 数值文字的颜色：亮紫收口（深紫在深色底上读不清），关闭档返回空串交给主题色。 */
export function valueColorOf(pct: number, level: ThinkingLevel): string {
  if (level === "off") return "";
  return rgbOf(mixOf(FILL_BLUE, TEXT_VIOLET, energyOf(pct)));
}

/** 22 颗星尘的相位：黄金比低差异序列，重渲染不跳、任意前缀都铺得开。 */
export const LOOKS: readonly number[] = Array.from(
  { length: 22 },
  (_, i) => ((i + 1) * 0.6180339887498949) % 1
);

export type SliderMotion = "fast" | "quick" | "full";
export type SliderTicks = "hidden" | "dim" | "highlight";

export interface SliderSettings {
  readonly motion: SliderMotion;
  readonly ticks: SliderTicks;
  /** 当前档彩环：开时在模型/推理那一行外描一圈渐变边。 */
  readonly glow: boolean;
}

export const DEFAULT_SLIDER_SETTINGS: SliderSettings = {
  motion: "full",
  ticks: "hidden",
  glow: true
};

/** 设置键与插件保持同族前缀，但换成墨宸自己的命名空间，不读 DSH 的 localStorage。 */
export const SLIDER_SETTINGS_KEY = "mochen.effort-slider.settings";

type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

function storageOf(storage?: SettingsStorage): SettingsStorage | null {
  if (storage) return storage;
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function normalize(raw: unknown): SliderSettings {
  const value = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const motion: SliderSettings["motion"] =
    value.motion === "fast" || value.motion === "quick" || value.motion === "full"
      ? value.motion
      : DEFAULT_SLIDER_SETTINGS.motion;
  const ticks: SliderSettings["ticks"] =
    value.ticks === "hidden" || value.ticks === "dim" || value.ticks === "highlight"
      ? value.ticks
      : DEFAULT_SLIDER_SETTINGS.ticks;
  return {
    motion,
    ticks,
    glow: typeof value.glow === "boolean" ? value.glow : DEFAULT_SLIDER_SETTINGS.glow
  };
}

/** 读设置：坏 JSON / 关掉存储 / 非法值都退回默认，绝不让控件打不开。 */
export function readSliderSettings(storage?: SettingsStorage): SliderSettings {
  const store = storageOf(storage);
  if (store === null) return DEFAULT_SLIDER_SETTINGS;
  try {
    const raw = store.getItem(SLIDER_SETTINGS_KEY);
    return normalize(raw === null ? null : JSON.parse(raw));
  } catch {
    return DEFAULT_SLIDER_SETTINGS;
  }
}

/** 写设置：只合并合法键；写盘失败不影响当前会话。 */
export function writeSliderSettings(
  patch: Partial<SliderSettings>,
  storage?: SettingsStorage
): SliderSettings {
  const next = normalize({ ...readSliderSettings(storage), ...patch });
  const store = storageOf(storage);
  if (store !== null) {
    try {
      store.setItem(SLIDER_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      /* 存不下只影响下次是否记得 */
    }
  }
  return next;
}

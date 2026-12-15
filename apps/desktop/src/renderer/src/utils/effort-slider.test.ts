import { describe, expect, it } from "vitest";
import {
  DEFAULT_SLIDER_SETTINGS,
  SLIDER_SETTINGS_KEY,
  detentIndex,
  energyOf,
  fillBackground,
  indexOfPct,
  levelIndex,
  pctOfIndex,
  readSliderSettings,
  valueColorOf,
  writeSliderSettings
} from "./effort-slider";

const LEVELS = ["off", "low", "medium", "high", "max"] as const;

describe("原生 Codex 推理滑条 · 档位与百分比", () => {
  it("档位表外的档退到 0，不越界", () => {
    expect(levelIndex(LEVELS, "xhigh")).toBe(0);
    expect(levelIndex(LEVELS, "high")).toBe(3);
  });

  it("一档时拉满；多档时首尾精确落在 0 / 1", () => {
    expect(pctOfIndex(0, 1)).toBe(1);
    expect(pctOfIndex(0, 5)).toBe(0);
    expect(pctOfIndex(4, 5)).toBe(1);
    expect(pctOfIndex(2, 5)).toBe(0.5);
  });

  it("百分比吸附到最近档；NaN 当作 0", () => {
    expect(indexOfPct(0, 5)).toBe(0);
    expect(indexOfPct(0.49, 5)).toBe(2);
    expect(indexOfPct(1, 5)).toBe(4);
    expect(indexOfPct(Number.NaN, 5)).toBe(0);
  });

  it("拖动带滞回：向右过 1/3 进一格，向左退 2/3 才退一格", () => {
    expect(detentIndex(1.5, 1, 5)).toBe(2);
    expect(detentIndex(1.2, 1, 5)).toBe(1);
    expect(detentIndex(0.6, 1, 5)).toBe(1);
    expect(detentIndex(0.2, 1, 5)).toBe(0);
  });

  it("渐变与能量随位置走：起点蓝、终点深紫，关闭档文字不着色", () => {
    expect(fillBackground(0)).toBe("linear-gradient(90deg, rgb(77,147,248), rgb(77,147,248))");
    expect(fillBackground(1)).toContain("rgb(76,29,149)");
    expect(energyOf(0)).toBe(0);
    expect(energyOf(1)).toBe(1);
    expect(valueColorOf(1, "off")).toBe("");
    expect(valueColorOf(1, "max")).toContain("rgb(139,92,246)");
  });
});

describe("原生 Codex 推理滑条 · 右键设置", () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      data
    };
  }

  it("坏 JSON 与非法值都退回默认，不抛", () => {
    const store = fakeStorage();
    store.data.set(SLIDER_SETTINGS_KEY, "{oops");
    expect(readSliderSettings(store)).toEqual(DEFAULT_SLIDER_SETTINGS);
    store.data.set(SLIDER_SETTINGS_KEY, JSON.stringify({ motion: "nope", ticks: 3, glow: "yes" }));
    expect(readSliderSettings(store)).toEqual(DEFAULT_SLIDER_SETTINGS);
  });

  it("写设置只合并合法键，并读得回来", () => {
    const store = fakeStorage();
    const next = writeSliderSettings({ motion: "fast", ticks: "dim" }, store);
    expect(next).toEqual({ motion: "fast", ticks: "dim", glow: true });
    expect(readSliderSettings(store)).toEqual(next);
    expect(writeSliderSettings({ glow: false }, store)).toEqual({
      motion: "fast",
      ticks: "dim",
      glow: false
    });
  });
});

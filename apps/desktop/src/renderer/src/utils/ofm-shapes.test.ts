import { describe, expect, it } from "vitest";
import {
  badgeClass,
  badgeTextOf,
  fmtBytes,
  fmtPct,
  isFreePoolModel,
  pillClass,
  poolView,
  stateLabel,
  stateOf,
  tankClass,
  type OfmModel,
  type OfmSummary
} from "./ofm-shapes";

function model(patch: Partial<OfmModel>): OfmModel {
  return {
    id: "m",
    name: "模型",
    availability: "available",
    availabilitySource: "probe",
    route: "our-free-model",
    ...patch
  };
}

describe("免费池口径 · 与插件 freePoolView 同算法", () => {
  it("哪些算免费池：匿名 / Kilo / 扩展；EAC、聚合与 combo 不算", () => {
    expect(isFreePoolModel(model({}))).toBe(true);
    expect(isFreePoolModel(model({ channel: "anonymous" }))).toBe(true);
    expect(isFreePoolModel(model({ channel: "kilo" }))).toBe(true);
    expect(isFreePoolModel(model({ channel: "extension" }))).toBe(true);
    expect(isFreePoolModel(model({ channel: "eac" }))).toBe(false);
    expect(isFreePoolModel(model({ channel: "aggregate" }))).toBe(false);
    expect(isFreePoolModel(model({ channel: "combo" }))).toBe(false);
  });

  it("清单直接列出来的（listing）一律算未探测；不认识的取值也归未探测", () => {
    expect(stateOf(model({ availability: "available", availabilitySource: "listing" }))).toBe(
      "unknown"
    );
    expect(stateOf(model({ availability: "available" }))).toBe("available");
    expect(stateOf(model({ availability: "weird" }))).toBe("unknown");
    expect(stateLabel(undefined)).toBe("未探测");
    expect(badgeTextOf(model({ availabilitySource: "listing" }))).toBe("已列出 · 未实测");
    expect(badgeTextOf(model({ availability: "throttled" }))).toBe("限流");
  });

  it("水位：受阻与隐藏不算可选，地区模型跟着 exposeRegionModels 走", () => {
    const catalog: OfmModel[] = [
      model({ id: "a" }),
      model({ id: "b", availability: "throttled" }),
      model({ id: "c", route: "our-free-model-region", availability: "unknown" }),
      model({ id: "d", hiddenByUser: true }),
      model({ id: "e", channel: "kilo" })
    ];
    const base: OfmSummary = { catalog, settings: { enabled: true, exposeRegionModels: true } };
    const view = poolView(base);
    expect(view.total).toBe(5);
    expect(view.counts).toEqual({
      available: 3,
      "region-blocked": 0,
      unavailable: 0,
      throttled: 1,
      unknown: 1
    });
    expect(view.anonymous).toBe(4);
    expect(view.kilo).toBe(1);
    expect(view.selectable).toBe(3);
    expect(view.pct).toBe(60);
    expect(view.level).toBe("ok");

    const noRegion = poolView({
      ...base,
      settings: { enabled: true, exposeRegionModels: false }
    });
    expect(noRegion.selectable).toBe(2);
    expect(noRegion.level).toBe("busy");

    const disabled = poolView({ ...base, settings: { enabled: false } });
    expect(disabled.selectable).toBe(0);
    expect(disabled.pct).toBe(0);
    expect(disabled.level).toBe("over");
  });

  it("空摘要与空清单：水位没有百分比，落到最低档", () => {
    expect(poolView(null).pct).toBeNull();
    expect(poolView(null).level).toBe("over");
    expect(poolView({ catalog: [], settings: {} }).total).toBe(0);
  });

  it("徽标 / 胶囊 / 水位槽的类名都是字面量（样式表里的 is-* 与 ofm-tank-* 才有人消费）", () => {
    expect(badgeClass("available")).toBe("ofm-badge is-ok");
    expect(badgeClass("throttled")).toBe("ofm-badge is-warn");
    expect(badgeClass("unavailable")).toBe("ofm-badge is-danger");
    expect(badgeClass(undefined)).toBe("ofm-badge is-muted");
    expect(tankClass("ok")).toBe("ofm-tank-ok");
    expect(tankClass("busy")).toBe("ofm-tank-busy");
    expect(tankClass("over")).toBe("ofm-tank-over");
    expect(pillClass(true)).toBe("ofm-pill is-strong is-ok");
    expect(pillClass(false)).toBe("ofm-pill is-strong is-danger");
  });
});

describe("格式化 · 页面上的数字口径", () => {
  it("百分比：分母为 0 或缺失给破折号（不编 0%）", () => {
    expect(fmtPct(1, 4)).toBe("25%");
    expect(fmtPct(1, 0)).toBe("—");
    expect(fmtPct(null, 4)).toBe("—");
  });

  it("字节：1024 进制", () => {
    expect(fmtBytes(0)).toBe("0 B");
    expect(fmtBytes(1536)).toBe("1.5 KB");
    expect(fmtBytes(2 * 1024 * 1024)).toBe("2.00 MB");
    expect(fmtBytes(null)).toBe("0 B");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useAutoCheckupStore } from "./useAutoCheckupStore";

/**
 * 体检是「回执之后的旁路」，唯一的调用点是火忘型 `void run(...)`（审计 R-2）。
 * 判据函数抛错时，run 必须自己兜住，否则就是一条渲染层无人接的 rejection。
 *
 * 【「判据抛错」怎么造】不 mock store 依赖的模块：原先的 `vi.mock("../utils/auto-checkup")`
 * 在 Windows 上拦不到本仓的相对模块 id，mock 静默不生效，用例实际跑的是真实判据、
 * 把空结论 `[]` 写进表里，于是它红在一个跟被测行为无关的地方。改成让 `readDoc` 回一份
 * 结构不合法的正文：`autoCheckupOf` 一碰 `content.trim()` 就抛 TypeError，走的正是同一条
 * catch 兜底，而且真身（判据 + store）都在场。
 */
describe("useAutoCheckupStore.run 的异常兜底", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("判据抛错时 run 不 reject，运行标记照常归零", async () => {
    vi.stubGlobal("window", { mochen: { readDoc: async () => ({ content: {} }) } });
    const store = useAutoCheckupStore();

    await expect(store.run("t1", ["chapters/01.md"])).resolves.toBeUndefined();

    expect(store.runningByThread["t1"]).toBe(false);
    // 这一轮没算成结论：表里保持空，不塞半截结果。
    expect(store.findingsByThread["t1"]).toBeUndefined();
  });

  it("空清单直接返回，不碰判据", async () => {
    const store = useAutoCheckupStore();

    await expect(store.run("t1", [])).resolves.toBeUndefined();

    expect(store.runningByThread["t1"]).toBeUndefined();
    expect(store.findingsByThread["t1"]).toBeUndefined();
  });
});

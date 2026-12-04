import { describe, expect, it } from "vitest";
import { createWritingBaseline } from "./goal-baseline";

/**
 * 基准记账本身只负责「这一篇上一次已保存的正文是什么」。
 * 「没有基准 ⇒ 这次不记」那条判定在 useWritingGoalStore.recordWriting，用例在 timer 测试里。
 * 这里钉的是记账：按篇隔离、清空、以及 `""`（空稿基准）与 `undefined`（没基准）不是一回事。
 */
describe("createWritingBaseline：每篇文稿的「上一次已保存正文」", () => {
  it("打开一篇已有正文的章：基准就是那份旧稿，不会被记成空串", () => {
    const baseline = createWritingBaseline();
    baseline.remember("chapters/01.md", "第一章原本的一千字");
    expect(baseline.get("chapters/01.md")).toBe("第一章原本的一千字");
  });

  it("空稿的基准是空串，与「没记过」区分开：新章从零写起仍然能算增量", () => {
    const baseline = createWritingBaseline();
    baseline.remember("chapters/new.md", "");
    expect(baseline.get("chapters/new.md")).toBe("");
    expect(baseline.get("chapters/never-seen.md")).toBeUndefined();
  });

  it("按文稿隔离：切到 B 再切回 A，各自读到自己的那一份", () => {
    const baseline = createWritingBaseline();
    baseline.remember("chapters/a.md", "一二");
    baseline.remember("chapters/b.md", "一二三四");
    expect(baseline.get("chapters/a.md")).toBe("一二");
    expect(baseline.get("chapters/b.md")).toBe("一二三四");
  });

  it("清空后所有基准作废（换书场景）", () => {
    const baseline = createWritingBaseline();
    baseline.remember("chapters/a.md", "一二");
    baseline.clear();
    expect(baseline.get("chapters/a.md")).toBeUndefined();
  });
});

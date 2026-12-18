import { describe, expect, it } from "vitest";
import { countNeedle, scriptSource, typeScriptSource } from "../utils/vue-source-reader";

/**
 * 章末摘要推送的接线（2026-12-18）。
 *
 * 推送通路：主进程 mergeRecaps 落盘 → book:recap → preload onBookRecap → store.listenBookRecap
 * → utils/book-recap-sync 并进 meta.recaps → 本章参考「前情回顾」与设置记忆跟着响应。
 * 这里钉住渲染层三处接线，缺一处推送就静默落空（前情回顾永远是开书那一刻的旧摘要）。
 */
const appScript = scriptSource("App.vue");
const store = typeScriptSource("stores/useBookStore.ts");
const sync = typeScriptSource("utils/book-recap-sync.ts");

describe("章末摘要推送 · 渲染层接线", () => {
  it("根组件挂载时调 book.listenBookRecap()，与退出握手并列", () => {
    expect(countNeedle("book.listenBookRecap();", appScript)).toBe(1);
    expect(appScript).toContain("book.listenQuitFlush();");
  });

  it("store 的 listenBookRecap 走 installBookRecapListener 并先摘旧订阅", () => {
    expect(store).toContain('import { installBookRecapListener } from "../utils/book-recap-sync";');
    expect(store).toContain("listenBookRecap(): void {");
    expect(store).toContain("this.bookRecapOff?.();");
    expect(store).toContain("installBookRecapListener(this, window.mochen)");
    expect(store).toContain("bookRecapOff: null as (() => void) | null");
  });

  it("落到 meta.recaps 的判据只认 bookId，且只经 preload 的 onBookRecap 订阅", () => {
    expect(sync).toContain("api.onBookRecap(");
    expect(sync).toContain("meta.id !== payload.bookId");
    expect(sync).toContain("recaps: { ...(meta.recaps ?? {}), [payload.relPath]: payload.recap }");
    expect(store).not.toContain("onBookRecap");
  });
});

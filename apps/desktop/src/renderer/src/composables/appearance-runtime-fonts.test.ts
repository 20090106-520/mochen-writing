/**
 * 运行时 · 字体四件的名字守卫（2026-12-01 从 appearance-skin-plaza-wiring.test.ts 拆出）。
 *
 * 【为什么拆】原文件到了 816 行，越过本仓 800 行的硬线（`tools/check-source-line-budget.mjs`）。
 * 拆的口子按**钉的对象**找：这一份读的是 `appearanceThemeRuntime.ts` 的写法，
 * 与「皮肤广场页 / 样式表有没有接上」不是同一个对象。
 */
import { describe, expect, it } from "vitest";
import { typeScriptSource } from "../utils/vue-source-reader";

/**
 * 5-㊵ 撞出来的一个真回归，顺手钉住。
 *
 * 【发生了什么】
 * 重写 `appearanceThemeRuntime.ts` 时，我把字体四件的**名字**按「先主题后字体」的语序
 * 改成了 `--font-ui` / `--font-editor` / `--font-size-ui` / `--font-size-code`。
 * 而约 40 处样式消费的是 `--ui-font` / `--editor-font` / `--ui-font-size` / `--code-font-size`。
 *
 * **为什么它当时没立刻坏**：改名当天就被 `theme-token-guard.test.ts` 报成孤儿了；
 * 假如那条守卫不存在，那四处的表现就是「字号与字体不太对」——
 * 每处 CSS 都带着兜底值，而兜底值恰好接近，于是**界面只是有点不对，不报错**。
 *
 * 【为什么在这里钉，而不是指望那条守卫】
 * 那条守卫报的是「孤儿」，读的人要自己回溯是谁改的；
 * 这里直接把**四个名字**钉住，并说明「顺序不许换」，改名的当天就会红在原地。
 */
describe("运行时 · 字体四件的名字不许被「理顺语序」改掉", () => {
  it("按原名写入，且不按新名写（后者会让 40 处样式退回各自的兜底值）", () => {
    const runtime = typeScriptSource("composables/appearanceThemeRuntime.ts");
    for (const name of ["--ui-font", "--editor-font", "--ui-font-size", "--code-font-size"]) {
      expect(runtime, `${name} 没在运行时被写入`).toContain(`setProperty("${name}"`);
    }
    for (const wrong of ["--font-ui", "--font-editor", "--font-size-ui", "--font-size-code"]) {
      expect(
        runtime,
        `${wrong} 是我自造的别名：全仓没有消费它，而真名那边反而没人写了`
      ).not.toContain(`setProperty("${wrong}"`);
    }
  });

  it("半透明侧栏那一族没被重写时漏掉（漏掉 = 侧栏退回浅色兜底，深色主题下浅底浅字）", () => {
    const runtime = typeScriptSource("composables/appearanceThemeRuntime.ts");
    expect(runtime).toContain('setProperty(\n    "--sidebar-surface"');
    // 这枚 data 属性是 CSS 里 `[data-translucent-sidebar="true"]` 的开关。
    expect(runtime).toContain("root.dataset.translucentSidebar");
    // 窗口标题栏颜色。
    expect(runtime).toContain('meta[name="theme-color"]');
  });
});

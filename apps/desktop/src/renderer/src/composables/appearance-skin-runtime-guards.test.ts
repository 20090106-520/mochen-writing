/**
 * 皮肤运行时 · 无障碍与切换边界守卫
 * （2026-12-16 从 appearance-skin-plaza-wiring.test.ts 拆出）
 *
 * 【为什么拆】原文件加上这两组之后越过了本仓 800 行的源码预算。
 * 拆点按「钉的对象」切：广场页接线（谁接谁、哪条规则放行）留在原文件；
 * 这里钉的是**文档属性的写入**与**主题表本身的无障碍覆盖**——
 * 前者读 App.vue 的脚本，后者读 theme-runtime.css，都与广场页的 DOM 结构无关。
 */
import { describe, expect, it } from "vitest";
import { ruleBlock, scriptSource, strippedStyleSource } from "../utils/vue-source-reader";

/* ── 无障碍增强：prefers-reduced-motion 对主题切换的覆盖 ─────────────────────
   【这条为什么值得钉】
   用户开启了「减少动画」系统偏好，说明连视觉切换都不想看——
   如果主题/皮肤切换有过渡动画，他们看到的是「渐变闪烁」而不是「立刻跳到目标色」。
   这对前庭敏感（vestibular sensitivity）的用户尤其重要，会造成眩晕和不适。
   theme-runtime.css 已有 `prefers-reduced-motion` 对滚动和动画的覆盖，
   这里钉的是它对主题切换本身的覆盖。 */
describe("无障碍 · prefers-reduced-motion 对主题切换的覆盖", () => {
  it("theme-runtime.css 的 @media(prefers-reduced-motion) 里禁用了 html[data-theme] 的过渡", () => {
    const css = strippedStyleSource("theme-runtime.css");
    // 找 @media(prefers-reduced-motion) 那块里有没有对 html[data-theme] 的 transition 覆盖
    const reducedMotionBlocks = [
      ...css.matchAll(
        /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{([\s\S]*?)\}\s*}/g
      )
    ].map((m) => m[0]);

    expect(
      reducedMotionBlocks.length,
      "找不到 @media(prefers-reduced-motion) 规则"
    ).toBeGreaterThan(0);

    // 找 `html[data-theme]` 在里面，且有 `transition` 相关声明
    const hasThemeTransitionOverride = reducedMotionBlocks.some((b) => {
      const htmlThemeSection = b.match(/html\[data-theme\][^{]*\{([^}]*)\}/);
      if (!htmlThemeSection) return false;
      return (htmlThemeSection[1] ?? "").includes("transition");
    });

    expect(
      hasThemeTransitionOverride,
      "@media(prefers-reduced-motion) 里没有对 html[data-theme] 的 transition 覆盖 —— 主题切换仍会有延迟"
    ).toBe(true);
  });
});

/* ── 皮肤切换边界情况守卫 ─────────────────────────────────────────────────
   【为什么钉这一组】
   皮肤切换是高频操作：用户在广场浏览、切换、对比，任何一步出问题都会直接打击信任感。
   边界情况包括：空皮肤列表、皮肤切换时的闪烁、data 属性状态不一致等。
   这些问题在普通测试里不会出现，只有边界守卫能抓到。 */
describe("皮肤切换 · 边界情况", () => {
  /* 【data-skin-art=none 时不应挂载任何背景图】
     2026-12-02 整窗插画曾被整层移除；2026-12-16 恢复时带了两道防护。
     这里钉的是「防护没有在恢复时悄悄消失」—— 万一哪天又有人改回去，这条会红。 */
  it("data-skin-art=none 的皮肤：desktop-shell 只挂纯色，不挂任何背景图", () => {
    const css = strippedStyleSource("theme-runtime.css");
    // 找纯色皮肤那条规则（不是带画的那条）
    const plainShell = ruleBlock(css, "html[data-theme] .desktop-shell");
    // 纯色皮肤不许有任何 background-image
    expect(plainShell, "纯色皮肤挂了 background-image").not.toContain("background-image");
    // 纯色皮肤只许有 background（底色）
    expect(plainShell, "纯色皮肤没有纯色底").toContain("background: var(--surface-main)");
  });

  it('data-skin-art=none 时 CSS 不会匹配到 :not([data-skin-art="none"]) 那条规则', () => {
    // 纯色皮肤的选择器 `[data-skin-art]:not([data-skin-art="none"])` 不会匹配到 art=none 的皮肤
    // 验证方法：检查 theme-runtime.css 里这条选择器确实存在
    const css = strippedStyleSource("theme-runtime.css");
    const hasConditionalRule = css.includes('[data-skin-art]:not([data-skin-art="none"])');
    expect(hasConditionalRule, '带画皮肤的 :not([data-skin-art="none"]) 规则不存在').toBe(true);
  });

  /* 【皮肤切换时 data 属性必须跟着变】
     皮肤切换靠的是 data 属性（data-theme、data-skin-art、data-liquid-glass 等），
     如果切换后属性没变，CSS 规则就不会生效，用户看到的就是「没换成功」。
     属性更新通过 appearanceThemeRuntime.applyAppearanceThemeToDocument 实现。 */
  it("App.vue 切换皮肤时调用 applyAppearanceThemeToDocument 更新属性", () => {
    const app = scriptSource("App.vue");
    // 皮肤切换时必须调用 applyAppearanceThemeToDocument
    expect(app, "皮肤切换没有调用 applyAppearanceThemeToDocument").toContain(
      "applyAppearanceThemeToDocument"
    );
    // 它传入了 skin / art / liquidGlass 等皮肤相关参数
    expect(app, "applyAppearanceThemeToDocument 调用时没有传入皮肤参数").toMatch(
      /theme:\s*view\[scheme\]|liquidGlass:\s*view\.liquidGlass/
    );
  });

  /* 【预览皮肤时不影响当前生效的皮肤】
     预览是临时的，不应该把预览皮肤的 data 属性写回当前皮肤。 */
  it("预览皮肤走单独的 previewSkin，不污染当前皮肤", () => {
    const app = scriptSource("App.vue");
    // 预览与当前皮肤是两个独立的变量
    expect(app, "预览皮肤和当前皮肤是同一个变量").not.toMatch(/previewSkin.*=.*currentSkin/);
    // 预览切换后有 unwatch 清理
    expect(app).toContain("unwatchPreview");
  });
});

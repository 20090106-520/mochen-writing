/**
 * 壁纸层的接线守卫（2026-12-14）。
 *
 * 这一层只做三件事：把那张图垫在**内容之下**、让三栏放出透光的一档、把三个观感数
 * 从偏好刷到 `<html>`。三件事都错得很安静（少一根线，屏幕上看不出来）：
 *  - 忘了 `isolation: isolate` ⇒ 负 z 层落到根上下文里、被壳的纯色背景盖住，
 *    现象是"选了壁纸，什么都没变"；
 *  - 忘了把壁纸层放进 `.desktop-shell` ⇒ 它成了 body 的子元素，绝对定位相对视口，
 *    窗口一缩就跟界面错位；
 *  - 三栏放行名单里混进 `.document-editor` / `.message-markdown` ⇒ 正文压在图上，
 *    字边缘开始抖（2026-12-02 用户已经为插画同族问题判过一次"会不会盖住内容"）。
 *
 * 版式好不好看不在这里断言（那是截图与真机的事）；这里钉的是"接错一根线就红"。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const APP = readFileSync(`${SRC}App.vue`, "utf8");
const PANEL = readFileSync(`${SRC}components/AppearancePanel.vue`, "utf8");
const LAYER = readFileSync(`${SRC}components/WallpaperLayer.vue`, "utf8");
const SETTINGS = readFileSync(`${SRC}components/WallpaperSettings.vue`, "utf8");
const CSS = readFileSync(`${SRC}styles/wallpaper.css`, "utf8");
const STYLES = readFileSync(`${SRC}styles.css`, "utf8");
const STORE = readFileSync(`${SRC}stores/useWallpaperStore.ts`, "utf8");

/** 剥掉注释再判"有没有写这件事"——注释里写着 needle 不等于真做了（与其它守卫同一条规矩）。 */
function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}
const CSS_CODE = stripCssComments(CSS);

describe("壁纸层 · 垫在内容之下", () => {
  it("挂在根组件里，而且是 `.desktop-shell` 的**第一个**子元素", () => {
    expect(APP).toContain('import WallpaperLayer from "./components/WallpaperLayer.vue"');
    const mountAt = APP.indexOf("<WallpaperLayer />");
    expect(mountAt, "根组件里找不到 <WallpaperLayer />").toBeGreaterThan(-1);
    // 第一个子元素：它要排在设置页、三栏、对话框之前。
    // 【为什么先切到 <template> 再比大小】`<SettingsPage v-if=…` 这个串在脚本的注释里也出现过
    // （`findReplaceHasLanding` 那段解释里引了一句），拿整份源码 indexOf 会命中注释，判成"排在后面"。
    const template = APP.slice(APP.indexOf("<template>"));
    // 壳的起始锚点用 `class="desktop-shell"`：那个 div 的属性是分行写的（ref / class / :style 各一行），
    // 拿 `<div class="desktop-shell"` 一整串去找会找不到。
    const shell = template.slice(template.indexOf('class="desktop-shell"'));
    const at = shell.indexOf("<WallpaperLayer />");
    expect(at, "壁纸层不在 .desktop-shell 里").toBeGreaterThan(-1);
    expect(at, "壁纸层被排到了设置页之后").toBeLessThan(shell.indexOf("<SettingsPage v-if"));
    expect(at, "壁纸层被排到了三栏之后").toBeLessThan(shell.indexOf("<LeftSidebar"));
    expect(at, "壁纸层被排到了右栏之后").toBeLessThan(shell.indexOf("<DocumentPane"));
  });

  it("层级走 `--z-under`（负一档），不新造数字", () => {
    const block = /\.wallpaper-layer\s*\{([^}]*)\}/.exec(CSS_CODE)?.[1] ?? "";
    expect(block, "找不到 .wallpaper-layer 规则").not.toBe("");
    expect(block).toContain("z-index: var(--z-under)");
    // 底层不许吃点击：它是底图，不是控件。
    expect(block).toContain("pointer-events: none");
    // 模糊溢出那一圈必须裁掉，否则糊到窗口外的桌面上。
    expect(block).toContain("overflow: hidden");
  });

  it("负 z 层的前提在位：壳上写了 isolation，否则壁纸会被壳的底色盖死", () => {
    expect(CSS_CODE).toMatch(
      /html\[data-wallpaper="on"\]\s+\.desktop-shell\s*\{[^}]*isolation:\s*isolate/
    );
  });

  it("模糊与压暗挂在图片那一层（父层带 filter 会让负 inset 失效）", () => {
    const block = /\.wallpaper-image\s*\{([^}]*)\}/.exec(CSS_CODE)?.[1] ?? "";
    expect(block).not.toBe("");
    expect(block).toContain("filter: blur(var(--wp-blur))");
    expect(block).toContain("brightness(calc(1 - var(--wp-dim)))");
    // 边缘那一圈负出去：blur 会让边缘变半透明，不多铺一圈就露一条底色缝。
    expect(block).toContain("inset: calc(var(--wp-blur) * -2)");
  });
});

describe("壁纸层 · 三栏放行，正文不放", () => {
  it("中栏 / 右栏 / 左栏 / 插件页各有一档半透明", () => {
    for (const selector of [
      ".conversation-pane",
      ".conversation-header",
      ".conversation-scroll",
      ".editor-pane",
      ".extensions-page",
      // 左栏（2026-12-15 真机补）：不加它，壁纸在左侧 285px 里一个像素都看不见。
      ".left-sidebar"
    ]) {
      expect(CSS_CODE, `${selector} 不在壁纸放行名单里`).toContain(selector);
    }
    expect(CSS_CODE).toMatch(/color-mix\(\s*in srgb,\s*var\(--surface-main\) 76%,\s*transparent\)/);
  });

  it("放行规则的特异性够压住基线（[data-theme] 不能省，也不能用 :where 清零）", () => {
    // 基线是 `html[data-theme] .left-sidebar`(0,2,1) 与 `html[data-skin-art]:not(...) .settings-page`(0,3,1)。
    // 写成 `html[data-wallpaper="on"] :where(...)` 只有 (0,1,1)，一条都盖不住——
    // 2026-12-15 真机就是这条：图在 DOM 里、屏幕上的左栏却是一整块实心粉板。
    const line = 'html[data-wallpaper="on"][data-theme]';
    expect(CSS_CODE).toContain(`${line} .left-sidebar`);
    expect(CSS_CODE).toContain(`${line} .settings-page`);
    expect(CSS_CODE).not.toMatch(/html\[data-wallpaper="on"\]\s*:where\(/);
  });

  it("正文阅读区**不**放行：字压在图上会抖，这条与插画皮肤那条同源", () => {
    // 名单里一个都不许出现（注释里可以说，代码里不行——所以判的是剥过注释的那份）。
    expect(CSS_CODE).not.toContain(".document-editor");
    expect(CSS_CODE).not.toContain(".message-markdown");
  });
});

describe("壁纸层 · 变量刷写只有一处", () => {
  it("根组件里只有一个刷写函数，且三条输入（偏好 / 图 / 挂载）都走它", () => {
    expect(APP).toContain('import { applyWallpaperToDocument } from "./utils/wallpaper"');
    expect(APP).toMatch(/function paintWallpaper\(\): void \{/);
    expect(APP).toContain("applyWallpaperToDocument(document.documentElement");
    // 挂载即刷一次 + watch 接住后续变化：**一个作者、两处调用**。
    expect(APP.match(/paintWallpaper\(\);/g)?.length).toBe(1);
    expect(APP).toMatch(/unwatchWallpaper = watch\([\s\S]*?paintWallpaper/);
    expect(APP).toContain("unwatchWallpaper?.()");
  });

  it("启动时就问盘要那张图（异步，回来了 watch 接住）", () => {
    expect(APP).toContain("void wallpaper.hydrate()");
    expect(STORE).toContain("async hydrate()");
    expect(STORE).toContain("api.appearanceLoadWallpaper()");
  });

  it("三道 IPC 都只在 store 里调，组件不直接碰 window.mochen", () => {
    for (const call of [
      "appearancePickWallpaper()",
      "appearanceLoadWallpaper()",
      "appearanceClearWallpaper()"
    ]) {
      expect(STORE, `store 里没有 ${call}`).toContain(`api.${call}`);
    }
    // 组件只与 store 说话：出现 `window.mochen` 就说明绕过了一份状态（两处各存一份图）。
    expect(SETTINGS).not.toContain("window.mochen");
    expect(LAYER).not.toContain("window.mochen");
  });
});

describe("外观页 · 壁纸那一格", () => {
  it("挂在外观页里，且排在恢复默认之前", () => {
    expect(PANEL).toContain('import WallpaperSettings from "./WallpaperSettings.vue"');
    const at = PANEL.indexOf("<WallpaperSettings />");
    expect(at).toBeGreaterThan(-1);
    // 找那张卡片的标题（`<strong>` 里的那句），不找散在脚本注释里的同一个词。
    expect(at).toBeLessThan(PANEL.indexOf("<strong>恢复默认外观</strong>"));
  });

  it("三枚动作按钮齐（选图 / 换一张 / 移除），选图中禁用防连点", () => {
    expect(SETTINGS).toContain('@click="wallpaper.pick()"');
    expect(SETTINGS).toContain('@click="wallpaper.clear()"');
    expect(SETTINGS).toContain(':disabled="picking"');
  });

  it("压暗与模糊各有三档，且都落在 contracts 的区间里", () => {
    expect(SETTINGS).toContain("const DIM_OPTIONS");
    expect(SETTINGS).toContain("const BLUR_OPTIONS");
    // 三档的数值直接写在组件里，和 contracts 的上限（80 / 24）对得上。
    expect(SETTINGS).toMatch(/value: 55/);
    expect(SETTINGS).toMatch(/value: 16/);
  });

  it("关掉 ≠ 删掉这件事说在屏上（否则「我选了图怎么没有」必然被问一次）", () => {
    expect(SETTINGS).toContain("暂时没显示");
    expect(SETTINGS).toContain("显示壁纸");
  });
});

describe("样式表顺序", () => {
  it("壁纸表排在 theme-runtime 之后（同特异性只由先后裁决），且 density 仍是最后一条", () => {
    const wallpaperAt = STYLES.indexOf('@import "./styles/wallpaper.css"');
    const themeAt = STYLES.indexOf('@import "./styles/theme-runtime.css"');
    const densityAt = STYLES.indexOf('@import "./styles/density.css"');
    expect(wallpaperAt).toBeGreaterThan(themeAt);
    expect(wallpaperAt).toBeLessThan(densityAt);
    // 没有别的 @import **声明**排在 density 之后（那条「density 必须是最后一条」的守卫由这里一起守住）。
    // 只认行首的 `@import`：文件后面几段注释里也写着这个词，拿裸 indexOf 会命中注释。
    const imports = [...STYLES.matchAll(/^@import .*$/gm)];
    expect(imports.length).toBeGreaterThan(30);
    const last = imports[imports.length - 1];
    expect(last?.index, "density 后面还有 @import").toBe(densityAt);
  });
});

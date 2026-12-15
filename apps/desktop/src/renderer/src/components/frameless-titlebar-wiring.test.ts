/// <reference types="node" />
/**
 * 无边框窗口接线（去原生标题条，用户裁定）：main 开 titleBarStyle: "hidden" + titleBarOverlay
 * （高度对齐栏头 50px，配色取自外观主题），渲染层栏头既有 drag 区 + 让位 CSS。
 * main/index.ts 是装配文件没有单测，这里按源码契约钉字面量；读法与 typeScriptSource 同一条
 * 剥注释纪律——注释里写着 needle 不等于真做了这件事（vue-source-reader 的路径解析只到
 * renderer/src，这里自行解到 main/）。纯函数本体另有 main/title-bar.test.ts。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ruleBlock,
  scopedStyleSource,
  scriptSource,
  styleSource,
  templateSource,
  vueSource
} from "../utils/vue-source-reader";

const mainSource = readFileSync(
  fileURLToPath(new URL("../../../main/index.ts", import.meta.url)),
  "utf8"
)
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/[^\n]*/g, "");

/** 剥 CSS 注释后压掉全部空白再钉字面量：prettier 怎么折行断言都不脆。 */
const compact = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, "");

/**
 * 顶格锚定的规则正文（vue-source-reader 的 ruleBlock 只认「 selector {」不管行首，
 * `html[data-platform="darwin"] .editor-header` 这类嵌套选择器会抢先匹配到别的块）。
 * 同一条纪律：找不到一律抛错，不静默返回空串。
 */
const topLevelBlock = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (match === null || match[1] === undefined) {
    throw new Error(`样式表里找不到顶格规则 ${selector}`);
  }
  return match[1];
};

describe("main · 无边框窗口开关与 overlay 配色接线", () => {
  it("BrowserWindow 开 titleBarStyle: hidden + titleBarOverlay，高度对齐栏头 50px", () => {
    expect(mainSource).toContain('titleBarStyle: "hidden"');
    expect(mainSource).toContain("titleBarOverlay: {");
    expect(mainSource).toContain("height: 50");
  });

  it("overlay 配色来自主题纯函数，且外观读取在窗口创建之前（坏档退默认值不挡启动）", () => {
    expect(mainSource).toContain("resolveTitleBarOverlayColors(");
    expect(mainSource).toContain("resolveTitleBarPreferDark(");
    expect(mainSource).toContain("createAppearanceStore(");
    expect(mainSource.indexOf("createAppearanceStore(")).toBeLessThan(
      mainSource.indexOf("new BrowserWindow")
    );
  });

  it("主题变化两条通路都刷新 overlay：外观保存（wrapper）与系统深浅切换（nativeTheme updated）", () => {
    expect(mainSource).toContain("const applyTitleBarOverlay = () => {");
    expect(mainSource).toContain('nativeTheme.on("updated", applyTitleBarOverlay);');
    // Linux 没有 setTitleBarOverlay 这个方法，typeof 守卫不许被当冗余删掉。
    expect(mainSource).toContain('typeof win.setTitleBarOverlay !== "function"');
    // wrapper 仍是 appearance-store 同一份真身；保存成功才记 currentAppearance 并刷新。
    expect(mainSource).toContain("read: () => appearanceStore.read()");
    expect(mainSource).toContain("await appearanceStore.save(next);");
    expect(mainSource).toContain("currentAppearance = next;");
  });
});

describe("CSS · 窗控区让位与顶部拖动区（宽度读运行时 --window-controls-width）", () => {
  it("editor-header 常驻最右列：右侧让出窗控区；drag 与按钮 no-drag 既有接线不回退", () => {
    const header = compact(topLevelBlock(styleSource("editor-pane.css"), ".editor-header"));
    // Electron 不提供 window-controls-overlay，env(titlebar-area-*) 落 fallback（实测只剩 9px），
    // 栏头动作区会压进 —□×。宽度改由 App.vue 运行时写到 --window-controls-width。
    expect(header).toContain("padding-right:calc(9px+var(--window-controls-width,0px))");
    expect(header).toContain("-webkit-app-region:drag");
    expect(styleSource("editor-pane.css")).toContain(".editor-header button");
  });

  it("右编辑栏收起时对话栏成为最右列：conversation-header 补同款让位", () => {
    const header = compact(
      topLevelBlock(
        styleSource("conversation-pane.css"),
        ".is-right-collapsed .conversation-header"
      )
    );
    expect(header).toContain("padding-right:calc(10px+var(--window-controls-width,0px))");
  });

  it("窗控宽度由 App.vue 运行时写变量：Windows 137px，其它平台 0（不能信 env 的 fallback）", () => {
    const app = scriptSource("App.vue");
    expect(app).toContain("document.documentElement.style.setProperty(");
    expect(app).toContain('"--window-controls-width"');
    expect(app).toContain('/Windows/i.test(navigator.userAgent) ? "137px" : "0px"');
  });

  it("对话栏头的让位要压过 surface-polish 的 padding 简写（真机上被重置回 10px 的回归点）", () => {
    // workspace-surface-polish.css 用 `html[data-theme] ... .conversation-header { padding: ... }`
    // 把 padding-right 整片重置。特异性不够的让位规则一律输给它——2026-12-06 真机实测
    // computed padding-right 仍是 10px，＋ 新建对话正好落在最小化按钮下面。
    const css = styleSource("workspace-surface-polish.css");
    // 折叠空白再比：prettier 会把这条长选择器折成多行，逐字子串会随格式化误报（规则本身没变）。
    expect(css.replace(/\s+/g, " ")).toContain(
      "html[data-theme] .desktop-shell.is-right-collapsed .conversation-pane:not(.is-welcome) .conversation-header"
    );
    expect(css).toContain("padding-right: calc(10px + var(--window-controls-width, 0px));");
    // 窗控让位吃掉 137px 后，标签要在更宽的一档就退场，否则 321–480 这一档会再次溢出。
    const paneCss = styleSource("conversation-pane.css");
    expect(paneCss).toContain("@container conversation (max-width: 480px)");
    expect(paneCss).toContain(".is-right-collapsed .header-text-button-label");
  });

  it("右栏收起时右缘有一枚可见的展开钮（2026-12-06 用户：关了没按钮）", () => {
    // 用户原话：「依旧是关了，没法打开，你没有做一个按钮」。
    // 这枚与左缘同族：同一个 PaneEdgeToggle、同一套 icon-button 观感，只是贴右边。
    // 头部那一枚已撤（它和 —□× 抢位置），这是右栏收起后唯一的可见出口。
    expect(scriptSource("components/PaneEdgeToggle.vue")).toContain('side?: "left" | "right"');
    expect(templateSource("components/PaneEdgeToggle.vue")).toContain("panel-right");
    const app = templateSource("App.vue");
    expect(app).toContain('side="right"');
    expect(app).toContain("rightCollapsed && centerView === 'chat'");
    const shell = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    const right = ruleBlock(shell, ".pane-edge-toggle.is-right");
    expect(right).toContain("left: auto;");
    expect(right).toContain("right: 0;");
  });

  it("设置页盖过整个窗口：大标题这片空白是拖动区；左栏品牌行 drag 不回退", () => {
    const title = compact(topLevelBlock(styleSource("settings-page.css"), ".settings-title"));
    expect(title).toContain("-webkit-app-region:drag");
    const brand = compact(topLevelBlock(styleSource("left-nav.css"), ".sidebar-brand-row"));
    expect(brand).toContain("-webkit-app-region:drag");
  });
});

/**
 * 【2026-10-22 窄窗走查】右贴边、全高的抽屉（笔记 / 写作目标 / 故事大脑）头部 12px 内边距
 * + 28px 的关闭钮，整枚落在窗控叠加区（titleBarOverlay，高 50px、宽约 138px）底下：
 * 系统按钮画在页面之上 ⇒ 屏上看不见、点下去命中的是「最小化 / 关闭窗口」。
 * 让位口径与右栏栏头（.editor-header）同一条，三处都钉在这里，免得下一份抽屉再漏一次。
 */
describe("CSS · 右贴边全高抽屉的头部给窗控区让位", () => {
  it.each([
    ["components/NotesPanel.vue", ".notes-header"],
    ["components/WritingGoalPanel.vue", ".goal-header"],
    ["components/story-bible-panel.css", ".bible-header"]
  ])("%s 的 %s 带 env(titlebar-area-*) 相消式让位", (file, selector) => {
    const source = file.endsWith(".css") ? vueSource(file) : scopedStyleSource(file);
    const block = compact(ruleBlock(source, selector));
    expect(block).toContain("padding-right:calc(16px+var(--window-controls-width,0px))");
  });
});

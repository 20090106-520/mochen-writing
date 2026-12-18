import { describe, expect, it } from "vitest";
import {
  ruleBlock,
  scopedStyleSource,
  strippedStyleSource,
  templateSource
} from "../utils/vue-source-reader";

/**
 * 创作辅助七扇面板的共用外框与高度契约（2026-12-18）。
 *
 * 原先七个面板各写一套头部、按钮、空态，同一组工具点开像七个产品；
 * 2026-12-18 改版收进 styles/assistant-panels.css 一套壳。
 * 这里钉两件最容易在后续改动里散掉的事：
 * ① 每一扇都真的挂了壳类（不许哪一扇又长回自己的一套）；
 * ② 内容少的面板按内容收缩，不写死整屏高度——写死高度会在空态 / 两三条数据时
 *    在页脚上方留一大块几百像素的空白（改版前 793px 高、内容只有 400px）。
 */
const SHELL_CLASSES = [
  "assist-overlay",
  "assist-panel",
  "assist-head",
  "assist-head-main",
  "assist-titles",
  "assist-close",
  "assist-glyph"
] as const;

/** 七扇面板：组件文件、各自的根面板类（写在组件自己的样式表里）。 */
const PANELS = [
  ["components/SceneCardPanel.vue", ".scene-panel"],
  ["components/InspirationCardPanel.vue", ".insp-panel"],
  ["components/PrewritePanel.vue", ".prewrite-panel"],
  ["components/WorkflowPanel.vue", ".workflow-panel"],
  ["components/CritiquePanel.vue", ".critique-panel"],
  ["components/SettingMemoryPanel.vue", ".setting-memory-panel"],
  ["components/FreeModelPanel.vue", ".free-model-panel.assist-panel"]
] as const;

/** 可能只有两三条数据的面板：必须跟着内容收缩（免费模型开着时是整页插件画面，另算）。 */
const CONTENT_SIZED = PANELS.filter(
  ([, selector]) => selector !== ".free-model-panel.assist-panel"
);

/** 改版前写死 `height: min(88vh, …)` 的五扇：现在要自己声明 min/max-height（prewrite 本来就按内容撑开）。 */
const NEEDS_BOUNDS = CONTENT_SIZED.filter(([, selector]) => !selector.includes("prewrite"));

const shell = strippedStyleSource("assistant-panels.css");

describe("创作辅助共用壳", () => {
  it("壳表里画了外框、遮罩、头部与关闭键", () => {
    expect(ruleBlock(shell, ".assist-overlay")).toContain("position: fixed");
    expect(ruleBlock(shell, ".assist-overlay")).toContain("backdrop-filter");
    expect(ruleBlock(shell, ".assist-panel")).toContain("max-height");
    expect(ruleBlock(shell, ".assist-panel")).toContain("border-radius: var(--radius-panel)");
    expect(ruleBlock(shell, ".assist-head")).toContain("border-bottom");
    expect(ruleBlock(shell, ".assist-close")).toContain("padding: 0");
  });

  it.each(PANELS)("%s 挂上了共用壳类", (component) => {
    const tpl = templateSource(component);
    for (const cls of SHELL_CLASSES) {
      expect(tpl, `${component} 漏了 .${cls}`).toContain(cls);
    }
  });

  it.each(NEEDS_BOUNDS)(
    "%s 的根面板用 min/max-height 限定，不写死 height",
    (component, selector) => {
      const block = ruleBlock(scopedStyleSource(component), selector);
      expect(block, `${component} 没有 min-height，内容少时会缩成一条`).toMatch(/min-height\s*:/);
      expect(block, `${component} 没有 max-height，内容多时不受视口约束`).toMatch(/max-height\s*:/);
      expect(block, `${component} 写死了 height——短内容会在页脚上方留一大块空白`).not.toMatch(
        /(^|[\s;])height\s*:/
      );
    }
  );

  it.each(CONTENT_SIZED)("%s 的根面板不写死 height（内容多高就多高）", (component, selector) => {
    const block = ruleBlock(scopedStyleSource(component), selector);
    expect(block, `${component} 写死了 height——短内容会在页脚上方留一大块空白`).not.toMatch(
      /(^|[\s;])height\s*:/
    );
  });

  it("灵感卡：分类行重置钮叫「全部分类」，不与上方类型页签的「全部」撞名", () => {
    const tpl = templateSource("components/InspirationCardPanel.vue");
    expect(tpl).toContain("全部分类");
    expect(tpl, "模板里仍有独立的「全部」文本节点，两行筛选看着像重复了一枚钮").not.toMatch(
      />\s*全部\s*</
    );
  });
});

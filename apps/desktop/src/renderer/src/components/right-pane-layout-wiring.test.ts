/// <reference types="node" />
/**
 * 右栏摆放回归（2026-12-18）：14 寸 1440×902、右栏默认 400px 真机读数里撞出的三处重叠。
 *
 * ① 工具行固定 32px 轨道：五个格式钮 + 分隔线 + 排版键在 400px 栏里宽出 1px，typeset 折到第二行，
 *    而 `.editor-pane` 只给它 32px，`align-items: center` 把两行高的按钮上下各溢出 13px——
 *    上面压住「编辑 / 分栏 / 预览」那一排、下面压住「本章参考」。
 * ② 页脚四格读数（正文字数 / 阅读时长 / 目标 / 腔调）在 400px 栏里总宽 327 > 可用 239，
 *    最后一枚腔调胶囊被压成 19px，只剩半个「腔」字，紧贴「听稿」钮。
 * ③ 页签行五枚文字钮占 296px，当前文稿页签只剩 42px（拖到下限 320px 时归零）。
 *
 * 修法都只动「摆法」：轨道改 `minmax(32px, auto)` + 工具行可折行；页脚按栏宽两档让位
 * （先退阅读时长，更窄退腔调）；页签行按栏宽把辅助钮收成图标（保留 aria-label / title）。
 */
import { describe, expect, it } from "vitest";
import { ruleBlock, styleSource, templateSource, vueSource } from "../utils/vue-source-reader";

const CSS = styleSource("editor-pane.css");
const PANE = "components/DocumentPane.vue";
const TOP = "components/EditorTopControls.vue";

describe("右栏工具行 · 折行不再压住上下两行", () => {
  it("工具行所在轨道改成 minmax(32px, auto)，四份非作品资料态行模板同步", () => {
    expect(ruleBlock(CSS, ".editor-pane")).toContain(
      "grid-template-rows: 44px 34px minmax(32px, auto) auto auto minmax(0, 1fr) 36px;"
    );
    // 浏览态无页签的两条也同样是可长高的工具行
    expect(CSS).not.toContain("grid-template-rows: 44px 34px 32px auto auto minmax(0, 1fr) 36px;");
    expect(CSS).not.toContain("grid-template-rows: 44px 0 32px auto auto minmax(0, 1fr) 36px;");
    expect(CSS.match(/minmax\(32px, auto\) auto auto minmax\(0, 1fr\) 36px/g)?.length).toBe(4);
  });

  it("工具行自己允许折行；分隔线收 1px，400px 栏里仍是一行排下（不必靠折行）", () => {
    const toolbar = ruleBlock(CSS, ".editor-toolbar");
    expect(toolbar).toContain("flex-wrap: wrap");
    expect(ruleBlock(CSS, ".toolbar-separator")).toContain("margin: 0 3px");
  });
});

describe("页脚读数 · 按栏宽两档让位，不把腔调压成半个字", () => {
  it("页脚是查询容器；42.7em 以下先退阅读时长并收紧间距与目标输入框", () => {
    expect(CSS).toMatch(/\.editor-footer\s*\{[^}]*container:\s*editor-footer \/ inline-size/);
    expect(CSS).toContain("@container editor-footer (max-width: 42.7em)");
    expect(CSS).toMatch(
      /@container editor-footer \(max-width: 42\.7em\) \{[\s\S]*?\.reading-time\s*\{[^}]*display:\s*none/
    );
    expect(CSS).toMatch(
      /@container editor-footer \(max-width: 42\.7em\) \{[\s\S]*?\.editor-footer-meta\s*\{[^}]*gap:\s*6px/
    );
    // 紧凑档的输入框宽度覆盖必须排在基础规则之后，否则压不过 4.2em
    const baseAt = CSS.indexOf("width: 4.2em");
    const compactAt = CSS.lastIndexOf("width: 3.4em");
    expect(baseAt).toBeGreaterThan(0);
    expect(compactAt).toBeGreaterThan(baseAt);
  });

  it("34em 以下再把腔调读数整格收起，宽度让给正文读数与目标", () => {
    // em 取页脚自己的字号：14px 档是 374px，16px 档自动涨到 427px——
    // 真机 16px 字号下 400px 栏里胶囊要 122px 却只剩 88px，写死 px 就会截成半枚字。
    expect(CSS).toContain("@container editor-footer (max-width: 34em)");
    expect(CSS).toMatch(
      /@container editor-footer \(max-width: 34em\) \{[\s\S]*?\.style-chips\s*\{[^}]*display:\s*none/
    );
  });
});

describe("页签行 · 窄栏把辅助钮收成图标，宽度还给当前文稿页签", () => {
  it("页签行本身是查询容器；两档都在 445px 收「沉浸 / 定位」与「编辑 / 分栏 / 预览」的文字", () => {
    expect(ruleBlock(CSS, ".editor-pane > .editor-tab-row")).toContain(
      "container: editor-tab-row / inline-size"
    );
    // 两档同为 445px：默认 400px 栏（容器 384.7px）里三块自然宽约 416px，
    // 第二档若还留在 340px 就不命中，两个文稿页签会被 flex 压到横滚。
    expect(CSS.match(/@container editor-tab-row \(max-width: 445px\) \{/g)?.length).toBe(2);
    expect(CSS).toMatch(
      /@container editor-tab-row \(max-width: 445px\) \{[\s\S]*?\.editor-top-label\s*\{[^}]*display:\s*none/
    );
    expect(CSS).toMatch(
      /@container editor-tab-row \(max-width: 445px\) \{[\s\S]*?\.editor-view-label\s*\{[^}]*display:\s*none/
    );
    expect(CSS).not.toMatch(/@container editor-tab-row \(max-width: 340px\)/);
  });

  it("文字包进可隐藏的 span，按钮另有无障碍名（图标态仍读得出是什么）", () => {
    const top = templateSource(TOP);
    expect(top).toContain('<span class="editor-top-label">沉浸</span>');
    expect(top).toContain('<span class="editor-top-label">定位</span>');
    expect(top).toContain('aria-label="沉浸模式"');
    expect(top).toContain('aria-label="本章定位"');

    const pane = templateSource(PANE);
    for (const label of ["编辑", "分栏", "预览"]) {
      expect(pane).toContain(`<span class="editor-view-label">${label}</span>`);
      expect(pane).toContain(`aria-label="${label}"`);
      // 340px 以下三个视图钮只剩图标：没有 title 的话鼠标用户认不出哪枚是哪枚。
      expect(pane).toContain(`title="${label}"`);
    }
  });

  it("样式仍住 styles/ 下，DocumentPane 组件里不写 <style>（只留可隐藏的字样节点）", () => {
    expect(vueSource(PANE)).not.toContain("<style");
  });
});

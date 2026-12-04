/**
 * 写作页 · 正文预览（2026-12-03）。
 *
 * 【病灶】行距 / 字号 / 列宽改完要「回正文才看得到」，设置页里零反馈，
 * 用户只能来回切两次才知道 1.75 与 1.95 差在哪。
 *
 * 【判据】预览必须读**正文那一组变量名**、值来自同一份档位 ref——
 * 否则「预览好看、正文另一回事」，就是两份排版（铁律 6）。
 * 本仓 .vue 零类型检查，所以接线读源码钉；数值兜底读样式表，不在测试里抄一遍。
 */
import { describe, expect, it } from "vitest";
import { ruleBlock, scriptSource, styleSource, templateSource } from "../utils/vue-source-reader";

const PANEL = "components/WritingPanel.vue";
const VIEW = "settings-page.css";

describe("WritingPanel · 正文预览跟真正文同一组变量", () => {
  it("样例的三格变量从当前档位 ref 来，不是写死的一份样例排版", () => {
    const script = scriptSource(PANEL);
    expect(script).toContain('"--editor-leading": String(currentLeading.value)');
    expect(script).toContain('"--editor-font-size": `${currentSize.value}px`');
    expect(script).toContain('"--editor-measure": String(currentMeasure.value)');
    expect(templateSource(PANEL)).toContain(':style="previewVars"');
    expect(templateSource(PANEL)).toContain("writing-preview-prose");
  });

  it("预览头的读数是同一档位表的标签，不另写一张中文档位表", () => {
    const script = scriptSource(PANEL);
    expect(script).toContain(
      "measureOptions.find((option) => option.value === currentMeasure.value)"
    );
    // 反向：模板里不许出现档位字面量（那一组已有守卫，这里只钉预览自己那一行）。
    const markup = templateSource(PANEL);
    expect(markup).not.toContain("行距 1.75");
  });

  it("样式表里样例吃 var 兜底：与正文样式表同一组兜底值", () => {
    const css = styleSource(VIEW);
    const rule = ruleBlock(css, ".writing-preview-prose");
    expect(rule).toContain("line-height: var(--editor-leading, 1.95)");
    expect(rule).toContain("font-size: var(--editor-font-size, 1.07143rem)");
    expect(rule).toContain("max-width: var(--editor-measure, none)");
    expect(rule).toContain("font-family: var(--editor-font)");
  });

  it("粘在内容区顶部：滚到字号 / 列宽那两节时样例还看得见，且底是不透明的卡片色", () => {
    const css = styleSource(VIEW);
    expect(ruleBlock(css, ".writing-preview-card")).toContain("position: sticky");
    expect(ruleBlock(css, ".writing-preview-card")).toContain("background: var(--surface-card)");
  });
});

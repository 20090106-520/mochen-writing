/// <reference types="node" />
/**
 * 「已处理 X秒」状态行的接线守卫。
 * 判据的单测在 utils/turn-elapsed.test.ts；这里钉的是单测钉不到的事：
 * ① 判据真的被接上了（组件 import + computed）；② 模板把它摆在 user 块之后、且不重复拼文案。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, styleSource, templateSource } from "../utils/vue-source-reader";

const SCRIPT = scriptSource("components/AgentTimeline.vue");
const TPL = templateSource("components/AgentTimeline.vue");
const CSS = styleSource("agent-pane.css");

describe("已处理耗时状态行", () => {
  it("判据接上了：组件 import 并算了表，不在模板里另写一份", () => {
    expect(SCRIPT).toContain("buildTurnElapsed");
    expect(SCRIPT).toContain("const turnElapsed = computed");
    expect(SCRIPT).toContain("const renderBlocks = computed");
    expect(TPL).toContain('v-for="block in renderBlocks"');
  });

  it("文案只来自纯函数的 label，模板不许自己拼「已处理」", () => {
    expect(SCRIPT).toContain("label: elapsed.label");
    expect(TPL).toContain("{{ block.label }}");
    expect(TPL).not.toContain("已处理 ");
    expect(TPL).toContain("处理完成");
  });

  it("位置：注入成独立 elapsed 块（user 块之后），不塞进被 flex-end 推右的 user 块", () => {
    expect(SCRIPT).toContain('kind: "elapsed"');
    // 注入点在 user 块分支里：out.push 之后紧跟 elapsed。
    const injected = SCRIPT.match(/if \(block\.kind === "user"\)[\s\S]{0,220}kind: "elapsed"/);
    expect(injected, "耗时块没在 user 块后注入").not.toBeNull();
    // 模板里 elapsed 是 v-else-if 分支，且在兜底 message(v-else) 之前。
    const elapsed = TPL.indexOf("block.kind === 'elapsed'");
    const fallback = TPL.indexOf('<div v-else class="message-line"');
    expect(elapsed).toBeGreaterThan(-1);
    expect(elapsed).toBeLessThan(fallback);
  });

  it("样式落位：淡字 + 发丝横线，顶格，不吃点击", () => {
    const block = CSS.match(/\.turn-elapsed-status\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(block).toContain("border-bottom: 1px solid var(--line-soft)");
    const base = CSS.match(/\.turn-elapsed\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(base).toContain("color: var(--text-faint)");
  });
});

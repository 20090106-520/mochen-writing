import { describe, expect, it } from "vitest";
import {
  scriptSource,
  styleSource,
  templateSource,
  typeScriptSource
} from "../utils/vue-source-reader";

/**
 * 黄金三章诊断面板的接线契约（2026-12-16）。
 *
 * 判定真身在 contracts/golden-three（单测在 packages/contracts/test/golden-three.test.ts），
 * 读数文案在 utils/golden-three-readout（单测在同名 .test.ts）。本文件只钉「接没接上」。
 */
const paneScript = scriptSource("components/DocumentPane.vue");
const paneTpl = templateSource("components/DocumentPane.vue");
const panelScript = scriptSource("components/GoldenThreePanel.vue");
const panelTpl = templateSource("components/GoldenThreePanel.vue");
const storeSrc = typeScriptSource("stores/useGoldenThreeStore.ts");
const reviewTools = typeScriptSource("utils/review-tools.ts");
const css = styleSource("review.css");

describe("入口与挂载", () => {
  it("「审稿」下拉里有黄金三章这一项", () => {
    expect(reviewTools).toContain('id: "golden3"');
    expect(reviewTools).toContain('label: "黄金三章"');
    expect(reviewTools).toContain('icon: "book"');
  });

  it("组件真的 import 了，并挂在 DocumentPane 的稳定锚点下", () => {
    expect(paneScript).toContain('import GoldenThreePanel from "./GoldenThreePanel.vue";');
    expect(paneScript).toContain("const golden = useGoldenThreeStore();");
    expect(paneScript).toContain('else if (id === "golden3")');
    expect(paneScript).toContain("golden.close();");
    expect(paneTpl).toContain("<GoldenThreePanel");
    expect(paneTpl).toContain(':anchor="reviewMenuAnchor"');
    expect(paneTpl).toContain('@close="golden.close()"');
  });
});

describe("读盘与计算", () => {
  it("读前几章正文、剥掉 frontmatter，再交给契约的 goldenThreeOf", () => {
    expect(storeSrc).toContain("GOLDEN_THREE_DEFAULT_COUNT");
    expect(storeSrc).toContain('doc.kind === "chapter"');
    expect(storeSrc).toContain("window.mochen.readDoc(doc.relPath)");
    expect(storeSrc).toContain("splitFrontmatter(raw).body");
    expect(storeSrc).toContain("goldenThreeOf(inputs)");
    expect(storeSrc).toContain("Promise.allSettled");
  });

  it("读不到 / 空章不冒充没问题：单独记数并在 notice 里说", () => {
    expect(storeSrc).toContain("没读出来，未计入");
    expect(storeSrc).toContain("是空的，未计入");
    expect(storeSrc).not.toContain("window.mochen.writeDoc");
  });

  it("面板不自己调 readDoc：读盘只在 store 那一处", () => {
    expect(panelScript).not.toContain("window.mochen.readDoc");
    expect(panelScript).toContain("useGoldenThreeStore");
  });
});

describe("诚实边界", () => {
  it("界面明写「不是终判」和「主角亮相规则层不判」", () => {
    expect(panelTpl).toContain("不是终判");
    expect(panelTpl).toContain("主角亮相");
    expect(panelTpl).toContain("规则层不判");
  });

  it("盲区清单真的渲染出来，不是 import 了扔一边", () => {
    expect(panelScript).toContain("GOLDEN_THREE_BLIND_SPOTS");
    expect(panelTpl).toContain('v-for="line in GOLDEN_THREE_BLIND_SPOTS"');
    expect(panelTpl).toContain("GOLDEN_THREE_BLIND_NOTE");
  });

  it("空正文给的是空态说明，不是一堆零分", () => {
    expect(panelTpl).toContain("没什么可诊断的");
  });
});

describe("交给 AI 那一步", () => {
  it("走 prefillComposer 且不自动发送", () => {
    expect(panelScript).toContain("agent.prefillComposer(");
    expect(panelScript).not.toContain("agent.send(");
  });

  it("没打开文稿时不预填", () => {
    expect(panelScript).toContain(
      "if (book.activeDocTab === null || report.value === null) return;"
    );
  });
});

describe("样式", () => {
  it("浮层走 popover 层、主操作在滚动区外", () => {
    expect(css).toMatch(/\.golden-three\s*\{[^}]*z-index:\s*var\(--z-popover\)/);
    expect(css).toMatch(/\.golden-three-body\s*\{[^}]*overflow-y:\s*auto/);
    const bodyEnd = panelTpl.indexOf("</div>", panelTpl.indexOf('class="golden-three-body"'));
    const handAt = panelTpl.indexOf('class="golden-three-hand"');
    expect(bodyEnd).toBeGreaterThan(0);
    expect(handAt).toBeGreaterThan(bodyEnd);
  });
});

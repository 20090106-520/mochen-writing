/**
 * 听稿接线形状（2026-11-26）。本仓 `.vue` 不进类型程序、零 jsdom：
 * 状态机在 composables/useReadAloud.test.ts 里逐条验过，这里只钉「真的挂上去了」。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, vueSource } from "../utils/vue-source-reader";

describe("DocumentPane · 听稿入口", () => {
  const paneScript = scriptSource("components/DocumentPane.vue");
  const paneTemplate = templateSource("components/DocumentPane.vue");

  it("只挂一处，且吃的是剥过围栏的正文（不是含 frontmatter 的 draft）", () => {
    expect(paneTemplate.match(/<ReadingVoice\b/g)?.length).toBe(1);
    expect(paneTemplate).toContain(':text="prose"');
    expect(paneTemplate).not.toContain(':text="book.draft"');
    expect(paneScript).toContain('from "./ReadingVoice.vue"');
  });

  it("只对文稿态开放：浏览 / 作品资料 / 没开文稿都禁用", () => {
    expect(paneTemplate).toContain(":disabled=\"mode !== 'manuscript' || !book.activeDocTab\"");
  });
});

describe("ReadingVoice · 播放器与朗读引擎", () => {
  const source = vueSource("components/ReadingVoice.vue");
  const markup = templateSource("components/ReadingVoice.vue");

  it("朗读状态机只从 composable 进口，组件里不直接摸 speechSynthesis", () => {
    expect(source).toContain("useReadAloud({ text: () => props.text })");
    expect(source).not.toContain("speechSynthesis");
    expect(source).not.toContain("SpeechSynthesisUtterance");
  });

  it("面板是 Teleport 到 body 的 dialog，逐句行可点、当前句带 data-current", () => {
    expect(markup).toContain('<Teleport v-if="open && anchor" to="body">');
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('@click="jump(at)"');
    expect(markup).toContain(":data-current=\"at === index ? 'true' : undefined\"");
    expect(markup).toContain("read-aloud-line");
  });

  it("主播放键三态：只有播放中显示暂停字形", () => {
    expect(markup).toContain(":name=\"state === 'playing' ? 'pause' : 'play'\"");
    expect(markup).toContain(":aria-label=\"state === 'playing' ? '暂停朗读' : '开始朗读'\"");
  });

  it("语速是表驱动胶囊，不写死四颗按钮", () => {
    expect(markup).toContain('v-for="one in rates"');
    expect(markup).toContain('@click="setRate(one)"');
    expect(markup).toContain("{{ one }}×");
  });

  it("关面板与卸载都会停声：dismiss 调 stop，onBeforeUnmount 调 dispose", () => {
    const dismiss = /function dismiss\(\)[\s\S]*?\n\}/.exec(source)?.[0] ?? "";
    expect(dismiss).toContain("stop()");
    expect(dismiss).toContain("open.value = false");
    expect(source).toContain("onBeforeUnmount(dispose)");
  });
});

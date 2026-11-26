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

  it("把文稿身份递给播放器：同一本书的两章各有各的上次位置", () => {
    expect(paneTemplate).toContain(":book-root=\"book.rootPath ?? ''\"");
    expect(paneTemplate).toContain(":rel-path=\"book.activeDocTab ?? ''\"");
  });

  it("只对文稿态开放：浏览 / 作品资料 / 没开文稿都禁用", () => {
    expect(paneTemplate).toContain(":disabled=\"mode !== 'manuscript' || !book.activeDocTab\"");
  });
});

describe("ReadingVoice · 播放器与朗读引擎", () => {
  const source = vueSource("components/ReadingVoice.vue");
  const markup = templateSource("components/ReadingVoice.vue");

  it("朗读状态机只从 composable 进口，组件里不直接摸 speechSynthesis", () => {
    expect(source).toContain("text: () => props.text");
    expect(source).toContain("useReadAloud(");
    expect(source).not.toContain("speechSynthesis");
    expect(source).not.toContain("SpeechSynthesisUtterance");
  });

  it("打开面板先找回上次那句；关面板前把当前位置写回", () => {
    expect(source).toContain("loadRemembered()");
    expect(source).toContain("resolveReadAloudSpot");
    expect(source).toContain("saveReadAloudSpot");
    const dismiss = /function dismiss\(\)[\s\S]*?\n\}/.exec(source)?.[0] ?? "";
    expect(dismiss).toContain("rememberNow()");
    expect(dismiss).toContain("stop()");
    expect(dismiss).toContain("open.value = false");
  });

  it("语速跟着记忆走：初始档从存储来，换档就写回", () => {
    expect(source).toContain("initialRate: loadReadAloudMemory(storage).rate");
    expect(source).toContain("saveReadAloudRate(storage, one)");
  });

  it("真接上了才提示上一次读到第几句", () => {
    expect(markup).toContain('class="read-aloud-resume"');
    expect(markup).toContain("上次读到第 {{ resumeAt + 1 }} / {{ total }} 句");
    expect(markup).toContain("state === 'idle' && !finished");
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

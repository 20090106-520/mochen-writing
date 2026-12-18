import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  countNeedle,
  ruleBlock,
  scriptSource,
  styleSource,
  templateSource
} from "../utils/vue-source-reader";

/**
 * 「本章参考」的接线契约（2026-11-09 W-03）。
 *
 * 本仓零 jsdom / 零 @vue/test-utils，`.vue` 不进类型程序；漏一个 import 只有运行时才炸。
 * 这里只钉四件事：
 * ① 右栏只挂一处，位置在视图切换条之后、正文之前；
 * ② 数据只走既有只读通道——`book.docs` / `readDoc` / `loadForeshadows`，没有一条写盘或模型调用；
 * ③ 换章先清空旧结果，不把上一章的摘要留在新标题底下；
 * ④ 新增的样式表接上了，布局行号与既有面板的守卫同步更新。
 */

const paneScript = scriptSource("components/DocumentPane.vue");
const paneTpl = templateSource("components/DocumentPane.vue");
const briefScript = scriptSource("components/ChapterReference.vue");
const briefTpl = templateSource("components/ChapterReference.vue");
const briefCss = styleSource("chapter-reference.css");
const editorCss = styleSource("editor-pane.css");
const stylesCss = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("入口与位置", () => {
  it("右栏只有一处挂载，且排在视图切换条之后、正文之前", () => {
    expect(paneTpl.match(/<ChapterReference\b/g)?.length).toBe(1);
    expect(paneScript).toContain('import ChapterReference from "./ChapterReference.vue";');
    const switchAt = paneTpl.indexOf('class="editor-view-switch"');
    const briefAt = paneTpl.indexOf("<ChapterReference />");
    const documentAt = paneTpl.indexOf('class="editor-document"');
    expect(switchAt).toBeGreaterThan(-1);
    expect(briefAt).toBeGreaterThan(switchAt);
    expect(documentAt).toBeGreaterThan(briefAt);
  });

  it("新栏占 editor-pane 第 5 行；文档与页脚行号同步后移", () => {
    expect(ruleBlock(editorCss, ".editor-pane > .chapter-brief")).toContain("grid-row: 5;");
    expect(ruleBlock(editorCss, ".editor-pane > .editor-document")).toContain("grid-row: 6;");
    expect(ruleBlock(editorCss, ".editor-pane > .editor-footer")).toContain("grid-row: 7;");
  });

  it("只在文稿态显示；没书不摆这条带子", () => {
    expect(briefScript).toContain('book.rightPaneMode === "manuscript"');
    expect(briefScript).toContain("book.meta !== null");
    expect(briefTpl).toContain('v-if="visible"');
  });
});

describe("只读：数据全走既有通道，没有写盘与模型调用", () => {
  it("章纲走 book.docs + readDoc，解析交给 contracts", () => {
    expect(briefScript).toContain("lookupChapterOutline(book.docs, title");
    expect(briefScript).toContain("window.mochen.readDoc(relPath)");
    expect(briefScript).not.toContain("parseVolumeOutline(");
  });

  it("人物只从 character 类条目取名字，不读卡正文", () => {
    expect(briefScript).toContain('doc.kind === "character"');
    expect(briefScript).toContain("mentionedCharacters(characterCards.value");
  });

  it("伏笔只读既有台账 action，不另开读取通道", () => {
    expect(briefScript).toContain("book.loadForeshadows()");
    expect(briefScript).toContain("book.foreshadowRows");
    expect(briefScript).not.toContain("readForeshadowRaws");
  });

  it("没有写盘 / 模型调用", () => {
    for (const forbidden of [
      "writeDoc",
      "createDoc",
      "deleteDoc",
      "saveActive",
      "invoke(",
      "sendPrompt",
      "useAgentStore"
    ]) {
      expect(countNeedle(forbidden, briefScript)).toBe(0);
    }
  });
});

describe("本章只认当前打开的那一篇", () => {
  it("换章先清空旧结果，并用令牌挡住迟到的回包", () => {
    expect(briefScript).toContain('lookup.value = { kind: "none" };');
    expect(briefScript).toContain("const token = ++reloadToken;");
    expect(briefScript).toContain("if (token !== reloadToken) return;");
  });

  it("没打开文稿时显示空态，不显示上一章的内容", () => {
    expect(briefTpl).toContain('v-if="activeDoc === null"');
    expect(briefTpl).toContain("{{ NO_DOC_TEXT }}");
    expect(briefTpl).toContain('v-else-if="chapterDoc === null"');
    expect(briefTpl).toContain('notChapterText(activeDoc?.title ?? "")');
  });
});

describe("样式与文案", () => {
  it("样式表接上了，类名有真规则", () => {
    expect(stylesCss).toContain('@import "./styles/chapter-reference.css";');
    expect(ruleBlock(briefCss, ".chapter-brief")).not.toBe("");
    expect(ruleBlock(briefCss, ".chapter-brief-body")).not.toBe("");
    expect(ruleBlock(briefCss, ".chapter-brief-empty")).not.toBe("");
  });

  it("三项的中文标签都在模板里，没有散落的第二份判定", () => {
    expect(briefTpl).toContain("本章章纲摘要");
    expect(briefTpl).toContain("出场人物");
    expect(briefTpl).toContain("待回收伏笔");
  });
});

/**
 * 上一章收尾（2026-12-14）。
 *
 * 这一格补的是「落笔第一句要接什么」——原来五块都是本章 / 台账的视角。
 * 判据只有三条：只读**紧邻**的上一章、切句复用 utils 那一份、五种落点各自说人话。
 */
describe("上一章收尾", () => {
  it("只读紧邻的上一章，摘录交给 chapterTail，不在组件里另造切句口径", () => {
    expect(briefScript).toContain("previousChapterDocs(book.docs, relPath, 1)");
    expect(briefScript).toContain("chapterTail(raw.content)");
    expect(briefScript).not.toMatch(/split\(["']。[！？]/);
  });

  it("两条读盘路径都从回执里取 content（readDoc 回的是整份 DocContent）", () => {
    // 2026-12-14 抓到的真缺陷：`readDoc` 回的是 { relPath, content, fingerprint }，
    // 原先跨章复读把整份回执当字符串递进 overlappingPhrases，面板于是永远空着。
    expect(briefScript).toContain("current.content");
    expect(briefScript).toContain("chapterTail(raw.content)");
    expect(briefScript).not.toMatch(/overlappingPhrases\(\s*current,/);
  });

  it("五种落点各有一条分支，读不出来不装作「空正文」", () => {
    expect(briefTpl).toContain("上一章收尾");
    for (const status of ["loading", "none", "unreadable", "empty", "ok"]) {
      expect(briefTpl, `少了 ${status} 这一档`).toContain(`tail.status === '${status}'`);
    }
    expect(briefTpl).toContain("{{ NO_PREVIOUS_CHAPTER_TEXT }}");
    expect(briefTpl).toContain("{{ TAIL_UNREADABLE_TEXT }}");
    expect(briefTpl).toContain("{{ TAIL_EMPTY_TEXT }}");
  });

  it("与跨章复读各带一条令牌，两份读取互不覆盖", () => {
    expect(briefScript).toContain("let tailToken = 0;");
    expect(briefScript).toContain("const token = ++tailToken;");
    expect(briefScript).toContain("if (token !== tailToken) return;");
    expect(briefScript).toContain("const token = ++reloadToken;");
  });

  it("摘录用的是竖线引文那一档样式，有真规则", () => {
    expect(ruleBlock(briefCss, ".chapter-brief-tail")).toContain("border-left: 2px solid");
  });
});

/**
 * 前情回顾（2026-12-18）。
 *
 * 写第 N 章时装配层带入最近 5 章的章末摘要；参考带照着摆同样这 5 章（同一份 meta.recaps），
 * 三种落点各说各的人话：第一章没前情 / 前几章还没摘要 / 有摘要列出来。
 */
describe("前情回顾", () => {
  it("模板里有一块前情回顾，绑定 utils 的取章口径与三种落点", () => {
    expect(briefTpl).toContain("前情回顾");
    expect(briefScript).toContain(
      "priorChapterRecaps(book.docs, activeRelPath.value, book.meta?.recaps)"
    );
    expect(briefTpl).toContain("{{ FIRST_CHAPTER_NO_RECAP_TEXT }}");
    expect(briefTpl).toContain("{{ NO_PRIOR_RECAP_TEXT }}");
    expect(briefTpl).toContain("{{ PRIOR_RECAP_NOTE }}");
    expect(briefTpl).toContain('v-for="item in priorRecaps"');
  });

  it("只读既有的 book.meta.recaps，不另开读取通道", () => {
    expect(briefScript).toContain("book.meta?.recaps");
    expect(briefScript).not.toContain("onBookRecap");
    expect(briefScript).not.toContain("readRecap");
  });

  it("样式有真规则（左边线引文 + 摘要正文 + 提示行）", () => {
    expect(ruleBlock(briefCss, ".chapter-brief-recap")).toContain("border-left: 2px solid");
    expect(ruleBlock(briefCss, ".chapter-brief-recap-title")).not.toBe("");
    expect(ruleBlock(briefCss, ".chapter-brief-recap-text")).not.toBe("");
    expect(ruleBlock(briefCss, ".chapter-brief-hint")).not.toBe("");
  });
});

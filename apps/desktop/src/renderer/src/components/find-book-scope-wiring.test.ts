/// <reference types="node" />
/**
 * 编辑器「全本范围」查找替换的接线（2026-12-01）。
 *
 * 三件事必须一起在：面板能发「跳去这一条」与「全书替换」；DocumentPane 把这两件事
 * 接到 composable；composable 走的是既有那两扇门（`loadAllDocContents` / `runBookReplace`），
 * 不另开一份读盘/写盘。少一件，全本范围就退化成「结果列出来但点不动」。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, typeScriptSource } from "../utils/vue-source-reader";

const panelTpl = templateSource("components/FindReplacePanel.vue");
const panelScript = scriptSource("components/FindReplacePanel.vue");
const paneTpl = templateSource("components/DocumentPane.vue");
const scopeScript = typeScriptSource("composables/useFindBookScope.ts");

describe("全本查找替换的接线", () => {
  it("面板有「本章 / 全书」范围钮，且范围走 store（不在组件里另存一份）", () => {
    expect(panelTpl).toContain("find.setScope('chapter')");
    expect(panelTpl).toContain("find.setScope('book')");
    expect(panelTpl).toContain('class="find-replace-scope"');
  });

  it("全书命中清单逐条可点：点一条交给父层开篇定位", () => {
    expect(panelTpl).toContain('class="find-book-hit"');
    expect(panelTpl).toContain('@click="jumpTo(hit, i)"');
    expect(panelScript).toContain('emit("jump", hit)');
  });

  it("替换先出预览、确认才动手；全书替换按字面匹配，正则/全词时禁掉", () => {
    expect(panelTpl).toContain('<div v-if="previewItems" class="find-preview">');
    expect(panelTpl).toContain("确认替换 {{ previewTotal }} 处");
    expect(panelScript).toContain("const count = matchCount.value;");
    expect(panelScript).toContain('emit("replace-book"');
    expect(panelScript).toContain("bookReplaceBlocked");
  });

  it("DocumentPane 接住两枚新事件，跳转与全书替换都由 composable 干", () => {
    expect(paneTpl).toContain('@jump="jumpToBookHit"');
    expect(paneTpl).toContain('@replace-book="replaceInBook"');
    expect(scopeScript).toContain("loadAllDocContents(book.docs)");
    expect(scopeScript).toContain("runBookReplace(input)");
    expect(scopeScript).toContain("revealEditorLine(hit.lineNumber)");
  });
});

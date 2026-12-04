/**
 * 正文排版两档（段首缩进 / 段间距）的单测（2026-12-04）。
 *
 * 密度照 `editor-measure-preference.test.ts`：默认档 ↔ 样式表现值、档位集唯一、
 * 坏值退回默认、逐档往返。最后一条同样是跨文件那道关——默认档必须与
 * `editor-pane.css` 里 var 的兜底同值，否则「没设置过」就会悄悄换一种版式。
 */
import { describe, expect, it } from "vitest";
import {
  EDITOR_INDENT_DEFAULT,
  EDITOR_INDENT_OPTIONS,
  EDITOR_INDENT_PREFERENCE_KEY,
  EDITOR_PARAGRAPH_GAP_DEFAULT,
  EDITOR_PARAGRAPH_GAP_OPTIONS,
  EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY,
  editorIndentOptions,
  editorParagraphGapOptions,
  loadEditorIndent,
  loadEditorParagraphGap,
  saveEditorIndent,
  saveEditorParagraphGap
} from "./editor-typography-preference";
import { styleSource } from "./vue-source-reader";

interface FakeStorage {
  map: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(initial: Record<string, string> = {}): FakeStorage {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    }
  };
}

describe("editor-typography-preference · 段首缩进（2026-12-04）", () => {
  it("默认 0：原版式不缩进，没设置过时排版一字不变", () => {
    expect(EDITOR_INDENT_DEFAULT).toBe("0");
    expect(loadEditorIndent(storage())).toBe("0");
    expect(loadEditorIndent(null)).toBe("0");
  });

  it("只两档：不缩进 / 缩进两字；每档的 label 与 note 各不相同", () => {
    expect([...EDITOR_INDENT_OPTIONS]).toEqual(["0", "2em"]);
    expect(editorIndentOptions().map((option) => option.value)).toEqual([...EDITOR_INDENT_OPTIONS]);
    const labels = editorIndentOptions().map((option) => option.label);
    const notes = editorIndentOptions().map((option) => option.note);
    expect(new Set(labels).size).toBe(labels.length);
    expect(new Set(notes).size).toBe(notes.length);
  });

  it("存什么读什么，坏值退回默认档", () => {
    const store = storage();
    saveEditorIndent(store, "2em");
    expect(store.map.get(EDITOR_INDENT_PREFERENCE_KEY)).toBe("2em");
    expect(loadEditorIndent(store)).toBe("2em");
    for (const bad of ["", "2", "2px", "2EM", "two", "null"]) {
      expect(loadEditorIndent(storage({ [EDITOR_INDENT_PREFERENCE_KEY]: bad }))).toBe("0");
    }
  });
});

describe("editor-typography-preference · 段间距（2026-12-04）", () => {
  it("默认 1em：与 editor-pane.css 的现行段距同义", () => {
    expect(EDITOR_PARAGRAPH_GAP_DEFAULT).toBe("1em");
    expect(loadEditorParagraphGap(storage())).toBe("1em");
    expect(loadEditorParagraphGap(null)).toBe("1em");
  });

  it("四档：贴紧 / 紧凑 / 默认 / 宽松，label 与 note 各不相同", () => {
    expect([...EDITOR_PARAGRAPH_GAP_OPTIONS]).toEqual(["0", "0.7em", "1em", "1.4em"]);
    const options = editorParagraphGapOptions();
    expect(options.map((option) => option.value)).toEqual([...EDITOR_PARAGRAPH_GAP_OPTIONS]);
    expect(new Set(options.map((option) => option.label)).size).toBe(options.length);
    expect(new Set(options.map((option) => option.note)).size).toBe(options.length);
  });

  it("逐档往返，坏值退回默认（空串 / 裸数字 / 大写单位都不认）", () => {
    const store = storage();
    for (const value of EDITOR_PARAGRAPH_GAP_OPTIONS) {
      saveEditorParagraphGap(store, value);
      expect(loadEditorParagraphGap(store)).toBe(value);
    }
    for (const raw of ["", "1", "1px", "1EM", "-1", "null"]) {
      expect(loadEditorParagraphGap(storage({ [EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY]: raw }))).toBe(
        "1em"
      );
    }
  });

  it("默认档与样式表 var 的兜底同值：从 CSS 里把兜底抠出来比", () => {
    const byRule = (needle: string): string => {
      const at = styleSource("editor-pane.css").indexOf(needle);
      expect(at, `editor-pane.css 里找不到 ${needle}`).toBeGreaterThan(-1);
      return styleSource("editor-pane.css").slice(at, at + 400);
    };
    const p = byRule(".markdown-body p");
    const gap = /margin:\s*var\(--editor-paragraph-gap,\s*([^)]+)\)/.exec(p)?.[1]?.trim();
    const indent = /text-indent:\s*var\(--editor-indent,\s*([^)]+)\)/.exec(p)?.[1]?.trim();
    expect(gap, "找不到 --editor-paragraph-gap 的兜底").toBe(EDITOR_PARAGRAPH_GAP_DEFAULT);
    expect(indent, "找不到 --editor-indent 的兜底").toBe(EDITOR_INDENT_DEFAULT);
  });
});

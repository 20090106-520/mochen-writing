import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, ref } from "vue";
import { useSnippetToolbar, type SnippetEditorLike } from "./useSnippetToolbar";
import { SNIPPET_KINDS } from "../utils/markdown-snippets";
import { useBookStore } from "../stores/useBookStore";

/**
 * stub textarea（ruling T10-6）：本仓没有 jsdom，`HTMLTextAreaElement` 造不出来，
 * 于是把片段接线依赖的五个成员（value / selectionStart / selectionEnd / focus / setSelectionRange）
 * 做成可断言的替身——focus 与 setSelectionRange 是真被调用还是没被调用，这里读得出来。
 */
function stubEditor(fields: { value: string; start: number; end: number }): SnippetEditorLike {
  return {
    value: fields.value,
    selectionStart: fields.start,
    selectionEnd: fields.end,
    focus: vi.fn(),
    setSelectionRange: vi.fn()
  };
}

let text: string;
beforeEach(() => {
  setActivePinia(createPinia());
  text = "雾从海面涌上来。\n海雾涌上来，铁锈味很冲。";
});

describe("useSnippetToolbar（接线住 .ts：本仓 .vue 零类型检查零运行时覆盖）", () => {
  it("textarea 还没挂载（ref 为 null）：点了不抛，也不许凭空造一份草稿", () => {
    const book = useBookStore();
    const onEdit = vi.spyOn(book, "onEdit");
    const editorEl = ref<SnippetEditorLike | null>(null);
    const { applyToSelection } = useSnippetToolbar(editorEl);

    expect(() => applyToSelection("bold")).not.toThrow();
    expect(onEdit).not.toHaveBeenCalled();
    expect(book.draft).toBe("");
  });

  it("book.onEdit 收到的正是 applySnippet 的返回值——片段与手打走同一条通路，不另开写盘口", () => {
    const book = useBookStore();
    book.draft = text;
    const onEdit = vi.spyOn(book, "onEdit");
    const editor = stubEditor({ value: text, start: 0, end: 9 });
    const { applyToSelection } = useSnippetToolbar(ref(editor));

    applyToSelection("list");

    expect(onEdit).toHaveBeenCalledTimes(1);
    // 选区 [0,9) 的末位正好是第二行的行首（下标 9）：第二行没被选中一个字 ⇒ 修复轮 F2 后不再被牵连加前缀。
    expect(onEdit).toHaveBeenCalledWith("- 雾从海面涌上来。\n海雾涌上来，铁锈味很冲。");
    // 改完的草稿确实进了 store：dirty 是 onEdit 置的，不是这里另写的。
    expect(book.draft).toBe("- 雾从海面涌上来。\n海雾涌上来，铁锈味很冲。");
    expect(book.dirty).toBe(true);
  });

  it("nextTick 之后光标落在改写后的新下标上，且编辑器重新拿到焦点", async () => {
    const book = useBookStore();
    book.draft = text;
    const editor = stubEditor({ value: text, start: 10, end: 22 });
    const { applyToSelection } = useSnippetToolbar(ref(editor));

    applyToSelection("bold");
    await nextTick();

    expect(editor.focus).toHaveBeenCalledTimes(1);
    // 选中区是第 10–20 个码元（越界的 22 已被钳到文末），加粗后两端各右移两个码元。
    expect(editor.setSelectionRange).toHaveBeenCalledWith(12, 23);
  });

  it("接了撤销通路时，片段交出去写——工具栏自己不再直接改草稿，也不自己回设光标", async () => {
    const book = useBookStore();
    book.draft = text;
    const onEdit = vi.spyOn(book, "onEdit");
    const editor = stubEditor({ value: text, start: 10, end: 22 });
    const commits: Array<{
      nextText: string;
      kind: string;
      count: number;
      caret: { start: number; end: number };
    }> = [];
    const { applyToSelection } = useSnippetToolbar(ref(editor), (nextText, kind, count, caret) => {
      commits.push({ nextText, kind, count, caret });
      book.onEdit(nextText);
    });

    applyToSelection("bold");
    await nextTick();

    // 整篇赋值会清空 textarea 的原生撤销栈，所以这一笔必须由撤销栈记着；
    // 工具栏只做"算出新文本与新光标"，写与回设光标都归那一条通路（只发生一次）。
    const BOLD = "雾从海面涌上来。\n海**雾涌上来，铁锈味很冲。**";
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(commits).toHaveLength(1);
    expect(commits.map((c) => c.nextText)).toEqual([BOLD]);
    // 撤销提示读的是 kind：片段这条必须记成 snippet，不能与「排版」混用同一个词。
    expect(commits.map((c) => c.kind)).toEqual(["snippet"]);
    expect(commits.map((c) => c.caret)).toEqual([{ start: 12, end: 23 }]);
    expect(editor.focus).not.toHaveBeenCalled();
    expect(editor.setSelectionRange).not.toHaveBeenCalled();
  });

  it("没接撤销通路时仍自己写、自己把光标拿回来（旧行为不因此断掉）", async () => {
    const book = useBookStore();
    book.draft = text;
    const editor = stubEditor({ value: text, start: 10, end: 22 });
    const { applyToSelection } = useSnippetToolbar(ref(editor));

    applyToSelection("bold");
    await nextTick();

    expect(book.draft).toBe("雾从海面涌上来。\n海**雾涌上来，铁锈味很冲。**");
    expect(editor.focus).toHaveBeenCalledTimes(1);
  });

  it("工具栏状态由 store 现值驱动：文稿态可点、没有活动文稿时整排 disabled、浏览与作品资料态隐藏", () => {
    const book = useBookStore();
    const { snippetToolbar } = useSnippetToolbar(ref(stubEditor({ value: "", start: 0, end: 0 })));

    // 文稿态但草稿还没打开：按钮在位却点不动。
    // 枚数跟着 utils 的 SNIPPET_KINDS 走（那份表在 markdown-snippets.test.ts 逐字钉死），
    // 这里只钉「整排同态」——状态由 store 现值驱动，一枚都不许漏。
    expect(snippetToolbar.value.visible).toBe(true);
    expect(snippetToolbar.value.buttons).toHaveLength(SNIPPET_KINDS.length);
    expect(snippetToolbar.value.buttons.every((btn) => btn.disabled)).toBe(true);

    book.activeDocTab = "chapters/01-a.md";
    expect(snippetToolbar.value.visible).toBe(true);
    expect(snippetToolbar.value.buttons.every((btn) => !btn.disabled)).toBe(true);

    book.rightPaneMode = "browse";
    expect(snippetToolbar.value.visible).toBe(false);
    book.rightPaneMode = "dossier";
    expect(snippetToolbar.value.visible).toBe(false);
  });
});

describe("useSnippetToolbar · 排版（2026-12-02，pangu 中英混排）", () => {
  it("空选区整篇排版：改字经同一条撤销通路，kind 记成 typeset 而不是 snippet", () => {
    const book = useBookStore();
    book.draft = "雾从iPhone13涌来";
    const editor = stubEditor({ value: "雾从iPhone13涌来", start: 0, end: 0 });
    const commits: Array<{
      nextText: string;
      kind: string;
      caret: { start: number; end: number };
    }> = [];
    const { applyToSelection } = useSnippetToolbar(ref(editor), (nextText, kind, _count, caret) => {
      commits.push({ nextText, kind, caret });
      book.onEdit(nextText);
    });

    applyToSelection("typeset");

    expect(commits).toHaveLength(1);
    expect(commits[0]!.nextText).toBe("雾从 iPhone13 涌来");
    expect(commits[0]!.kind).toBe("typeset");
  });

  it("已经是标准混排：一个字都不写，也不产生撤销点", () => {
    const book = useBookStore();
    book.draft = "雾从 iPhone 涌来";
    const editor = stubEditor({ value: "雾从 iPhone 涌来", start: 0, end: 0 });
    const commits: string[] = [];
    const { applyToSelection } = useSnippetToolbar(ref(editor), (nextText) => {
      commits.push(nextText);
    });

    applyToSelection("typeset");

    expect(commits).toEqual([]);
    expect(book.draft).toBe("雾从 iPhone 涌来");
  });

  it("没接撤销通路时自己写、自己回设光标（与片段同一条兜底）", async () => {
    const book = useBookStore();
    book.draft = "雾从iPhone13涌来";
    const editor = stubEditor({ value: "雾从iPhone13涌来", start: 0, end: 0 });
    const { applyToSelection } = useSnippetToolbar(ref(editor));

    applyToSelection("typeset");
    await nextTick();

    expect(book.draft).toBe("雾从 iPhone13 涌来");
    expect(editor.focus).toHaveBeenCalledTimes(1);
    // 光标原本在 0，正文前面补了两枚空格 ⇒ 跟着右移两格。
    expect(editor.setSelectionRange).toHaveBeenCalledWith(2, 2);
  });
});

describe("useSnippetToolbar · 数字转中文（2026-12-02，nzh）", () => {
  it("空选区整篇转换：改字经同一条撤销通路，kind 记成 number、处数一起递过去", () => {
    const book = useBookStore();
    const text = "第12章，共1234人。";
    book.draft = text;
    const editor = stubEditor({ value: text, start: 0, end: 0 });
    const commits: Array<{
      nextText: string;
      kind: string;
      count: number;
      caret: { start: number; end: number };
    }> = [];
    const { applyToSelection } = useSnippetToolbar(ref(editor), (nextText, kind, count, caret) => {
      commits.push({ nextText, kind, count, caret });
      book.onEdit(nextText);
    });

    applyToSelection("number");

    expect(commits).toHaveLength(1);
    expect(commits[0]!.nextText).toBe("第十二章，共一千二百三十四人。");
    expect(commits[0]!.kind).toBe("number");
    expect(commits[0]!.count).toBe(2);
    // 光标原本在文首，前面的转换增量为 0 ⇒ 仍留在 0。
    expect(commits[0]!.caret).toEqual({ start: 0, end: 0 });
  });

  it("整篇没有可转的数字：一个字都不写，也不产生撤销点", () => {
    const book = useBookStore();
    const text = "iPhone13 与 v1.2";
    book.draft = text;
    const editor = stubEditor({ value: text, start: 0, end: 0 });
    const commits: string[] = [];
    const { applyToSelection } = useSnippetToolbar(ref(editor), (nextText) => {
      commits.push(nextText);
    });

    applyToSelection("number");

    expect(commits).toEqual([]);
    expect(book.draft).toBe(text);
  });

  it("没接撤销通路时自己写、自己回设光标（与片段同一条兜底）", async () => {
    const book = useBookStore();
    book.draft = "第12章";
    const editor = stubEditor({ value: "第12章", start: 4, end: 4 });
    const { applyToSelection } = useSnippetToolbar(ref(editor));

    applyToSelection("number");
    await nextTick();

    expect(book.draft).toBe("第十二章");
    expect(editor.focus).toHaveBeenCalledTimes(1);
    // 光标原本在文末（下标 4）；「十二」与「12」同宽 ⇒ 仍停在改写后的文末 4。
    expect(editor.setSelectionRange).toHaveBeenCalledWith(4, 4);
  });
});

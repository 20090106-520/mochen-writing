/**
 * 查找替换的「全书范围」编排（2026-12-01）。
 *
 * 面板只认结果、store 只存结果；「去哪儿把每篇正文捞回来、跳转怎么开篇定位、
 * 全书替换怎么走主进程」这三件事收在这里，DocumentPane 只挂一次线。
 * 与 SearchPanel 的全书替换同一套口径：扫描用 `loadAllDocContents`，
 * 替换用 `runBookReplace`（指纹闸、备份、原子写都在主进程），这里不另开写盘口。
 */
import { nextTick, watch, type Ref } from "vue";
import { storeToRefs } from "pinia";
import { useBookStore, type RightPaneMode } from "../stores/useBookStore";
import { useFindReplaceStore } from "../stores/useFindReplaceStore";
import { useNotificationStore } from "../stores/useNotificationStore";
import { loadAllDocContents } from "../utils/doc-checkup";
import { revealEditorLine, revealEditorRange } from "../utils/editor-reveal";
import {
  bookReplaceNotice,
  reloadCleanActiveAfterReplace,
  runBookReplace
} from "../utils/book-replace";
import type { BookFindHit } from "../utils/find-book";

/** 扫全书的静默窗：与查找面板的高亮同一节奏，不每敲一个字就把整本书读一遍。 */
const BOOK_SCAN_DEBOUNCE_MS = 250;

export interface BookReplaceInput {
  query: string;
  replacement: string;
  caseSensitive: boolean;
}

export function useFindBookScope(mode: Ref<RightPaneMode>) {
  const find = useFindReplaceStore();
  const book = useBookStore();
  const notif = useNotificationStore();
  const { scope, query, caseSensitive, useRegex, wholeWord, visible, currentIndex } =
    storeToRefs(find);

  /**
   * 本章高亮重算：查询 / 草稿 / 选项 / 范围任一变动都重扫一遍。
   * 全书范围不扫本文（结果由下面的扫书填），关面板时清空。
   */
  watch(
    [() => book.draft, query, caseSensitive, useRegex, wholeWord, visible, mode, scope],
    () => {
      if (visible.value && mode.value === "manuscript" && scope.value === "chapter") {
        find.highlightPositions(book.draft);
      } else if (!visible.value) {
        find.highlightPositions("");
      }
    },
    { immediate: true }
  );

  /**
   * 本章范围「逐条跳」：currentIndex 拨到下一处时把正文选区与滚动跟过去——
   * 只亮一个 mark 而不滚，等于没跳。
   */
  watch(currentIndex, () => {
    if (!visible.value || scope.value !== "chapter" || mode.value !== "manuscript") return;
    const position = find.positions[currentIndex.value];
    if (position === undefined) return;
    void nextTick(() => revealEditorRange(position.start, position.end));
  });

  let timer: number | undefined;

  async function scan(): Promise<void> {
    const docs = await loadAllDocContents(book.docs);
    // 读盘期间用户可能已经切走范围或关掉面板：结果不能倒灌回另一个范围。
    if (!visible.value || scope.value !== "book") return;
    find.scanBook(docs);
  }

  watch(
    [scope, query, caseSensitive, useRegex, wholeWord, visible, () => book.meta?.id],
    () => {
      if (timer !== undefined) clearTimeout(timer);
      if (!visible.value || scope.value !== "book") return;
      timer = window.setTimeout(() => void scan(), BOOK_SCAN_DEBOUNCE_MS);
    },
    { immediate: true }
  );

  /** 点结果清单 / 上下钮：开那一篇并定位到行。章节以外（大纲、设定）走浏览态。 */
  async function jumpToHit(hit: BookFindHit): Promise<void> {
    const ref = book.refOf(hit.docRelPath);
    if (ref === null) return;
    if (ref.kind === "chapter") {
      await book.openDocTab(hit.docRelPath);
      await nextTick();
      revealEditorLine(hit.lineNumber);
    } else {
      book.browse(ref);
    }
  }

  /** 全书替换：主进程逐篇过指纹闸；回执翻成人话，成功后再扫一次让清单跟着盘走。 */
  async function replaceInBook(input: BookReplaceInput): Promise<void> {
    const result = await runBookReplace(input);
    const notice = bookReplaceNotice(result, input.query, input.replacement, {
      editorReloaded: result.ok ? await reloadCleanActiveAfterReplace(book) : false
    });
    notif.notify({ title: "全书替换", message: notice.message, level: notice.level });
    if (result.ok) await scan();
  }

  return { jumpToHit, replaceInBook };
}

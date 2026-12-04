/**
 * 章节树右键菜单的状态与动作（2026-12-01）。
 *
 * 从 LeftSidebar 里搬出来，只为一件事：侧栏已经 778 行，再塞一份「菜单状态 + 六个动作」
 * 就会顶破仓库的 800 行预算。判定与动作在这里，左侧只递依赖、只留一行打开调用。
 *
 * 动作全部落在既有真身上：
 * - 改标题 / 改文件名 → LeftSidebar 的两个行内输入（store 的 renameDocTitle / renameDocFile）
 * - 拆分 → book.splitChapterAt，对话框自己收集切点
 * - 合并 → book.mergeChapterWithNext（两段式：第一下只是把菜单项变成「确认」）
 * - 导出本章 → layout.openExportFor([relPath])，导出对话框消费一次预设勾选
 * - 移入回收站 → 左栏既有的 trashDocRow（回收站可还原）
 */
import { computed, reactive, ref } from "vue";
import type { BookKind, DocRef } from "@mochen/contracts";
import type { useBookStore } from "../stores/useBookStore";
import type { useLayoutStore } from "../stores/layoutStore";
import { mergeChapterWithNext } from "../stores/book-chapter-ops";
import { requestExportFor } from "../stores/export-request";

export interface TreeContextMenu {
  relPath: string;
  title: string;
  kind: BookKind;
  x: number;
  y: number;
}

export interface ChapterContextMenuDeps {
  book: ReturnType<typeof useBookStore>;
  layout: ReturnType<typeof useLayoutStore>;
  closeActionMenu(): void;
  startRenaming(relPath: string, title: string): Promise<void> | void;
  startRenamingFile(relPath: string, title: string): Promise<void> | void;
  trashDocRow(relPath: string): Promise<void>;
}

export function useChapterContextMenu(deps: ChapterContextMenuDeps) {
  const menu = ref<TreeContextMenu | null>(null);
  /** 合并的第二下：第一下把菜单项变成「确认…」，第二下才真动盘。 */
  const mergeConfirm = ref<string | null>(null);
  /** 正在拆分的那一篇（null = 拆分对话框关着）。 */
  const splitTarget = ref<DocRef | null>(null);

  /** 右键那一行在章节顺序里的下一章；不是章节或已是最后一章 ⇒ null。 */
  const nextChapter = computed(() => {
    const current = menu.value;
    if (current === null || current.kind !== "chapter") return null;
    const chapters = deps.book.docs.filter((doc) => doc.kind === "chapter");
    const index = chapters.findIndex((doc) => doc.relPath === current.relPath);
    return index === -1 ? null : (chapters[index + 1] ?? null);
  });

  function open(event: MouseEvent, node: DocRef, kind: BookKind): void {
    event.preventDefault();
    event.stopPropagation();
    deps.closeActionMenu();
    mergeConfirm.value = null;
    // 贴边时往回收一点：菜单宽约 200、最大高约 320，别让它在右下角出屏。
    menu.value = {
      relPath: node.relPath,
      title: node.title,
      kind,
      x: Math.min(event.clientX, Math.max(8, window.innerWidth - 212)),
      y: Math.min(event.clientY, Math.max(8, window.innerHeight - 320))
    };
  }

  function close(): void {
    menu.value = null;
    mergeConfirm.value = null;
  }

  function nodeOf(): DocRef | null {
    return menu.value === null ? null : deps.book.refOf(menu.value.relPath);
  }

  function rename(): void {
    const node = nodeOf();
    close();
    if (node) void deps.startRenaming(node.relPath, node.title);
  }

  function renameFile(): void {
    const node = nodeOf();
    close();
    if (node) void deps.startRenamingFile(node.relPath, node.title);
  }

  function split(): void {
    const node = nodeOf();
    close();
    if (node) splitTarget.value = node;
  }

  function requestMerge(): void {
    const current = menu.value;
    if (current === null) return;
    if (mergeConfirm.value !== current.relPath) {
      mergeConfirm.value = current.relPath;
      return;
    }
    const relPath = current.relPath;
    close();
    void mergeChapterWithNext(deps.book, relPath);
  }

  function exportChapter(): void {
    const current = menu.value;
    close();
    if (!current) return;
    requestExportFor([current.relPath]);
    deps.layout.openPanel("export");
  }

  function trash(): void {
    const current = menu.value;
    close();
    if (current) void deps.trashDocRow(current.relPath);
  }

  function closeSplit(): void {
    splitTarget.value = null;
  }

  return reactive({
    menu,
    mergeConfirm,
    splitTarget,
    nextChapter,
    open,
    close,
    rename,
    renameFile,
    split,
    requestMerge,
    exportChapter,
    trash,
    closeSplit
  });
}

export type ChapterContextMenuController = ReturnType<typeof useChapterContextMenu>;

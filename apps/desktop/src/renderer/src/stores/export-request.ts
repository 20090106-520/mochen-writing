/**
 * 「这一次导出先勾哪几篇」（2026-12-01，章节树右键「导出本章」）。
 *
 * 导出对话框的勾选是它自己的本地状态；这里只递一个一次性的预设。
 * 独立成模块而不是塞进 layoutStore：layoutStore 已贴 800 行预算，
 * 而这件事与布局无关，读它的只有导出对话框一个。
 */
import { ref } from "vue";

export const exportPreselect = ref<string[] | null>(null);

export function requestExportFor(relPaths: string[]): void {
  exportPreselect.value = relPaths;
}

export function clearExportPreselect(): void {
  exportPreselect.value = null;
}

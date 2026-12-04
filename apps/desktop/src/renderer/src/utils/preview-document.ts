import { splitFrontmatter } from "@mochen/contracts";
import { escapeHtml, markdownToSimpleHtml } from "@mochen/fs-store/export-shared";
import type { EditorViewMode } from "../stores/useBookStore";

/**
 * 预览区那一格渲染什么（2026-12-02）。
 *
 * 两件事只在这里判一次：
 * ① 只渲染正文——草稿含 `---` 围栏与 `title:`，原样渲染会把元数据当小说；
 *    剥围栏的真身在 contracts 的 splitFrontmatter，不另写一套。
 * ② 预览态只留正文里的标题（页首不再渲染标题输入）。正文没写标题行时补一枚同名的 h1，
 *    否则页首只剩一枚格式徽标，看不出这是哪一章。编辑/分栏仍由上方标题输入承担，不补。
 */
export function previewHtmlOf(draft: string, title: string, viewMode: EditorViewMode): string {
  const html = markdownToSimpleHtml(splitFrontmatter(draft).body);
  if (viewMode !== "preview" || title.trim() === "" || /<h1[\s>]/i.test(html)) return html;
  return `<h1>${escapeHtml(title)}</h1>${html}`;
}

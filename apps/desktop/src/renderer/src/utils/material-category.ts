import { workspaceMaterialKindOf, type WorkspaceMaterialKind } from "@mochen/contracts";

/**
 * 素材分类的落盘改写（2026-12-17）。
 *
 * 素材库的「读取范围」按每篇素材 frontmatter 的 `category` 分五类（创作空间 → 读取范围）。
 * 这里只做一件事：把 `category: <id>` 写进 / 改在 frontmatter 里，正文一个字不动。
 * 判定与读写盘不在这里——调用方拿 `window.mochen.readDoc` 读、`writeDoc` 带指纹写回。
 */

const CATEGORY_KEY = "category";
const CATEGORY_PREFIX = `${CATEGORY_KEY}:`;

/** 把界面传进来的值收敛到合法分类：认不出的一律按「其他素材」（与运行时同一份归一）。 */
export function normalizeMaterialCategory(raw: string): WorkspaceMaterialKind {
  return workspaceMaterialKindOf(raw);
}

/**
 * 在原文件文本里设置 / 更新 `category`。
 *
 * - 有 frontmatter：已有 `category:` 行就替换，没有就插在收尾 `---` 之前；
 * - 没 frontmatter：在最前面补一段 `---\ncategory: …\n---\n`，原文原样接在后面。
 * 正文与其它 frontmatter 键逐字保留（不重新序列化整块，避免改掉用户手写的格式）。
 */
export function setMaterialCategoryInContent(raw: string, category: string): string {
  const line = `${CATEGORY_KEY}: ${normalizeMaterialCategory(category)}`;
  const text = raw.replace(/\r\n/g, "\n");
  if (text.startsWith("---\n")) {
    const close = text.indexOf("\n---", 3);
    // 只有开栏没有闭栏：不猜，按「没有 frontmatter」补一块新的，正文保持原样。
    if (close !== -1) {
      const head = text.slice(4, close);
      // 空 frontmatter（`---\n---`）切出来是空串，别把它当一个空行再接一行。
      const rows = head === "" ? [] : head.split("\n");
      const hasKey = rows.some((row) => row.startsWith(CATEGORY_PREFIX));
      const nextRows = hasKey
        ? rows.map((row) => (row.startsWith(CATEGORY_PREFIX) ? line : row))
        : [...rows, line];
      return `---\n${nextRows.join("\n")}${text.slice(close)}`;
    }
  }
  return `---\n${line}\n---\n\n${text}`;
}

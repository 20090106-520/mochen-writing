/**
 * 章内导航（2026-12-01）：把一篇正文切成一串「可以点过去的位置」。
 *
 * 只认两件事：Markdown 标题（`#`…`######`）与段落起点。
 * frontmatter 不参与——`---` 与 `title:` 不是文章结构，点过去只会把光标扔在元数据里。
 * 判定写成纯函数，是因为「哪个字算标题 / 空行之后哪里算新段」这类规则
 * 一旦藏进组件，既没法单测，也会在预览与编辑两条路上各写一份。
 */
export interface DocOutlineEntry {
  readonly label: string;
  /** 该行在原文里的起始字符下标（textarea 的 selectionStart 直接用它）。 */
  readonly offset: number;
  /** 标题层级 1–6；段落为 0。 */
  readonly level: number;
  readonly kind: "heading" | "paragraph";
}

const FRONTMATTER_FENCE = "---";
const MAX_LABEL = 36;

/**
 * @param text 正文（可含 frontmatter）
 * @param maxEntries 屏上最多列多少条；0 表示不限
 */
export function extractDocOutline(text: string, maxEntries = 80): DocOutlineEntry[] {
  const out: DocOutlineEntry[] = [];
  let offset = 0;
  let inFrontmatter = false;
  let frontmatterSeen = false;
  let previousBlank = true;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const lineOffset = offset;
    offset += rawLine.length + 1;

    // 文件头围栏：只在第一行出现时开启，遇到下一个围栏关闭。
    if (!frontmatterSeen && line.trim() === FRONTMATTER_FENCE) {
      if (!inFrontmatter) {
        inFrontmatter = true;
        previousBlank = true;
        continue;
      }
    }
    if (inFrontmatter) {
      if (line.trim() === FRONTMATTER_FENCE) {
        inFrontmatter = false;
        frontmatterSeen = true;
      }
      continue;
    }
    if (!frontmatterSeen && line.trim() !== "") frontmatterSeen = true;

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading !== null) {
      out.push({
        label: clip(heading[2] ?? ""),
        offset: lineOffset,
        level: (heading[1] ?? "").length,
        kind: "heading"
      });
      if (maxEntries > 0 && out.length >= maxEntries) break;
      previousBlank = false;
      continue;
    }
    const blank = line.trim() === "";
    if (!blank && previousBlank) {
      out.push({ label: clip(line.trim()), offset: lineOffset, level: 0, kind: "paragraph" });
      if (maxEntries > 0 && out.length >= maxEntries) break;
    }
    previousBlank = blank;
  }
  return out;
}

/** 有没有真正的标题；没有时面板文案要说「按段落定位」而不是空着。 */
export function hasHeadings(entries: readonly DocOutlineEntry[]): boolean {
  return entries.some((entry) => entry.kind === "heading");
}

function clip(text: string): string {
  const clean = text.replace(/\*\*|__|`/g, "").trim();
  return clean.length > MAX_LABEL ? `${clean.slice(0, MAX_LABEL)}…` : clean;
}

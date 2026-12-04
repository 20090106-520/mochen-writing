/**
 * unified diff → **并排对照**的两列（2026-12-01，改写建议用）。
 *
 * 【为什么要它】
 * 提案卡原先只有一份「逐行 diff」（`DiffHighlighter`）：删一行、加一行上下排着，
 * 改一处长句时用户要在红绿两行之间来回找对应关系。用户要的是「并排对照原文」。
 *
 * 【配对规则与 `diff-lines.ts` 同一份判据】
 * 行级分类不在这里重写：`parseDiffLines` 已经把 `-` / `+` / 上下文 / 文件头分好了。
 * 这里只做**同一处的删块与加块按行号配对**：
 *   · 连续删块 + 紧随其后的连续加块 = 一处改动，逐行左右对齐；
 *   · 行数不等时，多出来的那一侧补空格子（不硬塞到下一处改动里）；
 *   · 单独出现的 `+` 也当成右侧新增（老会话里 diff 可能不是成对产出的）。
 * 判据只此一份：哪天 `parseDiffLines` 改了分类，这里跟着变，不会出现两套看法。
 */
import { parseDiffLines, type DiffLine } from "./diff-lines";

export type SideBySideKind = "context" | "change" | "header";

export interface SideBySideRow {
  kind: SideBySideKind;
  /** 左列（原文）。`null` = 这一格是空的（建议新增了行）。 */
  left: DiffLine | null;
  /** 右列（建议）。`null` = 这一格是空的（原文删掉了行）。 */
  right: DiffLine | null;
}

/** 把 diff 折成两列的行表。空 diff 给空表（与 `parseDiffLines` 同一口径）。 */
export function buildSideBySide(diff: string): SideBySideRow[] {
  const lines = parseDiffLines(diff);
  const rows: SideBySideRow[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line === undefined) break;
    if (line.type === "remove") {
      let removeEnd = index;
      while (removeEnd < lines.length && lines[removeEnd]?.type === "remove") removeEnd += 1;
      let addEnd = removeEnd;
      while (addEnd < lines.length && lines[addEnd]?.type === "add") addEnd += 1;
      const removed = lines.slice(index, removeEnd);
      const added = lines.slice(removeEnd, addEnd);
      const count = Math.max(removed.length, added.length);
      for (let k = 0; k < count; k += 1) {
        rows.push({ kind: "change", left: removed[k] ?? null, right: added[k] ?? null });
      }
      index = addEnd;
      continue;
    }
    if (line.type === "add") {
      rows.push({ kind: "change", left: null, right: line });
      index += 1;
      continue;
    }
    if (line.type === "header") {
      rows.push({ kind: "header", left: line, right: null });
      index += 1;
      continue;
    }
    rows.push({ kind: "context", left: line, right: line });
    index += 1;
  }
  return rows;
}

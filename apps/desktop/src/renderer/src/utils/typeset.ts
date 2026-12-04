/**
 * 中英混排排版（2026-12-02）：把「中文English数字」之间该有的空格补上。
 *
 * 判定与改写全部是纯字符串运算，住在 `.ts` 里是为了能被 vitest 钉住——
 * 本仓的 `.vue` 不进类型程序、也没有运行时覆盖（同 `markdown-snippets.ts` / `edit-undo.ts` 的分工）。
 *
 * 【为什么用 pangu 而不是自己写正则】中英之间该不该加空格、句读后要不要补，
 * 牵涉全角半角、括号、URL、小数、单位等几十条边界；pangu（MIT）是这一族里被用得最久的实现。
 * 这里只取它的 `spaceText`，不碰 DOM 侧那套自动扫页面的能力（`pangu/shared` 子路径）。
 *
 * 【三条口径】
 * ① 有选区就只改选区：作者选中一句话排版，不该顺手动整章。
 * ② 空选区（只是光标停着）才整篇排版，且**跳过 frontmatter**：`title:` 是元数据，
 *    把它改成「第 2 章」会悄悄改掉篇名（正文工具不该干这件事）。
 * ③ 下标口径与 textarea 一致（UTF-16 码元），并在边界吸附代理对——
 *    与 `markdown-snippets.ts` 同一条教训：一个表情不能被劈成两半。
 */
import pangu from "pangu/shared";
import { snapRange } from "./text-range";

export interface TypesetSelection {
  value: string;
  start: number;
  end: number;
}

export interface TypesetResult extends TypesetSelection {
  /** 是否真的改了字；没有变化时 `value` 与入参逐字相同，调用方据此决定要不要提示。 */
  changed: boolean;
}

/** frontmatter 围栏：与 `@mochen/contracts` 的 splitFrontmatter 同一形状（开头 `---` + 独立一行 `---`）。 */
const FENCE = "---";

/**
 * 正文起点（frontmatter 围栏之后的那一个字符）；没有围栏返回 0。
 *
 * 只认「第一行恰好是 `---`、且后面还有一行恰好是 `---`」这一种写法，
 * 与 `splitFrontmatter` 的判定一致——半截围栏按正文处理，不动元数据就不算越界。
 */
export function bodyStartOf(value: string): number {
  if (!value.startsWith(`${FENCE}\n`)) return 0;
  const lines = value.split("\n");
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] !== FENCE) continue;
    const head = `${lines.slice(0, index + 1).join("\n")}\n`;
    return head.length;
  }
  return 0;
}

/**
 * 排版一次：有选区改选区，空选区整篇（跳过 frontmatter）。
 * 返回值里的 start/end 可以直接喂回 `setSelectionRange`。
 */
export function applyTypeset(selection: TypesetSelection): TypesetResult {
  const value = selection.value;
  const snapped = snapRange(value, selection.start, selection.end);
  const empty = snapped.start === snapped.end;
  const from = empty ? bodyStartOf(value) : snapped.start;
  const to = empty ? value.length : snapped.end;
  if (from >= to) return { value, start: snapped.start, end: snapped.end, changed: false };

  const segment = value.slice(from, to);
  const spaced = pangu.spaceText(segment);
  if (spaced === segment) return { value, start: snapped.start, end: snapped.end, changed: false };

  const next = value.slice(0, from) + spaced + value.slice(to);
  const delta = spaced.length - segment.length;
  // 空选区：光标按前面的增量后移（光标在 frontmatter 里时不动）；有选区：选中改写后的那一段。
  const caret = empty
    ? { start: snapped.start >= from ? snapped.start + delta : snapped.start, end: 0 }
    : { start: from, end: from + spaced.length };
  return {
    value: next,
    start: caret.start,
    end: empty ? caret.start : caret.end,
    changed: true
  };
}

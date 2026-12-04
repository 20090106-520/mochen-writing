/**
 * 数字转中文（2026-12-02）：把正文里的阿拉伯数字写成中文小写。
 *
 * 【为什么用 nzh 而不是自己写】「12」该读「十二」、「101」该读「一百零一」、
 * 「1,234.56」该读「一千二百三十四点五六」——进位、补零、小数点的边界比看上去多，
 * nzh（BSD-2-Clause）是这一族里被用得最久的实现。这里只取 `nzh/cn` 的 `encodeS`，
 * 不碰它的金额 / 大写 / 反向解析。
 *
 * 【三条口径，与 `typeset.ts` 完全一致】
 * ① 有选区就只改选区：作者选中一句话转换，不该顺手动整章。
 * ② 空选区（只是光标停着）才整篇转换，且**跳过 frontmatter**：`title: 第2章` 是元数据，
 *    把它改成「第十二章」会悄悄改掉篇名（正文工具不该干这件事）。
 * ③ 下标口径与 textarea 一致（UTF-16 码元），并在边界吸附代理对（共用 `text-range.ts`）。
 *
 * 【哪些数字不碰】
 * 这是一把「手动触发」的改写工具，默认只做最不会误伤的那一类：**独立的数字**。
 * 下面这些一律原样留着，因为转掉它们不是排版，是改坏数据：
 * - URL / 版本号 / 日期 / 时间 / 路径 / 代码 / 链接目标 / HTML 属性：
 *   数字紧挨着 ASCII 字母、`_ . / : - @ # & ; ` ( ) [ ] " ' = + \` 之一；
 * - 前导零编码（`007` / `01`）：转成「七」「一」会把位丢掉；
 * - 多段点号（`1.2.3`）：按 `1.2` 切会拼出「一点二.三」。
 * 四位数紧跟「年」按年份逐位读（`2024年` → `二零二四年`），而不是「二千零二十四年」；
 * 带空格的 `1200 年` 仍按基数读（`一千二百年`），两者语义本来就不同。
 */
import nzh from "nzh/cn";
import { bodyStartOf } from "./typeset";
import { snapRange } from "./text-range";

/** 界面上那一枚动作的名字与解释：菜单、通知标题、撤销提示都读这里（铁律 6）。 */
export const NUMBER_ACTION_LABEL = "数字转中文";
export const NUMBER_ACTION_HINT = "把阿拉伯数字写成中文（第12章 → 第十二章）";

export interface NumberSelection {
  value: string;
  start: number;
  end: number;
}

export interface NumberResult extends NumberSelection {
  /** 是否真的改了字；没有变化时 `value` 与入参逐字相同。 */
  changed: boolean;
  /** 这次转换了几处；`changed === false` 时恒为 0。 */
  count: number;
}

/** 一次能认的数字：千分位分组、整数、小数（小数点最多一段）。 */
const NUMBER_TOKEN = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

/**
 * 数字紧挨这些 ASCII 字符时不转换。
 * 它们是「这个数字属于某个技术记号」的信号：URL、版本、日期、时间、路径、代码、链接、实体、属性值。
 * 注意不含 `%`：`12%` 该读「百分之十二」，转换后写作「十二%」是可接受的正文写法。
 */
const TOKEN_BOUNDARY = /[A-Za-z0-9_.\/:\-@#&;`()[\]"'=+\\]/;

const YEAR_DIGITS = "零一二三四五六七八九";

function blockedAt(value: string, index: number): boolean {
  if (index < 0 || index >= value.length) return false;
  return TOKEN_BOUNDARY.test(value[index]!);
}

/** 把一处数字记号转成中文；判为「不该碰」时返回 null。 */
function toChinese(token: string, nextChar: string): string | null {
  const plain = token.replace(/,/g, "");
  const integer = plain.split(".")[0]!;
  // 前导零是编码而不是数量：`007` 转成「七」会丢位，宁可不动。
  if (integer.length > 1 && integer.startsWith("0")) return null;
  // 四位数 + 年：按年份逐位读。
  if (plain.length === 4 && /^\d+$/.test(plain) && nextChar === "年") {
    return [...plain].map((digit) => YEAR_DIGITS[Number(digit)]).join("");
  }
  return nzh.encodeS(plain);
}

/**
 * 转换一次：有选区改选区，空选区整篇（跳过 frontmatter）。
 * 返回值里的 start/end 可以直接喂回 `setSelectionRange`。
 */
export function applyNumberToChinese(selection: NumberSelection): NumberResult {
  const value = selection.value;
  const snapped = snapRange(value, selection.start, selection.end);
  const empty = snapped.start === snapped.end;
  const from = empty ? bodyStartOf(value) : snapped.start;
  const to = empty ? value.length : snapped.end;
  if (from >= to) {
    return { value, start: snapped.start, end: snapped.end, changed: false, count: 0 };
  }

  const segment = value.slice(from, to);
  const caretIndex = snapped.start;
  let out = "";
  let cursor = 0;
  let count = 0;
  /** 只累计**光标之前**那些转换的长度差——整篇转换时光标不该被后面的字推着走。 */
  let beforeDelta = 0;
  let mappedCaret = caretIndex;
  let caretMapped = false;
  for (const match of segment.matchAll(NUMBER_TOKEN)) {
    const index = match.index!;
    const token = match[0];
    // 贴边的技术记号整段让开；`cursor` 不前进，最终会把原文原样带回。
    if (blockedAt(segment, index - 1) || blockedAt(segment, index + token.length)) continue;
    const chinese = toChinese(token, segment[index + token.length] ?? "");
    if (chinese === null) continue;
    const absStart = from + index;
    const absEnd = absStart + token.length;
    // 光标戳在数字中间：跟到改写后那一串的末尾，别停在半个「十」里。
    if (empty && caretIndex > absStart && caretIndex < absEnd && !caretMapped) {
      mappedCaret = from + out.length + (index - cursor) + chinese.length;
      caretMapped = true;
    }
    if (empty && caretIndex >= absEnd) beforeDelta += chinese.length - token.length;
    out += segment.slice(cursor, index) + chinese;
    cursor = index + token.length;
    count += 1;
  }

  if (count === 0) {
    return { value, start: snapped.start, end: snapped.end, changed: false, count: 0 };
  }

  out += segment.slice(cursor);
  const next = value.slice(0, from) + out + value.slice(to);
  // 空选区：光标按前面的增量后移（光标在 frontmatter 里时不动）；有选区：选中改写后的那一段。
  if (empty && !caretMapped && caretIndex >= from) {
    mappedCaret = from + (caretIndex - from) + beforeDelta;
  }
  return {
    value: next,
    start: empty ? mappedCaret : from,
    end: empty ? mappedCaret : from + out.length,
    changed: true,
    count
  };
}

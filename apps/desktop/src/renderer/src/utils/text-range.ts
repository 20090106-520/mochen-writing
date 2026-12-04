/**
 * 文本区间与 textarea 下标对齐的共用小件（2026-12-02）。
 *
 * `typeset.ts` 与 `number-to-chinese.ts` 都要把用户选区钳进文本、并把落在
 * 代理对中间的下标吸附到完整码点边界——这份口子只能有一份：
 * 两处各写一遍，迟早出现「排版不劈表情、数字转换劈表情」的不一致。
 *
 * 下标口径与 textarea 一致（UTF-16 码元）。
 */

export interface TextRange {
  start: number;
  end: number;
}

function clamp(index: number, length: number): number {
  return Math.max(0, Math.min(index, length));
}

function isHighSurrogate(value: string, index: number): boolean {
  const code = value.charCodeAt(index);
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(value: string, index: number): boolean {
  const code = value.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** 该下标是否正好落在一对代理中间。 */
function splitsPair(value: string, index: number): boolean {
  return (
    index > 0 &&
    index < value.length &&
    isHighSurrogate(value, index - 1) &&
    isLowSurrogate(value, index)
  );
}

/**
 * 把选区两端吸附到完整码点边界（与片段工具栏同一条口径）。
 * 起止颠倒时先交换——调用方不需要自己保证 start <= end。
 */
export function snapRange(value: string, start: number, end: number): TextRange {
  let a = clamp(start, value.length);
  let b = clamp(end, value.length);
  if (b < a) {
    const swap = a;
    a = b;
    b = swap;
  }
  // 光标（空选区）落在代理对中间：两端一起吸到**同一个**边界。
  // 两端各吸各的会把它撑成「选中这个表情」——排版/数字转换就会只处理这一个表情，
  // 而用户其实只是把光标停在那里。
  if (a === b) {
    if (splitsPair(value, a)) a -= 1;
    return { start: a, end: a };
  }
  if (splitsPair(value, a)) a -= 1;
  if (splitsPair(value, b)) b += 1;
  return { start: a, end: b };
}

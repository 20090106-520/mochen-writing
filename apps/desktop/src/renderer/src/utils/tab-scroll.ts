/**
 * 页签横滚的「把活动页签拉回视野」判定（2026-11-28，液态玻璃第七刀之后）。
 *
 * 背景：右栏 490px 里 5 个页签开始横滚；第七刀给了两端渐隐，但**渐隐不等于看得见**
 * ——新开的页签或关掉当前页签后接任的那一枚，可能整枚都在视野外，用户只看到一片渐隐。
 *
 * 判定只算目标 `scrollLeft`，不碰 DOM：调用方把 `tabLeft`（页签左缘相对滚动容器左缘）
 * 与 `viewWidth`（容器内容宽）量好传进来。`pad` 与渐隐同宽（18px），
 * 保证活动页签不会刚好停在渐隐里、看起来像被裁掉。
 */
export const TAB_SCROLL_PAD = 18;

export function nextTabScrollLeft(input: {
  /** 当前滚动位置。 */
  current: number;
  /** 页签左缘相对滚动容器左缘的位置（可正可负：滚过头时会是负值）。 */
  tabLeft: number;
  tabWidth: number;
  viewWidth: number;
  pad?: number;
}): number {
  const pad = input.pad ?? TAB_SCROLL_PAD;
  const leftEdge = input.current + pad;
  const rightEdge = input.current + input.viewWidth - pad;
  const tabRight = input.tabLeft + input.tabWidth;

  // 完整落在「已留出两端渐隐」的视野里：一动不动，避免每开一个页签都把列表拽一下。
  if (input.tabLeft >= leftEdge && tabRight <= rightEdge) return input.current;
  // 左边被盖住（或页签本身比视野还宽）：把它推到左端留白处，最多回到 0。
  if (input.tabLeft < leftEdge) return Math.max(0, input.tabLeft - pad);
  // 右边超出：把右端推到右留白处。
  return Math.max(0, tabRight + pad - input.viewWidth);
}

export type EscapeAction =
  | "close-modal"
  | "keep-guidance"
  | "cancel-proposal"
  | "close-find-replace"
  | "close-reference-menu"
  | "close-skin-overlay"
  | "close-overlay"
  | "interrupt"
  | "none";

export interface EscapeFocusState {
  /**
   * 弹层栈里还有层开着（useModalFocus 的 openStack）。
   *
   * 【为什么排在最前】弹层是整屏最高的一层：它开着时，背后的审批卡、查找条、
   * 引用菜单都点不到也看不见，先收它们等于让用户按了 Esc 却看不出变化。
   * 一次只收一层，收完弹层，下一次 Esc 才轮到背后的东西。
   * 具体收哪一层不在这里决定 —— useModalFocus 的 `closeTopModalLayer()` 只认栈顶。
   */
  modalIsOpen: boolean;
  hasFocusedProposal: boolean;
  focusedProposalPending: boolean;
  guidanceIsDirty: boolean;
  turnRunning: boolean;
  /** 文档内查找替换面板开着（Ctrl+F）：Esc 先收它，照常一次只关一层。 */
  findReplaceIsOpen: boolean;
  /** 行内引用菜单（`/` 与 `@`）开着（#106）：它是这一串层里最内的一层。 */
  referenceMenuIsOpen: boolean;
  /** 皮肤广场的整窗预览条 / 并排对比栏开着（5-㊷）：它比设置浮层更外一层。 */
  skinOverlayIsOpen: boolean;
  settingsIsOpen: boolean;
}

/**
 * spec §6.2 的唯一裁决入口，波 1.5 把「收设置浮层」插进这条链（设计决定 1：裁决点只有这一处）。
 * 优先级（逐字，与下面的实现同序）：
 *   收弹层 > 说明框保字 > 取消该条 > 收查找替换 > 收行内引用菜单 > 收皮肤浮层 > 收设置浮层 > 打断 > 无动作。
 * 弹层排最前（2026-12-02）：它是 z 序最高的一层，背后的层此时不可见；
 * 具体关哪一层交给 useModalFocus 的栈顶，这里只回答「该不该关」。
 * 说明框已有字时先保住字（只失焦）——绝不吞掉用户输入；审批卡永远优先于打断。
 * #106 插进「收菜单」一支：菜单是最内层，Esc 一次只收一层，绝不允许越级把正在跑的那一轮打断掉
 * （对齐 deepwrite ConversationComposer 的 handleKeydown：菜单开着时 Escape 只关菜单并 return）。
 * 5-㊷ 插进「收皮肤浮层」一支，排在设置之前：整窗预览是这一串里最新打开的那一层。
 */
export function resolveEscape(state: EscapeFocusState): EscapeAction {
  if (state.modalIsOpen) return "close-modal";
  if (state.hasFocusedProposal && state.focusedProposalPending)
    return state.guidanceIsDirty ? "keep-guidance" : "cancel-proposal";
  if (state.findReplaceIsOpen) return "close-find-replace";
  if (state.referenceMenuIsOpen) return "close-reference-menu";
  if (state.skinOverlayIsOpen) return "close-skin-overlay";
  if (state.settingsIsOpen) return "close-overlay";
  if (state.turnRunning) return "interrupt";
  return "none";
}

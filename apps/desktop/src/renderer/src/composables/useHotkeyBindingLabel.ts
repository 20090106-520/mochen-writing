import type { Ref } from "vue";
import { onBeforeUnmount, onMounted, ref } from "vue";
import {
  HOTKEY_BINDINGS_CHANGED_EVENT,
  formatHotkeyCombo,
  hotkeyBindingAriaShortcut,
  hotkeyBindingsPreferenceStorage,
  loadHotkeyBindings,
  type BindableHotkeyAction
} from "../utils/hotkey-bindings";

/**
 * 屏上要写某一枚可改键时，用它取「当前档」，而不是在模板里抄默认值（2026-12-04）。
 *
 * 【病灶】`Ctrl+S` 这类文案在保存按钮的 title 与 aria-keyshortcuts 里各写了一份；
 * 用户把保存键改走之后，屏幕与读屏软件仍在教旧键。
 *
 * 【判据】一处读取：loadHotkeyBindings 的当前表 → formatHotkeyCombo 给人看、
 * hotkeyBindingAriaShortcut 给 ARIA。改键与设置包导入各广播一次，本处只重读；
 * 另外听 storage / focus，覆盖另一个窗口改了同一条偏好的情况。
 */
export function useHotkeyBindingLabel(action: BindableHotkeyAction): {
  label: Ref<string>;
  ariaShortcut: Ref<string>;
} {
  const label = ref("");
  const ariaShortcut = ref("");

  function refresh(): void {
    const binding = loadHotkeyBindings(hotkeyBindingsPreferenceStorage())[action];
    label.value = formatHotkeyCombo(binding);
    ariaShortcut.value = hotkeyBindingAriaShortcut(binding);
  }

  refresh();
  onMounted(() => {
    if (typeof window === "undefined") return;
    window.addEventListener(HOTKEY_BINDINGS_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
  });
  onBeforeUnmount(() => {
    if (typeof window === "undefined") return;
    window.removeEventListener(HOTKEY_BINDINGS_CHANGED_EVENT, refresh);
    window.removeEventListener("storage", refresh);
    window.removeEventListener("focus", refresh);
  });

  return { label, ariaShortcut };
}

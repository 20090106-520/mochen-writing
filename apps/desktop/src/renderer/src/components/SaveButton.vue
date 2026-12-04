<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "./AppIcon.vue";
import type { IconName } from "../types/icons";
import { useBookStore, type RightPaneMode } from "../stores/useBookStore";
import { useHotkeyBindingLabel } from "../composables/useHotkeyBindingLabel";

/**
 * 编辑器页脚的保存键（2026-11-30）。
 *
 * 从 DocumentPane 拆出来有两个理由：那边已贴 800 行预算；保存键的「保存中 / 保存 / 已保存」
 * 是一组只依赖 book 状态的小判定，与正文渲染不共享状态。按钮文字在点击处给出结果，
 * 不再只在页脚远端说一句「已保存到本机」。
 */
const props = defineProps<{ mode: RightPaneMode }>();
const book = useBookStore();
/**
 * 保存键可被用户改走（快捷键页），所以 title / aria-keyshortcuts 不能再写死 Ctrl+S：
 * 改完不重挂组件也要立刻换成新键，否则屏幕与读屏软件都在教一枚按不出来的键。
 */
const { label: saveShortcut, ariaShortcut } = useHotkeyBindingLabel("save-doc");

const label = computed(() => {
  if (book.saving) return "保存中";
  if (props.mode !== "manuscript" || book.activeDocTab === null) return "保存";
  return book.dirty ? "保存" : "已保存";
});

const icon = computed<IconName>(() =>
  book.dirty || book.saving || props.mode !== "manuscript" ? "save" : "check"
);
</script>

<template>
  <button
    class="save-button"
    type="button"
    :title="`保存（${saveShortcut}）`"
    :aria-keyshortcuts="ariaShortcut"
    :disabled="mode !== 'manuscript' || !book.activeDocTab || book.saving || !book.dirty"
    @click="book.saveActive()"
  >
    <AppIcon :name="icon" :size="14" />
    {{ label }}
  </button>
</template>

<!-- 右栏「排版」主键右侧那颗小三角的下拉（2026-12-02）。

     为什么要有这一层：正文工具栏的下一枚按钮不能平铺加——右栏头部/工具行的宽度账已经算过；
     但「数字转中文」又是「改文字」而不是「插片段」，与「排版」同族，所以收进它的脚标里。

     浮层本体与键盘判据照抄 ReviewMenu（同一族下拉）：
     · Teleport 到 body——右栏 `.editor-pane` 有 overflow:hidden，行内绝对定位会被裁掉；
     · 位置由 useComposerContextPopover 行内写；
     · ↑↓ 走高亮、Enter/空格打开高亮那条、Esc 收菜单并把焦点交还触发钮。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import { useComposerContextPopover } from "../composables/useComposerContextPopover";
import { useListHighlight } from "../composables/useListHighlight";
import { imeOwnsKey, popoverOwnsKey } from "../utils/slash-commands";
import type { HotkeyMods } from "../utils/hotkeys";
import type { ToolbarAction } from "../composables/useSnippetToolbar";
import { NUMBER_ACTION_HINT, NUMBER_ACTION_LABEL } from "../utils/number-to-chinese";

const props = defineProps<{ anchor: HTMLElement }>();
const emit = defineEmits<{ close: []; pick: [kind: ToolbarAction] }>();

interface TypesetItem {
  readonly kind: ToolbarAction;
  readonly label: string;
  readonly hint: string;
}

/** 下拉里只放「改文字」的动作；插片段那五枚仍在外面的主工具栏。 */
const ITEMS: readonly TypesetItem[] = [
  { kind: "number", label: NUMBER_ACTION_LABEL, hint: NUMBER_ACTION_HINT }
];

const panel = ref<HTMLElement>();
const { style, close, tab } = useComposerContextPopover(
  () => props.anchor,
  panel,
  () => emit("close"),
  { widthPx: 188 }
);

function choose(item: TypesetItem): void {
  emit("pick", item.kind);
  close();
}

const highlight = useListHighlight<TypesetItem>({
  items: () => ITEMS,
  onPick: (item) => choose(item),
  elementOf: (item) => panel.value?.querySelector(`[data-action="${item.kind}"]`) ?? null
});
const activeKind = computed(() => highlight.activeItem.value?.kind ?? null);

function onKeydown(event: KeyboardEvent): void {
  const mods: HotkeyMods = {
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
    meta: event.metaKey
  };
  if (popoverOwnsKey(event.key, mods, imeOwnsKey(event))) {
    event.stopPropagation();
    close();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    highlight.move(event.key === "ArrowDown" ? 1 : -1);
    return;
  }
  // Enter / 空格不在这里接：焦点就在 <button role="menuitem"> 上，浏览器原生会派发一次 click。
  // 再在 keydown 里 pickActive 一次，同一次回车会跑两遍动作（真机截图时压出两条通知、两个撤销点）。
  if (event.key === "Tab") tab(event);
}
</script>

<template>
  <Teleport to="body">
    <div
      ref="panel"
      class="typeset-menu"
      :style="style"
      role="menu"
      aria-label="排版工具"
      tabindex="-1"
      @keydown="onKeydown"
    >
      <button
        v-for="(item, index) in ITEMS"
        :key="item.kind"
        class="permission-option"
        type="button"
        role="menuitem"
        :class="{ 'is-selected': activeKind === item.kind }"
        :title="item.hint"
        :data-action="item.kind"
        @mouseenter="highlight.activate(index)"
        @mousedown.prevent
        @click="choose(item)"
      >
        {{ item.label }}
      </button>
    </div>
  </Teleport>
</template>

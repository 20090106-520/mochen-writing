<!-- 正文栏头右侧的两枚钮（2026-12-01）：沉浸模式 + 章内定位。
     拆成组件是为了让 DocumentPane 不再长高（800 行预算），同时把「定位」的
     正文解析 / 光标落点 / 滚动都收在一处；按钮本身仍是既有的栏头形态。 -->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import { useLayoutStore } from "../stores/layoutStore";
import { extractDocOutline, hasHeadings, type DocOutlineEntry } from "../utils/doc-outline";

const props = defineProps<{
  editor: HTMLTextAreaElement | null;
  outlineEnabled: boolean;
}>();

const book = useBookStore();
const layout = useLayoutStore();

/**
 * 章内导航：标题与段落都从当前正文现算，不落盘、不另存索引。
 * 切稿时收起——上一章的位置列表贴在新稿上只会点错地方。
 */
const outlineOpen = ref(false);
const outlineEntries = computed(() => extractDocOutline(book.draft, 120));
const outlineHasHeadings = computed(() => hasHeadings(outlineEntries.value));

watch(
  () => book.activeDocTab,
  () => {
    outlineOpen.value = false;
  }
);

/** 把光标放到那一行，并把它滚到视口上半部——点「第三节」就该看见第三节。 */
function jumpToOutline(entry: DocOutlineEntry): void {
  outlineOpen.value = false;
  const editor = props.editor;
  if (editor === null) return;
  const offset = Math.min(Math.max(entry.offset, 0), book.draft.length);
  editor.focus();
  editor.setSelectionRange(offset, offset);
  const lineIndex = book.draft.slice(0, offset).split("\n").length - 1;
  const style = window.getComputedStyle(editor);
  const lineHeight =
    Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.6 || 24;
  editor.scrollTop = Math.max(0, lineIndex * lineHeight - editor.clientHeight / 2);
}
</script>

<template>
  <div class="editor-top-controls">
    <button
      class="editor-top-button"
      type="button"
      :class="{ 'is-active': layout.immersive }"
      :aria-pressed="layout.immersive"
      aria-label="沉浸模式"
      :title="layout.immersive ? '退出沉浸模式' : '沉浸模式：收起导航与中栏，只留正文'"
      @click="layout.toggleImmersive()"
    >
      <AppIcon name="panel-right" :size="13" />
      <span class="editor-top-label">沉浸</span>
    </button>
    <button
      v-if="props.outlineEnabled"
      class="editor-top-button"
      type="button"
      :class="{ 'is-active': outlineOpen }"
      :aria-expanded="outlineOpen"
      aria-label="本章定位"
      title="跳到本章的标题或段落"
      @click="outlineOpen = !outlineOpen"
    >
      <AppIcon name="heading" :size="13" />
      <span class="editor-top-label">定位</span>
    </button>

    <div
      v-if="outlineOpen"
      class="editor-outline-backdrop"
      aria-hidden="true"
      @click="outlineOpen = false"
    />
    <div v-if="outlineOpen" class="editor-outline-menu" role="menu" aria-label="本章定位">
      <p class="editor-outline-title">{{ outlineHasHeadings ? "跳到标题" : "跳到段落" }}</p>
      <button
        v-for="(entry, index) in outlineEntries"
        :key="`${entry.offset}-${index}`"
        class="editor-outline-item"
        type="button"
        role="menuitem"
        :style="{ '--outline-depth': String(Math.max(0, entry.level - 1)) }"
        @mousedown.prevent
        @click="jumpToOutline(entry)"
      >
        {{ entry.label }}
      </button>
      <p v-if="outlineEntries.length === 0" class="editor-outline-empty">
        这一章还没有标题或段落。
      </p>
    </div>
  </div>
</template>

<style scoped>
.editor-top-controls {
  position: relative;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
}

.editor-top-button {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary);
  /* 与同行的编辑/分栏/预览、文稿/浏览/作品资料同一档（11px）。 */
  font-size: var(--control-font-sm);
  cursor: pointer;
}

.editor-top-button:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.editor-top-button.is-active {
  background: var(--surface-selected, var(--surface-hover));
  color: var(--text-primary);
}

.editor-top-button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.editor-outline-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-popover);
}

.editor-outline-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: var(--z-popover-2);
  display: flex;
  flex-direction: column;
  width: min(320px, 70vw);
  max-height: 320px;
  padding: 6px;
  overflow-y: auto;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-card);
  background: var(--surface-dialog, var(--surface-raised));
  box-shadow: var(--shadow-lg);
  scrollbar-width: thin;
}

.editor-outline-title {
  margin: 2px 6px 6px;
  color: var(--text-tertiary);
  /* 10 → 11：菜单里的分组标题同走信息文字下限。 */
  font-size: var(--control-font-sm);
  font-weight: 650;
  letter-spacing: 0.06em;
}

.editor-outline-item {
  padding: 6px 8px;
  padding-left: calc(8px + var(--outline-depth, 0) * 12px);
  overflow: hidden;
  border: none;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.857143rem;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.editor-outline-item:hover,
.editor-outline-item:focus-visible {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.editor-outline-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.editor-outline-empty {
  margin: 0;
  padding: 16px 10px;
  color: var(--text-tertiary);
  font-size: 0.785714rem;
  text-align: center;
}
</style>

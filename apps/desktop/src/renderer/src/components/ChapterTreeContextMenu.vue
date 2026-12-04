<!-- 章节树右键菜单（2026-12-01）：只负责画与转发，状态与动作住在 useChapterContextMenu。
     父组件用 v-if 控制挂载；这里再 Teleport 到 body，避免侧栏滚动容器裁掉菜单。 -->
<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
import ChapterSplitDialog from "./ChapterSplitDialog.vue";
import type { ChapterContextMenuController } from "../composables/useChapterContextMenu";

const props = defineProps<{ controller: ChapterContextMenuController }>();
</script>

<template>
  <Teleport to="body">
    <div
      class="tree-context-overlay"
      aria-hidden="true"
      @mousedown="props.controller.close()"
      @contextmenu.prevent="props.controller.close()"
    />
    <div
      class="tree-context-menu"
      role="menu"
      :style="{ left: `${props.controller.menu.x}px`, top: `${props.controller.menu.y}px` }"
      @contextmenu.prevent
    >
      <button
        class="tree-context-item"
        type="button"
        role="menuitem"
        @click="props.controller.rename()"
      >
        <AppIcon name="edit" :size="14" />
        <span>改标题</span>
      </button>
      <button
        class="tree-context-item"
        type="button"
        role="menuitem"
        @click="props.controller.renameFile()"
      >
        <AppIcon name="file" :size="14" />
        <span>改文件名</span>
      </button>
      <template v-if="props.controller.menu.kind === 'chapter'">
        <div class="tree-context-divider" role="separator" />
        <button
          class="tree-context-item"
          type="button"
          role="menuitem"
          @click="props.controller.split()"
        >
          <AppIcon name="list" :size="14" />
          <span>拆分本章…</span>
        </button>
        <button
          v-if="props.controller.nextChapter"
          class="tree-context-item"
          :class="{ 'is-confirm': props.controller.mergeConfirm === props.controller.menu.relPath }"
          type="button"
          role="menuitem"
          @click="props.controller.requestMerge()"
        >
          <AppIcon name="arrow-left" :size="14" />
          <span>{{
            props.controller.mergeConfirm === props.controller.menu.relPath
              ? `确认并入「${props.controller.nextChapter.title}」？`
              : `合并到下一章（${props.controller.nextChapter.title}）`
          }}</span>
        </button>
        <button
          class="tree-context-item"
          type="button"
          role="menuitem"
          @click="props.controller.exportChapter()"
        >
          <AppIcon name="download" :size="14" />
          <span>导出本章…</span>
        </button>
      </template>
      <div class="tree-context-divider" role="separator" />
      <button
        class="tree-context-item is-danger"
        type="button"
        role="menuitem"
        @click="props.controller.trash()"
      >
        <AppIcon name="trash" :size="14" />
        <span>移入回收站</span>
      </button>
    </div>
  </Teleport>
  <ChapterSplitDialog
    v-if="props.controller.splitTarget"
    :doc="props.controller.splitTarget"
    @close="props.controller.closeSplit()"
  />
</template>

<style scoped>
.tree-context-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-menu);
}

.tree-context-menu {
  position: fixed;
  z-index: var(--z-menu);
  display: flex;
  flex-direction: column;
  min-width: 196px;
  max-width: 320px;
  padding: 5px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-card);
  background: var(--surface-dialog, var(--surface-raised));
  box-shadow: var(--shadow-lg);
}

.tree-context-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: none;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.857143rem;
  text-align: left;
  cursor: pointer;
}

.tree-context-item:hover,
.tree-context-item:focus-visible {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.tree-context-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.tree-context-item.is-confirm {
  color: var(--warning, #c28b35);
}

.tree-context-item.is-danger:hover,
.tree-context-item.is-danger:focus-visible {
  color: var(--danger, #d64545);
}

.tree-context-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--line-soft);
}
</style>

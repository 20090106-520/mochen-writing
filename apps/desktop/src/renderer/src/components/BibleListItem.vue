<!-- 设定列表的一行：色点 + 名称 + 类型标签 + 更新时间。 -->
<script setup lang="ts">
import type { BibleEntry } from "../stores/useStoryBibleStore";
import { BIBLE_TYPE_LABEL } from "../utils/bible-scope";

defineProps<{
  entry: BibleEntry;
  selected: boolean;
  /** 时间文案由面板算（`formatTime` 只在那一处），这里不复制一份日期口径。 */
  timeText: string;
}>();
const emit = defineEmits<{ select: [entry: BibleEntry] }>();
</script>

<template>
  <button
    :class="['bible-list-item', { 'is-selected': selected }]"
    type="button"
    :style="entry.color ? { '--entry-color': entry.color } : undefined"
    @click="emit('select', entry)"
  >
    <span class="bible-dot" :style="entry.color ? { background: entry.color } : undefined" />
    <span class="bible-item-text">
      <span class="bible-item-title" :title="entry.title">{{ entry.title }}</span>
      <span class="bible-item-meta">
        <span class="bible-type-tag">{{ BIBLE_TYPE_LABEL[entry.type] }}</span>
        <span class="bible-item-time">{{ timeText }}</span>
      </span>
    </span>
  </button>
</template>

<style scoped>
.bible-list-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  background: transparent;
  border: none;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s;
}

.bible-list-item:hover {
  background: color-mix(in srgb, var(--theme-foreground, #1a1c1f) 3%, transparent);
}

.bible-list-item.is-selected {
  background: var(--accent-soft, rgba(74, 118, 196, 0.1));
}

.bible-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--text-muted, #777);
}

.bible-item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bible-item-title {
  font-size: 0.928571rem;
  color: var(--text-primary, #e8e8e8);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bible-item-meta {
  display: flex;
  align-items: center;
  gap: 6px;
}

.bible-type-tag {
  font-size: var(--control-font-sm);
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--theme-foreground, #1a1c1f) 5%, transparent);
  color: var(--text-tertiary, #777);
}

.bible-item-time {
  font-size: var(--control-font-sm);
  color: var(--text-tertiary, #777);
  font-variant-numeric: tabular-nums;
}
</style>

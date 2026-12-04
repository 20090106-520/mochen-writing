<!-- 回收站：删掉的章节与设定都在这儿，可还原或彻底删除（数据通路见 doc-trash 与 story-bible-trash）。 -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRef, watch } from "vue";
import type { TrashEntry } from "@mochen/contracts";
import { useModalFocus } from "../composables/useModalFocus";
import { useTrashStore } from "../stores/useTrashStore";
import { useStoryBibleStore, type BibleTrashEntry } from "../stores/useStoryBibleStore";
import { BIBLE_TYPE_LABEL } from "../utils/bible-scope";
import AppIcon from "./AppIcon.vue";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

const panelRoot = ref<HTMLElement>();
useModalFocus({
  root: panelRoot,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible)
});

const trash = useTrashStore();
const bible = useStoryBibleStore();

/** 本地失败提示（还原失败 / 彻底删除失败）；文档侧还会并上 store 的 error。 */
const docMessage = ref("");
const bibleMessage = ref("");
const docError = computed(() => docMessage.value || trash.error || "");

/** 彻底删除要按两下：第一下把这一行切成「确认」，四秒内再按才真删。 */
const pending = ref<string | null>(null);
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function armPurge(key: string): void {
  if (pendingTimer !== null) clearTimeout(pendingTimer);
  pending.value = key;
  pendingTimer = setTimeout(() => {
    pending.value = null;
    pendingTimer = null;
  }, 4000);
}

function clearMessages(): void {
  docMessage.value = "";
  bibleMessage.value = "";
}

watch(
  () => props.visible,
  (visible) => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    pending.value = null;
    clearMessages();
    if (!visible) return;
    trash.clearError();
    void trash.list();
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (pendingTimer !== null) clearTimeout(pendingTimer);
});

function formatTrashTime(value: string): string {
  if (value === "") return "时间未知";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

async function restoreDoc(entry: TrashEntry): Promise<void> {
  pending.value = null;
  docMessage.value = "";
  if (!(await trash.restore(entry.trashName))) {
    docMessage.value = trash.error ?? "没能还原这一篇。";
  }
}

async function purgeDoc(entry: TrashEntry): Promise<void> {
  const key = `doc:${entry.trashName}`;
  if (pending.value !== key) {
    armPurge(key);
    return;
  }
  pending.value = null;
  docMessage.value = "";
  if (!(await trash.purge(entry.trashName))) {
    docMessage.value = trash.error ?? "没能彻底删除这一篇。";
  }
}

function restoreBible(item: BibleTrashEntry): void {
  pending.value = null;
  const reason = bible.restoreTrashEntry(item.entry.id);
  bibleMessage.value = reason ?? "";
}

function purgeBible(item: BibleTrashEntry): void {
  const key = `bible:${item.entry.id}`;
  if (pending.value !== key) {
    armPurge(key);
    return;
  }
  pending.value = null;
  bibleMessage.value = bible.purgeTrashEntry(item.entry.id) ? "" : "回收站里没有这条设定了。";
}
</script>

<template>
  <div v-if="visible" class="trash-overlay" @click.self="emit('close')">
    <div
      ref="panelRoot"
      class="trash-panel"
      role="dialog"
      aria-modal="true"
      aria-label="回收站"
      tabindex="-1"
    >
      <header class="trash-header">
        <div class="trash-header-left">
          <AppIcon name="trash" :size="16" />
          <h3>回收站</h3>
        </div>
        <button
          class="icon-btn"
          type="button"
          aria-label="关闭回收站"
          title="关闭回收站"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </header>

      <p class="trash-hint">
        删除是移进这里，不是立刻消失。还原会回到原位置；「彻底删除」按两下才生效，之后不可恢复。
      </p>

      <p v-if="docError" class="trash-error" role="alert">{{ docError }}</p>
      <p v-if="bibleMessage" class="trash-error" role="alert">{{ bibleMessage }}</p>
      <p v-if="bible.trashSaveError" class="trash-error" role="alert">
        {{ bible.trashSaveError }}
      </p>

      <section class="trash-section">
        <h4 class="trash-section-title">
          章节文稿<span>{{ trash.entries.length }}</span>
        </h4>
        <p v-if="trash.entries.length === 0" class="trash-empty">没有删掉的章节。</p>
        <ul v-else class="trash-list">
          <li v-for="entry in trash.entries" :key="entry.trashName" class="trash-row">
            <div class="trash-row-main">
              <span class="trash-row-title">{{ entry.title }}</span>
              <span class="trash-row-meta">原位置：{{ entry.relPath }}</span>
              <span class="trash-row-meta">删除于 {{ formatTrashTime(entry.trashedAt) }}</span>
            </div>
            <div class="trash-row-actions">
              <button
                class="trash-btn"
                type="button"
                :disabled="trash.busy"
                @click="restoreDoc(entry)"
              >
                还原
              </button>
              <button
                class="trash-btn is-danger"
                type="button"
                :disabled="trash.busy"
                @click="purgeDoc(entry)"
              >
                {{ pending === `doc:${entry.trashName}` ? "确认彻底删除" : "彻底删除" }}
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section class="trash-section">
        <h4 class="trash-section-title">
          设定条目<span>{{ bible.recentTrashEntries.length }}</span>
        </h4>
        <p v-if="bible.recentTrashEntries.length === 0" class="trash-empty">没有删掉的设定。</p>
        <ul v-else class="trash-list">
          <li v-for="item in bible.recentTrashEntries" :key="item.entry.id" class="trash-row">
            <div class="trash-row-main">
              <span class="trash-row-title">{{ item.entry.title }}</span>
              <span class="trash-row-meta">原位置：{{ BIBLE_TYPE_LABEL[item.entry.type] }}</span>
              <span class="trash-row-meta">删除于 {{ formatTrashTime(item.trashedAt) }}</span>
            </div>
            <div class="trash-row-actions">
              <button class="trash-btn" type="button" @click="restoreBible(item)">还原</button>
              <button class="trash-btn is-danger" type="button" @click="purgeBible(item)">
                {{ pending === `bible:${item.entry.id}` ? "确认彻底删除" : "彻底删除" }}
              </button>
            </div>
          </li>
        </ul>
      </section>

      <footer class="trash-footer">
        <span><kbd>Esc</kbd> 关闭</span>
      </footer>
    </div>
  </div>
</template>

<style scoped src="../styles/trash-panel.css"></style>

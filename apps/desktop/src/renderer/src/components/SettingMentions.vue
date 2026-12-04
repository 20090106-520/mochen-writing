<!-- 正文上方的「本篇设定」：这一篇提到了哪些设定，悬停看卡片，点开进设定详情。 -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { splitFrontmatter } from "@mochen/contracts";
import { useBookStore } from "../stores/useBookStore";
import { useLayoutStore } from "../stores/layoutStore";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { BIBLE_TYPE_LABEL } from "../utils/bible-scope";
import {
  chaptersMentioning,
  entryIntro,
  mentionsInText,
  settingAtOffset,
  type BibleMention,
  type ChapterText
} from "../utils/bible-mentions";
import { loadAllDocContents } from "../utils/doc-checkup";

const props = defineProps<{ editor: HTMLTextAreaElement | null }>();

const book = useBookStore();
const bible = useStoryBibleStore();
const layout = useLayoutStore();

/** 只扫正文：frontmatter 里的书名不是作者写的字，不能算「本篇提到」。 */
const body = computed(() => (book.draft ? splitFrontmatter(book.draft).body : ""));

const mentions = computed<BibleMention[]>(() => mentionsInText(bible.activeEntries, body.value));
const visible = computed(
  () => book.activeDocTab !== null && !book.docLoading && mentions.value.length > 0
);

/** 光标所在（或刚打完）的那个设定——点一下正文，对应的 chip 就亮。 */
const cursorEntryId = ref<string | null>(null);
function syncCursor(): void {
  const el = props.editor;
  if (el === null) {
    cursorEntryId.value = null;
    return;
  }
  const hit = settingAtOffset(bible.activeEntries, book.draft, el.selectionStart);
  cursorEntryId.value = hit?.id ?? null;
}

watch(
  () => props.editor,
  (el, previous) => {
    for (const target of [previous, el]) {
      target?.removeEventListener("pointerup", syncCursor);
      target?.removeEventListener("keyup", syncCursor);
    }
    el?.addEventListener("pointerup", syncCursor);
    el?.addEventListener("keyup", syncCursor);
    syncCursor();
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  const el = props.editor;
  el?.removeEventListener("pointerup", syncCursor);
  el?.removeEventListener("keyup", syncCursor);
});

/** 悬停卡片里的「全书几章提到」：第一次悬停才读全书，之后复用。 */
const hoveredId = ref<string | null>(null);
const hovered = computed(
  () => mentions.value.find((row) => row.entry.id === hoveredId.value)?.entry ?? null
);
const allChapters = ref<ChapterText[]>([]);
const chaptersLoaded = ref(false);
const chaptersLoading = ref(false);

async function loadChapters(): Promise<void> {
  if (chaptersLoaded.value || chaptersLoading.value) return;
  const docs = book.docs.filter((doc) => doc.kind === "chapter");
  chaptersLoading.value = true;
  try {
    const loaded = await loadAllDocContents(docs);
    allChapters.value = loaded.map((doc) => ({
      relPath: doc.relPath,
      title: doc.title,
      content: doc.content
    }));
    chaptersLoaded.value = true;
  } finally {
    chaptersLoading.value = false;
  }
}

watch(hovered, (entry) => {
  if (entry !== null) void loadChapters();
});
// 章节增删后缓存的全文清单就旧了，下一次悬停重读。
watch(
  () => book.docs.length,
  () => {
    chaptersLoaded.value = false;
    allChapters.value = [];
  }
);

const intro = computed(() => (hovered.value === null ? "" : entryIntro(hovered.value)));
const relatedLabel = computed(() => {
  if (chaptersLoading.value) return "关联章节：读取中…";
  if (!chaptersLoaded.value) return "关联章节：悬停后统计";
  if (hovered.value === null) return "";
  const count = chaptersMentioning(hovered.value, allChapters.value).length;
  return count === 0 ? "正文里还没有别的章提到它" : `全书 ${count} 章提到它`;
});

function openEntry(id: string): void {
  layout.requestStoryBible(id);
}
</script>

<template>
  <section v-if="visible" class="setting-mentions" aria-label="本篇提到的设定">
    <span class="setting-mentions-label">本篇设定</span>
    <div class="setting-mentions-chips">
      <button
        v-for="row in mentions"
        :key="row.entry.id"
        :class="['setting-chip', { 'is-cursor': cursorEntryId === row.entry.id }]"
        type="button"
        :title="`${row.entry.title}（${BIBLE_TYPE_LABEL[row.entry.type]}）· 本篇 ${row.count} 次`"
        @mouseenter="hoveredId = row.entry.id"
        @mouseleave="hoveredId = null"
        @focus="hoveredId = row.entry.id"
        @blur="hoveredId = null"
        @click="openEntry(row.entry.id)"
      >
        <span
          class="setting-chip-dot"
          :style="row.entry.color ? { background: row.entry.color } : undefined"
        />
        {{ row.entry.title }}
        <span class="setting-chip-count">{{ row.count }}</span>
      </button>
    </div>

    <div v-if="hovered" class="setting-card" role="tooltip">
      <div class="setting-card-head">
        <strong class="setting-card-title">{{ hovered.title }}</strong>
        <span class="setting-card-type">{{ BIBLE_TYPE_LABEL[hovered.type] }}</span>
      </div>
      <p v-if="hovered.aliases?.length" class="setting-card-line">
        别名：{{ hovered.aliases.join("、") }}
      </p>
      <p v-if="intro" class="setting-card-line">{{ intro }}</p>
      <p class="setting-card-line setting-card-related">{{ relatedLabel }}</p>
      <p class="setting-card-hint">点击 chip 打开设定详情</p>
    </div>
  </section>
</template>

<style scoped>
.setting-mentions {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-light, rgba(255, 255, 255, 0.06));
  background: var(--surface-main);
}

.setting-mentions-label {
  font-size: 0.714286rem;
  color: var(--text-muted, #777);
  flex-shrink: 0;
}

.setting-mentions-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.setting-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-light, rgba(255, 255, 255, 0.08));
  background: transparent;
  color: var(--text-secondary, #555);
  font-size: 0.785714rem;
  cursor: pointer;
}

.setting-chip:hover,
.setting-chip.is-cursor {
  background: var(--accent-soft, rgba(74, 118, 196, 0.1));
  color: var(--text-primary, #e8e8e8);
}

.setting-chip.is-cursor {
  border-color: color-mix(in srgb, var(--accent, #4a76c4) 45%, transparent);
}

.setting-chip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-muted, #777);
}

.setting-chip-count {
  font-size: 0.714286rem;
  color: var(--text-muted, #777);
}

.setting-card {
  position: absolute;
  top: calc(100% + 4px);
  left: 8px;
  z-index: var(--z-raise-6);
  width: min(320px, calc(100% - 24px));
  padding: 8px 10px;
  border-radius: var(--radius-card);
  border: 1px solid var(--line-soft, rgba(255, 255, 255, 0.1));
  background: var(--surface-raised);
  box-shadow: var(--shadow-sm);
  pointer-events: none;
}

.setting-card-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 4px;
}

.setting-card-title {
  font-size: 0.857143rem;
  color: var(--text-primary, #e8e8e8);
}

.setting-card-type {
  font-size: 0.714286rem;
  color: var(--text-muted, #777);
}

.setting-card-line {
  margin: 0;
  font-size: 0.785714rem;
  line-height: 1.5;
  color: var(--text-secondary, #555);
}

.setting-card-hint {
  margin: 4px 0 0;
  font-size: 0.714286rem;
  color: var(--text-muted, #777);
}
</style>

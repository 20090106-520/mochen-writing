<!-- 设定详情里的「关联章节」：正文里提到这条设定的章节（点击直达）。 -->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { BibleEntry } from "../stores/useStoryBibleStore";
import { useBookStore } from "../stores/useBookStore";
import { loadAllDocContents } from "../utils/doc-checkup";
import { chaptersMentioning, type ChapterText } from "../utils/bible-mentions";
import PanelSkeleton from "./PanelSkeleton.vue";

const props = defineProps<{ entry: BibleEntry }>();
const emit = defineEmits<{ close: [] }>();

const book = useBookStore();
const chapters = ref<ChapterText[]>([]);
const loading = ref(false);
const loadedKey = ref("");

const chapterDocs = computed(() => book.docs.filter((doc) => doc.kind === "chapter"));

/**
 * 全书正文只读一次：按「章节清单」缓存，换一条设定不重读。
 * 新增/删除章节后清单变了才重读（key 里就是 relPath 全序）。
 */
async function ensureLoaded(): Promise<void> {
  const key = chapterDocs.value.map((doc) => doc.relPath).join("|");
  if (key === loadedKey.value) return;
  loading.value = true;
  try {
    const loaded = await loadAllDocContents(chapterDocs.value);
    chapters.value = loaded.map((doc) => ({
      relPath: doc.relPath,
      title: doc.title,
      content: doc.content
    }));
    loadedKey.value = key;
  } finally {
    loading.value = false;
  }
}

watch(
  chapterDocs,
  () => {
    void ensureLoaded();
  },
  { immediate: true }
);

// 换一条设定要按新名字重算行；章清单没变时不重读盘（缓存键在上面）。
const rows = computed(() => chaptersMentioning(props.entry, chapters.value));

function open(relPath: string): void {
  void book.openDocTab(relPath);
  emit("close");
}
</script>

<template>
  <section class="bible-related" aria-label="提到这条设定的章节">
    <div class="bible-related-head">
      <span>关联章节</span>
      <span v-if="rows.length > 0" class="bible-related-count">{{ rows.length }} 章</span>
    </div>
    <PanelSkeleton v-if="loading" :lines="3" label="正在读全书正文…" />
    <p v-else-if="chapterDocs.length === 0" class="bible-related-empty">这本书还没有章节。</p>
    <p v-else-if="rows.length === 0" class="bible-related-empty">正文里还没提到它。</p>
    <div v-else class="bible-related-list">
      <button
        v-for="row in rows"
        :key="row.relPath"
        class="bible-related-row"
        type="button"
        :title="`打开《${row.title}》`"
        @click="open(row.relPath)"
      >
        <span class="bible-related-title">{{ row.title }}</span>
        <span class="bible-related-times">{{ row.count }} 次</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.bible-related {
  margin: 0 0 14px;
  border: 1px solid var(--border-light, rgba(255, 255, 255, 0.06));
  border-radius: 8px;
  overflow: hidden;
}

.bible-related-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  font-size: 0.785714rem;
  color: var(--text-muted, #777);
  background: color-mix(in srgb, var(--theme-foreground, #1a1c1f) 3%, transparent);
}

.bible-related-count {
  font-size: 0.714286rem;
}

.bible-related-empty {
  margin: 0;
  padding: 8px 12px;
  font-size: 0.785714rem;
  color: var(--text-muted, #777);
}

.bible-related-list {
  display: flex;
  flex-direction: column;
}

.bible-related-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  background: transparent;
  border: none;
  text-align: left;
  font-size: 0.857143rem;
  color: var(--text-primary, #e8e8e8);
  cursor: pointer;
}

.bible-related-row:hover {
  background: var(--accent-soft, rgba(74, 118, 196, 0.1));
}

.bible-related-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bible-related-times {
  flex-shrink: 0;
  font-size: 0.714286rem;
  color: var(--text-muted, #777);
}
</style>

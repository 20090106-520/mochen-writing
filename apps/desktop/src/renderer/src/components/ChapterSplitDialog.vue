<!-- 拆分本章（2026-12-01）：章节树右键菜单的第二项。
     只做两件事：把「切在哪」摆成一张可点的清单，并把新章名字交给用户确认。
     真正的读盘 / 建新章 / 截断原章全在 book.splitChapterAt 那一条通路里。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { DocRef } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import { splitChapterAt } from "../stores/book-chapter-ops";
import { useModalFocus } from "../composables/useModalFocus";
import { useDialogMotion } from "../composables/useDialogMotion";
import { extractDocOutline } from "../utils/doc-outline";
import { defaultSplitTitle, splitChapterText } from "../utils/chapter-ops";

const props = defineProps<{ doc: DocRef }>();
const emit = defineEmits<{ close: [] }>();

const book = useBookStore();
const dialogRoot = ref<HTMLElement>();
useModalFocus({ root: dialogRoot, close: () => emit("close") });
useDialogMotion({ root: dialogRoot });

const loading = ref(true);
const content = ref("");
const selectedIndex = ref(0);
const title = ref(defaultSplitTitle(props.doc.title));
const busy = ref(false);
const error = ref("");

/**
 * 可用的切点：标题与段落起点，且必须真的能切出两段正文
 * （`splitChapterText` 是落盘那一步用的同一个判定，这里提前筛掉切不动的点）。
 */
const anchors = computed(() =>
  extractDocOutline(content.value, 400)
    .filter((entry) => entry.offset > 0)
    .filter((entry) => splitChapterText(content.value, entry.offset) !== null)
);

const selected = computed(() => anchors.value[selectedIndex.value] ?? null);
const selectedChars = computed(() => {
  const entry = selected.value;
  if (entry === null) return { head: 0, tail: 0 };
  return {
    head: content.value.slice(0, entry.offset).trim().length,
    tail: content.value.slice(entry.offset).trim().length
  };
});

onMounted(async () => {
  try {
    if (book.activeDocTab === props.doc.relPath && book.dirty) {
      content.value = book.draft;
    } else {
      content.value = (await window.mochen.readDoc(props.doc.relPath)).content;
    }
  } catch {
    error.value = "读不出这一章的正文，没法拆分。";
  } finally {
    loading.value = false;
  }
});

async function confirm(): Promise<void> {
  const entry = selected.value;
  if (entry === null || busy.value) return;
  busy.value = true;
  const ok = await splitChapterAt(book, props.doc.relPath, entry.offset, title.value);
  busy.value = false;
  if (ok) emit("close");
  else error.value = book.notice;
}
</script>

<template>
  <Teleport to="body">
    <div class="dialog-backdrop" @mousedown.self="emit('close')">
      <section
        ref="dialogRoot"
        class="workspace-dialog split-chapter-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-chapter-title"
        tabindex="-1"
      >
        <header>
          <div>
            <span class="dialog-eyebrow">章节</span>
            <h2 id="split-chapter-title">拆分「{{ doc.title }}」</h2>
          </div>
          <button class="dialog-close" type="button" aria-label="关闭拆分" @click="emit('close')">
            <AppIcon name="close" :size="14" />
          </button>
        </header>

        <div class="dialog-content">
          <label class="split-title-field">
            <span>新章标题</span>
            <input v-model="title" type="text" aria-label="新章标题" />
          </label>

          <p v-if="loading" class="split-hint">正在读这一章的正文…</p>
          <template v-else>
            <p v-if="anchors.length === 0" class="split-hint">
              这一章还没有可用的切点（至少要有一段以上的正文）。
            </p>
            <div v-else class="split-anchor-list" role="listbox" aria-label="拆分位置">
              <button
                v-for="(anchor, index) in anchors"
                :key="`${anchor.offset}-${index}`"
                class="split-anchor"
                :class="{ 'is-active': index === selectedIndex }"
                type="button"
                role="option"
                :aria-selected="index === selectedIndex"
                @click="selectedIndex = index"
              >
                <span class="split-anchor-label">{{ anchor.label }}</span>
                <span class="split-anchor-kind">
                  {{ anchor.kind === "heading" ? "标题" : "段落" }}
                </span>
              </button>
            </div>
            <p v-if="selected" class="split-hint">
              从这里切开：前半段约 {{ selectedChars.head }} 字留在原章，后半段约
              {{ selectedChars.tail }} 字进入新章。
            </p>
          </template>

          <p v-if="error" class="split-error">{{ error }}</p>
        </div>

        <div class="dialog-actions">
          <button class="dialog-secondary-button" type="button" @click="emit('close')">取消</button>
          <button
            class="dialog-primary-button"
            type="button"
            :disabled="busy || loading || selected === null || title.trim() === ''"
            @click="confirm"
          >
            {{ busy ? "拆分中…" : "拆分" }}
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

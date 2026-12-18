<!-- 设定记忆复核（2026-12-15）：对应长期记忆类插件里最实用的一件事——
     扫一遍全书章节，看设定库里哪些条目从未出现或很久没露面，哪些被反复提到。
     统计判定全在 utils/setting-memory-review；这一层只管读章、摆表与把复核清单填进输入框。 -->
<script setup lang="ts">
import { computed, ref, toRef, watch } from "vue";
import { splitFrontmatter } from "@mochen/contracts";
import { useModalFocus } from "../composables/useModalFocus";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { BIBLE_TYPE_LABEL } from "../utils/bible-scope";
import {
  MEMORY_STATUS_LABEL,
  NO_BIBLE_FOR_MEMORY,
  NO_CHAPTER_FOR_MEMORY,
  formatMemoryPrompt,
  reviewSettingMemory,
  type MemoryChapterInput
} from "../utils/setting-memory-review";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: []; apply: [text: string, title: string] }>();

const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

const book = useBookStore();
const bible = useStoryBibleStore();
const bookKey = computed(() => book.meta?.id ?? book.rootPath ?? "no-book");
const status = ref<"idle" | "loading" | "ok" | "no-bible" | "no-chapter">("idle");
const chapters = ref<MemoryChapterInput[]>([]);
const failedChapters = ref(0);

const report = computed(() =>
  reviewSettingMemory(
    bible.activeEntries.map((entry) => ({
      id: entry.id,
      type: entry.type,
      title: entry.title,
      content: entry.content,
      aliases: entry.aliases
    })),
    chapters.value
  )
);

let token = 0;
async function load(): Promise<void> {
  const current = ++token;
  chapters.value = [];
  failedChapters.value = 0;
  if (bible.activeEntries.length === 0) {
    status.value = "no-bible";
    return;
  }
  const chapterDocs = book.docs.filter((doc) => doc.kind === "chapter");
  if (chapterDocs.length === 0) {
    status.value = "no-chapter";
    return;
  }
  status.value = "loading";
  const results = await Promise.allSettled(
    chapterDocs.map(async (doc) => {
      const loaded = await window.mochen.readDoc(doc.relPath);
      return {
        relPath: doc.relPath,
        title: doc.title,
        content: splitFrontmatter(loaded.content).body
      };
    })
  );
  if (current !== token) return;
  const loadedChapters: MemoryChapterInput[] = [];
  let failed = 0;
  for (const result of results) {
    if (result.status === "fulfilled") loadedChapters.push(result.value);
    else failed += 1;
  }
  chapters.value = loadedChapters;
  failedChapters.value = failed;
  status.value = loadedChapters.length === 0 ? "no-chapter" : "ok";
}

watch(
  () => [props.visible, bookKey.value],
  () => {
    if (!props.visible) return;
    void load();
  },
  { immediate: true }
);

const note = computed(() => {
  switch (status.value) {
    case "no-bible":
      return NO_BIBLE_FOR_MEMORY;
    case "no-chapter":
      return NO_CHAPTER_FOR_MEMORY;
    case "loading":
      return "正在逐章扫设定条目…";
    default:
      return "";
  }
});
const ready = computed(() => status.value === "ok");
const failedNote = computed(() =>
  failedChapters.value > 0 ? `有 ${failedChapters.value} 章正文没读出来，本次复核不含它们。` : ""
);

function apply(): void {
  if (!ready.value) return;
  emit("apply", formatMemoryPrompt(report.value), "设定记忆复核");
  emit("close");
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="setting-memory-overlay assist-overlay"
      @mousedown.self="emit('close')"
    >
      <section
        ref="root"
        class="setting-memory-panel assist-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setting-memory-title"
        tabindex="-1"
      >
        <header class="setting-memory-header assist-head">
          <div class="assist-head-main">
            <span class="assist-glyph"><AppIcon name="brain" :size="18" /></span>
            <div class="assist-titles">
              <h3 id="setting-memory-title">设定记忆复核</h3>
              <p v-if="ready">
                全书 {{ report.chapterCount }} 章 · 设定 {{ report.entryCount }} 条 · 共提及
                {{ report.totalMentions }} 次
              </p>
              <p v-else>扫全书章节，找出从未出现或久未露面的设定</p>
            </div>
          </div>
          <div class="setting-memory-actions assist-head-actions">
            <button
              class="setting-memory-apply assist-primary"
              type="button"
              :disabled="!ready"
              @click="apply"
            >
              <AppIcon name="sparkles" :size="14" />
              <span>复核清单填入输入框</span>
            </button>
            <button
              class="setting-memory-close assist-close"
              type="button"
              aria-label="关闭设定记忆复核"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="16" />
            </button>
          </div>
        </header>

        <div class="setting-memory-body">
          <div v-if="!ready" class="assist-empty setting-memory-empty">
            <span class="assist-empty-icon"><AppIcon name="brain" :size="16" /></span>
            <strong>{{
              status === "loading" ? "正在逐章核对设定" : "暂时没有可复核的设定"
            }}</strong>
            <span>{{ note || "还没读到章节。" }}</span>
          </div>

          <template v-else>
            <p v-if="failedNote !== ''" class="setting-memory-note">{{ failedNote }}</p>

            <section class="setting-memory-stats">
              <div class="setting-memory-stat is-never">
                <span class="setting-memory-stat-label">从未出现</span>
                <strong>{{ report.neverCount }}</strong>
                <span class="setting-memory-stat-sub">正文里一次都没提到</span>
              </div>
              <div class="setting-memory-stat is-forgotten">
                <span class="setting-memory-stat-label">久未出场</span>
                <strong>{{ report.forgottenCount }}</strong>
                <span class="setting-memory-stat-sub">超过 {{ report.threshold }} 章没露面</span>
              </div>
              <div class="setting-memory-stat is-recent">
                <span class="setting-memory-stat-label">近期常用</span>
                <strong>{{ report.topUsed.length }}</strong>
                <span class="setting-memory-stat-sub">最近章节里常被提到</span>
              </div>
            </section>

            <section class="setting-memory-card">
              <header class="setting-memory-card-head">
                <h4>需要复核的设定</h4>
                <span class="setting-memory-count">{{ report.attention.length }} 条</span>
              </header>
              <ul v-if="report.attention.length > 0" class="setting-memory-list">
                <li v-for="item in report.attention" :key="item.id">
                  <span
                    class="setting-memory-badge"
                    :class="{ 'is-never': item.status === 'never' }"
                  >
                    {{ MEMORY_STATUS_LABEL[item.status] }}
                  </span>
                  <strong>{{ item.title }}</strong>
                  <span class="setting-memory-type">{{ BIBLE_TYPE_LABEL[item.type] }}</span>
                  <span class="setting-memory-meta">
                    {{
                      item.hits === 0
                        ? "正文里一次都没提到"
                        : `出现 ${item.hits} 次，最后一次在《${item.lastChapterTitle}》，之后已过 ${item.chaptersSinceLast} 章`
                    }}
                  </span>
                </li>
              </ul>
              <p v-else class="setting-memory-ok">
                <span class="setting-memory-ok-icon"><AppIcon name="check" :size="15" /></span>
                <span>所有设定条目最近都在正文里露过面——没有明显被遗忘的设定。</span>
              </p>
            </section>

            <section class="setting-memory-card">
              <header class="setting-memory-card-head">
                <h4>近期最常被提到</h4>
                <span class="setting-memory-count">前 {{ report.topUsed.length }} 条</span>
              </header>
              <ul v-if="report.topUsed.length > 0" class="setting-memory-list">
                <li v-for="(item, index) in report.topUsed" :key="item.id">
                  <span class="setting-memory-rank">{{ index + 1 }}</span>
                  <strong>{{ item.title }}</strong>
                  <span class="setting-memory-type">{{ BIBLE_TYPE_LABEL[item.type] }}</span>
                  <span class="setting-memory-meta">
                    {{ item.hits }} 次 · 最近在《{{ item.lastChapterTitle }}》
                  </span>
                </li>
              </ul>
              <p v-else class="setting-memory-ok is-muted">
                <span class="setting-memory-ok-icon"><AppIcon name="info" :size="15" /></span>
                <span>还没有哪条设定在正文里出现过——可以在正文里写出它们的名字和别名。</span>
              </p>
            </section>
          </template>
        </div>

        <footer class="setting-memory-footer assist-foot">
          <span>只按名称与别名做出现次数统计，不下剧情判断</span>
          <span v-if="ready">全书 {{ report.chapterCount }} 章已扫完</span>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./setting-memory-panel.css"></style>

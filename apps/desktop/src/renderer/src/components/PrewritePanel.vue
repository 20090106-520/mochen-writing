<!-- 开写前取齐（2026-12-15）：落笔前要摆在手边的四样——
     上一章承接口 / 待回收伏笔 / 人物卡 / 用语规范（可编辑，按书保存）。
     对应 siweina/dsh-novel-writer 的开写前取齐；不调模型，只读既有台账与文稿。
     点「取齐并填入输入框」→ 把四样拼成一段简报交给 App.vue 的 prefillComposer。 -->
<script setup lang="ts">
import { computed, ref, toRef, watch } from "vue";
import { useModalFocus } from "../composables/useModalFocus";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { chapterTail, TAIL_CHAR_LIMIT, TAIL_SENTENCE_LIMIT } from "../utils/chapter-reference";
import {
  buildPrewriteBrief,
  characterSummaryOf,
  type PrewriteCharacter
} from "../utils/prewrite-brief";
import {
  EMPTY_STYLE_GUIDE,
  STYLE_GUIDE_FIELDS,
  readStyleGuide,
  styleGuidePreferenceStorage,
  writeStyleGuide,
  type StyleGuide,
  type StyleGuideField
} from "../utils/style-guide";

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
const styleGuide = ref<StyleGuide>({ ...EMPTY_STYLE_GUIDE });
const chapterTitle = ref("");
const prevTitle = ref("");
const prevTail = ref("");
const tailStatus = ref<"idle" | "loading" | "ok" | "none" | "empty" | "unreadable">("idle");

const characters = computed<PrewriteCharacter[]>(() => {
  const fromBible = bible.activeEntries
    .filter((entry) => entry.type === "character")
    .map((entry) => ({
      title: entry.title,
      summary: characterSummaryOf(
        entry.role === undefined || entry.role.trim() === ""
          ? entry.content
          : `${entry.role}。${entry.content}`
      )
    }));
  if (fromBible.length > 0) return fromBible;
  return book.docs
    .filter((doc) => doc.kind === "character")
    .map((doc) => ({ title: doc.title, summary: "" }));
});

const foreshadows = computed(() =>
  book.foreshadowRows
    .filter((row) => row.tone === "pending")
    .map((row) => ({ title: row.title, plantedIn: row.plantedIn }))
);

const brokenCount = computed(
  () => book.foreshadowRows.filter((row) => row.tone === "broken").length
);

const tailDisplay = computed(() => {
  switch (tailStatus.value) {
    case "loading":
      return "正在读上一章收尾…";
    case "none":
      return "（这是第一章，前面没有可接的上文）";
    case "empty":
      return "（上一章正文是空的，接不上话头）";
    case "unreadable":
      return "（上一章正文没读出来）";
    case "ok":
      return prevTail.value;
    default:
      return "";
  }
});

const canApply = computed(() => book.meta !== null);

let reloadToken = 0;

async function reload(): Promise<void> {
  const token = ++reloadToken;
  styleGuide.value = readStyleGuide(styleGuidePreferenceStorage(), bookKey.value);
  const chapters = book.docs.filter((doc) => doc.kind === "chapter");
  const active = chapters.find((doc) => doc.relPath === book.activeDocTab) ?? null;
  const target = active ?? chapters.at(-1) ?? null;
  chapterTitle.value = target?.title ?? "";
  prevTitle.value = "";
  prevTail.value = "";
  tailStatus.value = "idle";
  if (target === null) {
    tailStatus.value = "none";
    return;
  }
  const index = chapters.findIndex((doc) => doc.relPath === target.relPath);
  const prev = index > 0 ? chapters[index - 1] : undefined;
  if (prev === undefined) {
    tailStatus.value = "none";
    return;
  }
  prevTitle.value = prev.title;
  tailStatus.value = "loading";
  try {
    const loaded = await window.mochen.readDoc(prev.relPath);
    if (token !== reloadToken) return;
    const tail = chapterTail(loaded.content, TAIL_SENTENCE_LIMIT, TAIL_CHAR_LIMIT);
    if (tail === "") {
      tailStatus.value = "empty";
      return;
    }
    prevTail.value = tail;
    tailStatus.value = "ok";
  } catch {
    if (token === reloadToken) tailStatus.value = "unreadable";
  }
}

watch(
  () => [
    props.visible,
    bookKey.value,
    book.activeDocTab,
    book.docs.length,
    book.foreshadowRows.length
  ],
  () => {
    if (props.visible) void reload();
  },
  { immediate: true }
);

function updateField(field: StyleGuideField, event: Event): void {
  const value = (event.target as HTMLTextAreaElement | HTMLInputElement).value;
  styleGuide.value = { ...styleGuide.value, [field]: value };
  writeStyleGuide(styleGuidePreferenceStorage(), bookKey.value, styleGuide.value);
}

const briefText = computed(() =>
  buildPrewriteBrief({
    chapterTitle: chapterTitle.value,
    prevChapterTitle: prevTitle.value,
    prevTail: tailStatus.value === "ok" ? prevTail.value : "",
    foreshadows: foreshadows.value,
    characters: characters.value,
    styleGuide: styleGuide.value
  })
);

function apply(): void {
  emit("apply", briefText.value, chapterTitle.value.trim() || "开写前取齐");
  emit("close");
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="prewrite-overlay assist-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="prewrite-panel assist-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prewrite-title"
        tabindex="-1"
      >
        <header class="prewrite-header assist-head">
          <div class="assist-head-main">
            <span class="assist-glyph"><AppIcon name="book" :size="18" /></span>
            <div class="assist-titles">
              <h3 id="prewrite-title">开写前取齐</h3>
              <p>上一章承接口 · 待回收伏笔 · 人物卡 · 用语规范</p>
            </div>
          </div>
          <div class="prewrite-header-actions assist-head-actions">
            <button
              class="prewrite-apply assist-primary"
              type="button"
              :disabled="!canApply"
              @click="apply"
            >
              <AppIcon name="sparkles" :size="14" />
              <span>取齐并填入输入框</span>
            </button>
            <button
              class="prewrite-close assist-close"
              type="button"
              aria-label="关闭开写前取齐"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="16" />
            </button>
          </div>
        </header>

        <div class="prewrite-body">
          <p class="prewrite-context">
            <AppIcon name="info" :size="14" />
            <span v-if="chapterTitle">为《{{ chapterTitle }}》备齐四样，落笔前先摆在手边</span>
            <span v-else>还没打开章节——先选一章，或直接拿这四样写新章</span>
          </p>

          <section class="prewrite-card">
            <header class="prewrite-card-head">
              <span class="prewrite-step">01</span>
              <h4>上一章承接口</h4>
              <em v-if="prevTitle">《{{ prevTitle }}》收尾</em>
            </header>
            <p class="prewrite-tail" :class="{ 'is-placeholder': tailStatus !== 'ok' }">
              {{ tailDisplay || "（还没有上一章）" }}
            </p>
          </section>

          <section class="prewrite-card">
            <header class="prewrite-card-head">
              <span class="prewrite-step">02</span>
              <h4>待回收伏笔</h4>
              <em>{{ foreshadows.length }} 条</em>
            </header>
            <ul v-if="foreshadows.length > 0" class="prewrite-list">
              <li v-for="row in foreshadows" :key="row.title + row.plantedIn">
                <span class="prewrite-bullet" aria-hidden="true" />
                <strong>{{ row.title }}</strong>
                <span v-if="row.plantedIn !== ''">埋于 {{ row.plantedIn }}</span>
              </li>
            </ul>
            <p v-else class="prewrite-empty">台账里没有待回收的伏笔。</p>
            <p v-if="brokenCount > 0" class="prewrite-warn">
              另有 {{ brokenCount }} 条伏笔的状态字段写坏了，台账认不出它们，先去看一眼。
            </p>
          </section>

          <section class="prewrite-card">
            <header class="prewrite-card-head">
              <span class="prewrite-step">03</span>
              <h4>人物卡</h4>
              <em>{{ characters.length }} 人</em>
            </header>
            <ul v-if="characters.length > 0" class="prewrite-people">
              <li v-for="one in characters" :key="one.title" class="prewrite-person">
                <span class="prewrite-avatar" aria-hidden="true">{{ one.title.slice(0, 1) }}</span>
                <div class="prewrite-person-main">
                  <strong>{{ one.title }}</strong>
                  <span v-if="one.summary !== ''">{{ one.summary }}</span>
                </div>
              </li>
            </ul>
            <p v-else class="prewrite-empty">设定库里还没有人物卡。</p>
          </section>

          <section class="prewrite-card">
            <header class="prewrite-card-head">
              <span class="prewrite-step">04</span>
              <h4>用语规范</h4>
              <em>跟着这本书存，写简报时自动带上</em>
            </header>
            <div class="prewrite-fields">
              <label v-for="field in STYLE_GUIDE_FIELDS" :key="field.key" class="prewrite-field">
                <span>{{ field.label }}</span>
                <textarea
                  class="assist-textarea"
                  rows="2"
                  :value="styleGuide[field.key]"
                  :placeholder="field.placeholder"
                  @input="updateField(field.key, $event)"
                />
              </label>
            </div>
          </section>
        </div>

        <footer class="prewrite-footer assist-foot">
          <span>只填输入框空着的情况，不覆盖你正在写的字</span>
          <span>共 {{ foreshadows.length }} 条伏笔 · {{ characters.length }} 张人物卡</span>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./prewrite-panel.css"></style>

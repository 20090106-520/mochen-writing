<!-- 审校 + 考据（2026-12-15）：对应 lifangjin/dsh-maoying 的「审校 / 考据」两帮手。
     审校读当前章：本地打分（reviewReport）+ 去 AI 味词表命中（findAiSlop），不调模型；
     考据只从正文抽「值得核一下」的线索（纪年/职官/地名/度量/书名/缩写），不下真伪判断。
     两页都可把清单填入输入框，交给助手逐条处理。 -->
<script setup lang="ts">
import { computed, ref, toRef, watch } from "vue";
import { splitFrontmatter } from "@mochen/contracts";
import { useModalFocus } from "../composables/useModalFocus";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import {
  NO_CHAPTER_FOR_REVIEW,
  RESEARCH_CATEGORY_LABELS,
  extractResearchItems,
  formatResearchPrompt,
  formatReviewPrompt,
  reviewChapter
} from "../utils/critique-research";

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
const bookKey = computed(() => book.meta?.id ?? book.rootPath ?? "no-book");
const tab = ref<"review" | "audit">("review");
const status = ref<"idle" | "loading" | "ok" | "no-chapter" | "empty" | "unreadable">("idle");
const chapterTitle = ref("");
const content = ref("");
const extra = ref("");

const review = computed(() => reviewChapter(content.value));
const researchItems = computed(() => extractResearchItems(content.value));
const noContent = computed(() =>
  status.value !== "ok" && status.value !== "empty" ? true : content.value.trim() === ""
);

let token = 0;
async function load(): Promise<void> {
  const current = ++token;
  chapterTitle.value = "";
  content.value = "";
  status.value = "loading";
  const doc = book.docs.find((item) => item.relPath === book.activeDocTab) ?? null;
  if (doc === null || doc.kind !== "chapter") {
    status.value = "no-chapter";
    return;
  }
  chapterTitle.value = doc.title;
  try {
    const loaded = await window.mochen.readDoc(doc.relPath);
    if (current !== token) return;
    content.value = splitFrontmatter(loaded.content).body;
    status.value = content.value.trim() === "" ? "empty" : "ok";
  } catch {
    if (current === token) status.value = "unreadable";
  }
}

watch(
  () => [props.visible, bookKey.value, book.activeDocTab],
  () => {
    if (!props.visible) return;
    tab.value = "review";
    extra.value = "";
    void load();
  },
  { immediate: true }
);

function promptText(): string {
  if (tab.value === "review") return formatReviewPrompt(chapterTitle.value, review.value);
  return formatResearchPrompt(chapterTitle.value, researchItems.value, extra.value);
}

function apply(): void {
  if (noContent.value) return;
  emit(
    "apply",
    promptText(),
    tab.value === "review" ? `审校·${chapterTitle.value}` : `考据·${chapterTitle.value}`
  );
  emit("close");
}

const statusNote = computed(() => {
  switch (status.value) {
    case "no-chapter":
      return NO_CHAPTER_FOR_REVIEW;
    case "empty":
      return "这一章还没有正文，没什么可审的。";
    case "unreadable":
      return "这一章正文没读出来——回去看一眼文件，再打开本面板。";
    case "loading":
      return "正在读这一章…";
    default:
      return "";
  }
});
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="critique-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="critique-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="critique-title"
        tabindex="-1"
      >
        <header class="critique-header">
          <div class="critique-heading">
            <h3 id="critique-title">审校 · 考据</h3>
            <p v-if="chapterTitle">当前章《{{ chapterTitle }}》 · 本地判据，不调模型</p>
            <p v-else>审校读本地读数；考据只抽线索，不下真伪判断</p>
          </div>
          <div class="critique-header-actions">
            <button class="critique-apply" type="button" :disabled="noContent" @click="apply">
              <AppIcon name="sparkles" :size="14" />
              {{ tab === "review" ? "审校清单填入输入框" : "考据清单填入输入框" }}
            </button>
            <button
              class="critique-close"
              type="button"
              aria-label="关闭审校考据"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="14" />
            </button>
          </div>
        </header>

        <div class="critique-tabs" role="tablist" aria-label="审校与考据">
          <button
            class="critique-tab"
            :class="{ 'is-active': tab === 'review' }"
            type="button"
            role="tab"
            :aria-selected="tab === 'review'"
            @click="tab = 'review'"
          >
            审校 · 本地读数
          </button>
          <button
            class="critique-tab"
            :class="{ 'is-active': tab === 'audit' }"
            type="button"
            role="tab"
            :aria-selected="tab === 'audit'"
            @click="tab = 'audit'"
          >
            考据 · 线索清单
          </button>
        </div>

        <div class="critique-body">
          <p v-if="noContent" class="critique-empty">{{ statusNote || "还没读到正文。" }}</p>

          <template v-else-if="tab === 'review'">
            <section class="critique-summary">
              <strong>{{ review.report.overall }}</strong>
              <p>{{ review.report.summary }}</p>
            </section>

            <div class="critique-scores">
              <div v-for="score in review.report.scores" :key="score.metric" class="critique-score">
                <span class="critique-score-label">{{ score.label }}</span>
                <strong>{{ score.score }}</strong>
                <span class="critique-score-hint">{{ score.hint }}</span>
                <span class="critique-score-reading">{{ score.reading }}</span>
              </div>
            </div>

            <section class="critique-card">
              <h4>
                <span>去 AI 味命中</span>
                <em>
                  {{ review.verdict.label }} · 强 {{ review.verdict.strong }} / 共
                  {{ review.verdict.hits }}
                </em>
              </h4>
              <ul v-if="review.hits.length > 0" class="critique-hits">
                <li v-for="(hit, index) in review.hits.slice(0, 30)" :key="index">
                  <span class="critique-hit-line">第 {{ hit.line }} 行</span>
                  <strong>{{ hit.matched }}</strong>
                  <span class="critique-hit-why">{{ hit.why }}</span>
                  <span class="critique-hit-excerpt">{{ hit.excerpt }}</span>
                </li>
              </ul>
              <p v-else class="critique-empty">词表没扫出套话。</p>
              <p v-if="review.hits.length > 30" class="critique-more">
                还有 {{ review.hits.length - 30 }} 条未列出——清单里只带前 30 条。
              </p>
            </section>
          </template>

          <template v-else>
            <section class="critique-card">
              <h4>
                <span>需要考据的线索</span>
                <em>{{ researchItems.length }} 条</em>
              </h4>
              <ul v-if="researchItems.length > 0" class="critique-hits">
                <li v-for="item in researchItems" :key="item.category + item.term">
                  <span class="critique-badge">{{ RESEARCH_CATEGORY_LABELS[item.category] }}</span>
                  <strong>{{ item.term }}</strong>
                  <span class="critique-hit-line">第 {{ item.line }} 行 ×{{ item.count }}</span>
                  <span class="critique-hit-excerpt">{{ item.context }}</span>
                </li>
              </ul>
              <p v-else class="critique-empty">
                这一章没扫出像需要考据的专名或数字——可以把手头的问题写在下面。
              </p>
            </section>

            <label class="critique-extra">
              <span>补充要考的点（可选）</span>
              <textarea
                v-model="extra"
                rows="2"
                placeholder="例：文中「三百里」按明代驿传脚程是否合理；知府的品级与称呼对不对"
              />
            </label>
          </template>
        </div>

        <footer class="critique-footer">
          <span>审校读数只描述现象，不是质量判决</span>
          <span>考据线索只是待核项，不代表写错了</span>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./critique-panel.css"></style>

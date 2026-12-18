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

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, score));
}

function barStyle(score: number): { width: string } {
  return { width: `${clampScore(score)}%` };
}

function ringStyle(score: number): { background: string } {
  return {
    background: `conic-gradient(var(--accent) ${clampScore(score)}%, var(--surface-muted) 0)`
  };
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
    <div v-if="visible" class="critique-overlay assist-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="critique-panel assist-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="critique-title"
        tabindex="-1"
      >
        <header class="critique-header assist-head">
          <div class="assist-head-main">
            <span class="assist-glyph"><AppIcon name="shield" :size="18" /></span>
            <div class="assist-titles">
              <h3 id="critique-title">审校 · 考据</h3>
              <p v-if="chapterTitle">当前章《{{ chapterTitle }}》 · 本地判据，不调模型</p>
              <p v-else>审校读本地读数；考据只抽线索，不下真伪判断</p>
            </div>
          </div>
          <div class="critique-header-actions assist-head-actions">
            <button
              class="critique-apply assist-primary"
              type="button"
              :disabled="noContent"
              @click="apply"
            >
              <AppIcon name="sparkles" :size="14" />
              <span>{{ tab === "review" ? "审校清单填入输入框" : "考据清单填入输入框" }}</span>
            </button>
            <button
              class="critique-close assist-close"
              type="button"
              aria-label="关闭审校考据"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="16" />
            </button>
          </div>
        </header>

        <div class="critique-tab-row">
          <div class="critique-tabs assist-seg" role="tablist" aria-label="审校与考据">
            <button
              class="critique-tab assist-seg-btn"
              :class="{ 'is-active': tab === 'review' }"
              type="button"
              role="tab"
              :aria-selected="tab === 'review'"
              @click="tab = 'review'"
            >
              审校 · 本地读数
            </button>
            <button
              class="critique-tab assist-seg-btn"
              :class="{ 'is-active': tab === 'audit' }"
              type="button"
              role="tab"
              :aria-selected="tab === 'audit'"
              @click="tab = 'audit'"
            >
              考据 · 线索清单
            </button>
          </div>
        </div>

        <div class="critique-body">
          <div v-if="noContent" class="assist-empty critique-empty">
            <span class="assist-empty-icon"><AppIcon name="shield" :size="16" /></span>
            <strong>{{ status === "loading" ? "正在读取正文" : "暂时没有可审的正文" }}</strong>
            <span>{{ statusNote || "还没读到正文。" }}</span>
          </div>

          <template v-else-if="tab === 'review'">
            <section class="critique-summary">
              <div
                class="critique-ring"
                :style="ringStyle(review.report.overall)"
                role="img"
                :aria-label="`综合读数 ${review.report.overall}`"
              >
                <span>{{ review.report.overall }}</span>
              </div>
              <div class="critique-summary-text">
                <span class="critique-summary-kicker">综合读数</span>
                <p>{{ review.report.summary }}</p>
              </div>
            </section>

            <div class="critique-scores">
              <div v-for="score in review.report.scores" :key="score.metric" class="critique-score">
                <div class="critique-score-top">
                  <span class="critique-score-label">{{ score.label }}</span>
                  <strong>{{ score.score }}</strong>
                </div>
                <div class="critique-score-bar" aria-hidden="true">
                  <span :style="barStyle(score.score)" />
                </div>
                <span class="critique-score-hint">{{ score.hint }}</span>
                <span class="critique-score-reading">{{ score.reading }}</span>
              </div>
            </div>

            <section class="critique-card">
              <header class="critique-card-head">
                <h4>去 AI 味命中</h4>
                <span class="critique-card-meta">
                  {{ review.verdict.label }} · 强 {{ review.verdict.strong }} / 共
                  {{ review.verdict.hits }}
                </span>
              </header>
              <ul v-if="review.hits.length > 0" class="critique-hits">
                <li
                  v-for="(hit, index) in review.hits.slice(0, 30)"
                  :key="index"
                  class="critique-hit"
                >
                  <div class="critique-hit-head">
                    <span class="critique-hit-line">第 {{ hit.line }} 行</span>
                    <strong>{{ hit.matched }}</strong>
                    <span class="critique-hit-why">{{ hit.why }}</span>
                  </div>
                  <p class="critique-hit-excerpt">{{ hit.excerpt }}</p>
                </li>
              </ul>
              <p v-else class="critique-verdict-ok">
                <span class="critique-verdict-icon"><AppIcon name="check" :size="15" /></span>
                <span>词表没扫出套话。</span>
              </p>
              <p v-if="review.hits.length > 30" class="critique-more">
                还有 {{ review.hits.length - 30 }} 条未列出——清单里只带前 30 条。
              </p>
            </section>
          </template>

          <template v-else>
            <section class="critique-card">
              <header class="critique-card-head">
                <h4>需要考据的线索</h4>
                <span class="critique-card-meta">{{ researchItems.length }} 条</span>
              </header>
              <ul v-if="researchItems.length > 0" class="critique-hits">
                <li
                  v-for="item in researchItems"
                  :key="item.category + item.term"
                  class="critique-hit"
                >
                  <div class="critique-hit-head">
                    <span class="critique-badge">
                      {{ RESEARCH_CATEGORY_LABELS[item.category] }}
                    </span>
                    <strong>{{ item.term }}</strong>
                    <span class="critique-hit-line">第 {{ item.line }} 行 ×{{ item.count }}</span>
                  </div>
                  <p class="critique-hit-excerpt">{{ item.context }}</p>
                </li>
              </ul>
              <p v-else class="critique-empty-inline">
                这一章没扫出像需要考据的专名或数字——可以把手头的问题写在下面。
              </p>
            </section>

            <label class="critique-extra">
              <span>补充要考的点（可选）</span>
              <textarea
                v-model="extra"
                class="assist-textarea"
                rows="2"
                placeholder="例：文中「三百里」按明代驿传脚程是否合理；知府的品级与称呼对不对"
              />
            </label>
          </template>
        </div>

        <footer class="critique-footer assist-foot">
          <span>审校读数只描述现象，不是质量判决 · 考据线索只是待核项，不代表写错了</span>
          <span>本地判据，不调模型</span>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./critique-panel.css"></style>

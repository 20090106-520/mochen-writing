<!-- 黄金三章诊断（2026-12-16，移植自 akira399/dsh-novel-writer 的规则层）。
     与「审稿打分」同一条路：纯本地规则，不联网、不花 token，分数只用于快速定位、不是终判。
     判定与盲区说明在 contracts/golden-three 与 utils/golden-three-readout，样式入 styles/review.css。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import { GOLDEN_THREE_DIMENSIONS } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useComposerContextPopover } from "../composables/useComposerContextPopover";
import { imeOwnsKey, popoverOwnsKey } from "../utils/slash-commands";
import {
  GOLDEN_THREE_BLIND_NOTE,
  GOLDEN_THREE_BLIND_SPOTS,
  GOLDEN_THREE_UNJUDGED,
  goldenThreeAskText,
  ruleLabelOf,
  scoreWidth,
  severityLabelOf
} from "../utils/golden-three-readout";
import { threadKeyFor, useAgentStore } from "../stores/useAgentStore";
import { useBookStore } from "../stores/useBookStore";
import { useGoldenThreeStore } from "../stores/useGoldenThreeStore";

const props = defineProps<{ anchor: HTMLElement }>();
const emit = defineEmits<{ close: [] }>();

const book = useBookStore();
const agent = useAgentStore();
const golden = useGoldenThreeStore();
const panel = ref<HTMLElement>();

const { style, close, tab } = useComposerContextPopover(
  () => props.anchor,
  panel,
  () => emit("close"),
  { widthPx: 440 }
);

const report = computed(() => golden.report);

/** 把读数交给 AI 细看——**只预填不自动发送**（用户保留最后一道编辑权）。 */
function askAi(): void {
  if (book.activeDocTab === null || report.value === null) return;
  agent.prefillComposer(
    threadKeyFor(book.activeDocTab),
    goldenThreeAskText(report.value, golden.chapters)
  );
  close();
}

/** 点章节行 → 打开那一章、面板收起（与伏笔台账 / 时间线核对同一条口径）。 */
async function openChapter(relPath: string): Promise<void> {
  await book.openDocTab(relPath);
  close();
}

function keydown(event: KeyboardEvent): void {
  const mods = {
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
    meta: event.metaKey
  };
  // 组合态里那一键归输入法：判据是 imeOwnsKey 这一份真身，不在下面再抄一遍裸比较。
  if (popoverOwnsKey(event.key, mods, imeOwnsKey(event))) {
    event.preventDefault();
    close();
    return;
  }
  if (event.key === "Tab") tab(event);
}
</script>

<template>
  <Teleport to="body">
    <section
      ref="panel"
      class="golden-three"
      :style="style"
      tabindex="-1"
      role="dialog"
      aria-label="黄金三章诊断"
      @keydown="keydown"
    >
      <header class="golden-three-head">
        <strong>黄金三章</strong>
        <span v-if="report !== null" class="golden-three-score">综合 {{ report.score }} 分</span>
        <button
          class="context-picker-close"
          type="button"
          aria-label="关闭黄金三章诊断"
          @click="close"
        >
          <AppIcon name="close" :size="15" />
        </button>
      </header>

      <div class="golden-three-body">
        <p class="golden-three-note">
          纯本地规则层，不联网、不花 token，只看前 3
          章。分数只用于快速定位，<b>不是终判</b>，也不进任何闸；六维里「主角亮相」规则层不判（固定
          100），别当满分。
        </p>

        <p v-if="golden.notice !== ''" class="golden-three-notice">{{ golden.notice }}</p>

        <p v-if="golden.busy" class="golden-three-empty">正在读前几章正文…</p>

        <p v-else-if="report === null" class="golden-three-empty">
          {{ golden.notice !== "" ? "没剩下能诊断的章节。" : "前几章还没有正文，没什么可诊断的。" }}
        </p>

        <template v-else>
          <ul class="golden-three-chapters">
            <li v-for="row in golden.chapters" :key="row.relPath" class="golden-three-chapter">
              <button
                class="golden-three-chapter-title"
                type="button"
                @click="void openChapter(row.relPath)"
              >
                第 {{ row.no }} 章 · {{ row.title }}
              </button>
              <span class="golden-three-chapter-stat">
                {{ row.chars }} 字 · 对话约 {{ Math.round(row.dialogueRatio * 100) }}%
              </span>
            </li>
          </ul>

          <ul class="golden-three-dims">
            <li v-for="dim in GOLDEN_THREE_DIMENSIONS" :key="dim" class="golden-three-dim">
              <div class="golden-three-dim-row">
                <span class="golden-three-dim-label">{{ dim }}</span>
                <span v-if="dim === GOLDEN_THREE_UNJUDGED" class="golden-three-dim-note">
                  规则层不判
                </span>
                <span class="golden-three-dim-num">{{ report.dimensions[dim] }}</span>
              </div>
              <span class="golden-three-dim-bar">
                <span
                  class="golden-three-dim-fill"
                  :style="{ width: scoreWidth(report.dimensions[dim]) }"
                ></span>
              </span>
            </li>
          </ul>

          <ul v-if="report.issues.length > 0" class="golden-three-issues">
            <li
              v-for="(issue, i) in report.issues"
              :key="`i${i}`"
              class="golden-three-issue"
              :class="{ 'is-error': issue.severity === 'error' }"
            >
              <div class="golden-three-issue-head">
                <span class="golden-three-sev">{{ severityLabelOf(issue.severity) }}</span>
                <span class="golden-three-issue-rule">
                  第 {{ issue.chapter }} 章 · {{ ruleLabelOf(issue.rule) }}
                </span>
              </div>
              <p class="golden-three-evidence">{{ issue.evidence }}</p>
              <p class="golden-three-advice">{{ issue.advice }}</p>
            </li>
          </ul>
          <p v-else class="golden-three-clean">规则层没报出问题——不等于写得好，自己读一遍正文。</p>

          <section class="golden-three-blind">
            <h4 class="golden-three-blind-title">{{ GOLDEN_THREE_BLIND_NOTE }}</h4>
            <ul>
              <li v-for="line in GOLDEN_THREE_BLIND_SPOTS" :key="line">{{ line }}</li>
            </ul>
          </section>
        </template>
      </div>

      <button class="golden-three-hand" type="button" :disabled="report === null" @click="askAi">
        交给 AI 细看（只预填，不自动发送）
      </button>
    </section>
  </Teleport>
</template>

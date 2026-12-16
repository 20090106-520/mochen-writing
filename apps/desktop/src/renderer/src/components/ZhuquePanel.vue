<!-- 朱雀 AI 文本检测（2026-12-16）：从独立窗口改成嵌在主窗口里。

     【用户要什么】点左栏「扩展 · AI 味检测」就在软件里面用，不再单开一扇窗。
     真身是主进程的 `WebContentsView`（`zhuque-detector.ts`，与 DSH 界面内嵌同一套），
     这里只画外框、量出中间那块区域报给主进程——远程页面自己浮在上面，不参与 CSS 布局。

     【软件读数】右边那一列是主进程从检测页读回来的结论（`useZhuqueStore.readUi` → `zhuque:ui-read`）：
     结论句、AI 生成占比与逐段判定；AI 味重的片段列在「问题片段」里。面板开着时每 1.6 秒读一次，
     测完自动刷新；远程页面换版式读不到时如实显示原因，不编数字。 -->
<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, toRef, watch } from "vue";
import type { DshUiRect, ZhuqueSegment, ZhuqueVerdictLevel } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { useZhuqueStore } from "../stores/useZhuqueStore";
import { threadKeyFor, useAgentStore } from "../stores/useAgentStore";
import { useBookStore } from "../stores/useBookStore";
import { useNotificationStore } from "../stores/useNotificationStore";
import { zhuqueFixPrompt, zhuqueProblemSegments } from "../utils/zhuque-prompt";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

const zhuque = useZhuqueStore();
const book = useBookStore();
const agent = useAgentStore();
const notify = useNotificationStore();

const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

/** 内嵌检测页那一块：视图浮在页面之上、不参与 CSS 布局，位置只能量出来报给主进程。 */
const frame = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

function rect(): DshUiRect | null {
  const el = frame.value;
  if (el === null) return null;
  const box = el.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  return { x: box.left, y: box.top, width: box.width, height: box.height };
}

function syncRect(): void {
  void zhuque.moveUi(rect());
}

/** 面板开着时定时读结果：用户点完「立即检测」不用再按什么，结论自己出现。 */
const POLL_MS = 2000;
let pollTimer: ReturnType<typeof setInterval> | null = null;

function stopPolling(): void {
  if (pollTimer !== null) clearInterval(pollTimer);
  pollTimer = null;
}

function startPolling(): void {
  stopPolling();
  pollTimer = setInterval(() => {
    void zhuque.readUi();
  }, POLL_MS);
}

/** 内嵌页面跟面板走：开着就嵌进来并开始读结果，收起就连视图带轮询一起停。 */
async function syncEmbed(): Promise<void> {
  await nextTick();
  if (props.visible) {
    if (!zhuque.uiOpen) await zhuque.openUi(rect());
    else syncRect();
    if (zhuque.uiOpen) {
      void zhuque.readUi();
      startPolling();
    }
    return;
  }
  stopPolling();
  if (zhuque.uiOpen) await zhuque.closeUi();
}

watch(frame, (el) => {
  observer?.disconnect();
  observer = null;
  if (el === null || typeof ResizeObserver !== "function") return;
  observer = new ResizeObserver(() => syncRect());
  observer.observe(el);
});

watch(
  () => props.visible,
  () => {
    void syncEmbed();
  },
  { immediate: true }
);

onUnmounted(() => {
  stopPolling();
  observer?.disconnect();
  observer = null;
  // 面板没了还留着那块原生视图会飘在别的页面上：一起收掉。
  if (zhuque.uiOpen) void zhuque.closeUi();
});

/* --------------------------------------------------------------------------------------------- */
/* 读数区：只读 store 里主进程洗过的 report，不碰远程页面的任何东西                                 */
/* --------------------------------------------------------------------------------------------- */

const report = computed(() => zhuque.report);

const LEVEL_TEXT: Record<ZhuqueVerdictLevel, string> = {
  ai: "AI 生成",
  suspect: "疑似 AI",
  human: "人工",
  unknown: "未知"
};

/** 问题片段：被朱雀标成「AI 生成」或「疑似 AI」的段。人工段不算问题，不列。 */
const problems = computed<ZhuqueSegment[]>(() => zhuqueProblemSegments(zhuque.report));

/** 能不能把这份读数交给对话里的 AI 去改：得是真测出来的一份（不是示例文本、不在检测中）。 */
const canHandToAi = computed(() => {
  const current = zhuque.report;
  return (
    current !== null &&
    current.ready &&
    current.hasResult &&
    !current.processing &&
    !current.isExample
  );
});

/**
 * 把读数与问题片段预填进输入框，然后收起面板回到对话——**只预填、不自动发送**，
 * 与「去 AI 味清单」「审校读数」同一条口径：发送权留在用户手里。
 * 系统提示里另有主进程缓存的同一份读数（`zhuque-reading.ts`），模型不看这段字也读得到。
 */
function handToAi(): void {
  const current = zhuque.report;
  const rel = book.activeDocTab;
  if (current === null || rel === null) return;
  const title = book.docs.find((doc) => doc.relPath === rel)?.title ?? "当前文稿";
  agent.prefillComposer(threadKeyFor(rel), zhuqueFixPrompt(current, title));
  notify.notify({
    title: "去 AI 味",
    message: "朱雀检测的问题片段已填进输入框，你看过再发送。",
    level: "info"
  });
  emit("close");
}

/** 当前展开全文的是哪一段（order）；null = 都只露两行。 */
const expanded = ref<number | null>(null);

function toggleSegment(order: number): void {
  expanded.value = expanded.value === order ? null : order;
}

function pctText(value: number | null): string {
  return value === null ? "—" : `${String(Math.round(value * 10) / 10)}%`;
}

function confidenceText(value: number): string {
  return value > 0 ? `${String(Math.round(value * 1000) / 10)}%` : "—";
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="zhuque-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="zhuque-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="zhuque-title"
        tabindex="-1"
      >
        <header class="zhuque-header">
          <div class="zhuque-heading">
            <h3 id="zhuque-title">朱雀 AI 文本检测</h3>
            <p>右边粘正文测一测，软件会自己读出结论和 AI 味重的片段，列在「软件读数」里。</p>
          </div>
          <button
            class="zhuque-close"
            type="button"
            aria-label="关闭朱雀检测面板"
            @click="emit('close')"
          >
            <AppIcon name="close" :size="14" />
          </button>
        </header>

        <div class="zhuque-body">
          <div ref="frame" class="zhuque-frame">
            <p v-if="!zhuque.uiOpen" class="zhuque-hint">
              {{ zhuque.notice || "正在打开朱雀检测页面…" }}
            </p>
          </div>

          <aside class="zhuque-readout" aria-label="软件读出的检测结论">
            <header class="zhuque-readout-head">
              <h4>软件读数</h4>
              <button
                class="zhuque-read-refresh"
                type="button"
                :disabled="zhuque.reading"
                @click="zhuque.readUi()"
              >
                再读一次
              </button>
            </header>

            <div v-if="report === null || !report.ready" class="zhuque-readout-empty">
              <p>{{ zhuque.readError || "正在等检测页载入…" }}</p>
            </div>

            <div v-else-if="report.processing" class="zhuque-readout-empty">
              <p>朱雀正在检测，稍等几秒，这里会自动读出结论。</p>
            </div>

            <div v-else-if="!report.hasResult" class="zhuque-readout-empty">
              <p>
                在右边页面粘贴正文（至少 350
                字）并点「立即检测」，测完这里会自动读出结论和问题片段。
              </p>
            </div>

            <div v-else class="zhuque-readout-body">
              <div class="zhuque-verdict" :class="'is-' + report.level">
                <span class="zhuque-verdict-label">{{ report.verdict || "朱雀已给出判定" }}</span>
                <span v-if="report.aiRate !== null" class="zhuque-verdict-rate">
                  <strong>{{ pctText(report.aiRate) }}</strong>
                  <em>AI 生成占比</em>
                </span>
              </div>

              <div
                v-if="
                  report.humanRate !== null ||
                  report.aiGeneratedRate !== null ||
                  report.suspectRate !== null
                "
                class="zhuque-ratios"
              >
                <div class="zhuque-ratio is-human">
                  <span>人工片段</span>
                  <strong>{{ pctText(report.humanRate) }}</strong>
                </div>
                <div class="zhuque-ratio is-ai">
                  <span>AI 生成</span>
                  <strong>{{ pctText(report.aiGeneratedRate) }}</strong>
                </div>
                <div class="zhuque-ratio is-suspect">
                  <span>疑似 AI</span>
                  <strong>{{ pctText(report.suspectRate) }}</strong>
                </div>
              </div>

              <section class="zhuque-problems">
                <h5>
                  问题片段
                  <span v-if="problems.length > 0">· {{ problems.length }} 处</span>
                </h5>
                <ol v-if="problems.length > 0" class="zhuque-problem-list">
                  <li
                    v-for="seg in problems"
                    :key="seg.order"
                    class="zhuque-problem"
                    :class="'is-' + seg.level"
                  >
                    <button
                      type="button"
                      class="zhuque-problem-head"
                      :aria-expanded="expanded === seg.order"
                      @click="toggleSegment(seg.order)"
                    >
                      <span class="zhuque-problem-tag">{{ LEVEL_TEXT[seg.level] }}</span>
                      <span class="zhuque-problem-meta">
                        第 {{ seg.order }} 段 · 置信度 {{ confidenceText(seg.confidence) }}
                      </span>
                      <span class="zhuque-problem-toggle">
                        {{ expanded === seg.order ? "收起" : "展开" }}
                      </span>
                    </button>
                    <p
                      class="zhuque-problem-text"
                      :class="{ 'is-expanded': expanded === seg.order }"
                    >
                      {{ seg.text }}
                    </p>
                  </li>
                </ol>
                <p v-else class="zhuque-readout-ok">没有揪出 AI 痕迹重的片段。</p>
              </section>

              <button v-if="canHandToAi" class="zhuque-ask-ai" type="button" @click="handToAi()">
                交给 AI 改这些片段
              </button>

              <footer class="zhuque-readout-foot">
                <span>被检测文本 {{ report.chars }} 字</span>
                <span v-if="report.remaining !== null">页面剩余 {{ report.remaining }} 次</span>
                <span v-if="report.isExample" class="zhuque-readout-tag">示例文本</span>
              </footer>
              <p v-if="zhuque.readError" class="zhuque-readout-error">{{ zhuque.readError }}</p>
            </div>
          </aside>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./zhuque-panel.css"></style>

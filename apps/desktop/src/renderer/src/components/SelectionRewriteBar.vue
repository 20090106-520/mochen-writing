<!-- 选中即改写（2026-10-11）：正文 textarea 里划选一段，这一条浮在编辑区右上角——
     「扩写 / 收着写 / 更口语」三枚按钮，点了把选段与要求预填进智能体输入区，
     展开右栏面板，**不自动发送**（与 ai-check 审核同一条纪律：发送权在用户）。
     判定与提示词真身在 utils/selection-rewrite；这里只管监听选区、摆按钮、递话。 -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useBookStore } from "../stores/useBookStore";
import { threadKeyFor, useAgentStore } from "../stores/useAgentStore";
import { useLayoutStore } from "../stores/layoutStore";
import { useNotificationStore } from "../stores/useNotificationStore";
import { useStyleSamplesStore } from "../stores/useStyleSamplesStore";
import StyleSamplesDialog from "./StyleSamplesDialog.vue";
import {
  SELECTION_REWRITE_ACTIONS,
  SELECTION_REWRITE_MAX_CHARS,
  selectionRewritePrompt,
  selectionWorthy
} from "../utils/selection-rewrite";

const props = defineProps<{ editor: HTMLTextAreaElement | null }>();

const book = useBookStore();
const agent = useAgentStore();
const layout = useLayoutStore();
const samples = useStyleSamplesStore();
const notifications = useNotificationStore();
const samplesOpen = ref(false);

/**
 * 当前选区的展示态；null = 条子收着（没有选区 / 选区全是空白 / 太短不值得动用智能体）。
 * worthy 在 refresh 里一次算清——模板只摆真身算好的结果，不自己再判一遍。
 */
const selection = ref<{ chars: number; worthy: boolean } | null>(null);

/** 点下去没成事时就地说清原因（草稿非空，预填不覆盖）——状态栏太远，人在正文这头。 */
const hint = ref("");

/** 输入框里那格草稿（当前篇）：清空或发出去之后，浮条上的按钮自己回来，不用重新划选。 */
const draftText = computed(() => agent.draftOf(threadKeyFor(book.activeDocTab)));
watch(draftText, (value) => {
  if (value.trim() === "") hint.value = "";
});

function refresh(): void {
  hint.value = "";
  const el = props.editor;
  if (el === null) {
    selection.value = null;
    return;
  }
  const text = el.value.slice(el.selectionStart, el.selectionEnd).trim();
  if (text.length < 2) {
    // 两字以下多半是拖动途中的路过选区，条子闪没闪出都难看，直接不出。
    selection.value = null;
    return;
  }
  selection.value = { chars: text.length, worthy: selectionWorthy(text) };
}

/** 监听收拢在 watch 里做：editor 是模板 ref，挂载后才有值；换篇不清实例。 */
function bind(el: HTMLTextAreaElement | null, old: HTMLTextAreaElement | null | undefined): void {
  for (const event of ["select", "mouseup", "keyup", "input"] as const) {
    old?.removeEventListener(event, refresh);
    el?.addEventListener(event, refresh);
  }
}

watch(
  () => props.editor,
  (el, old) => {
    bind(el, old);
    refresh();
  },
  { immediate: true }
);
onBeforeUnmount(() => bind(null, props.editor));

/**
 * 点按钮：重读一遍真实选区（state 可能是旧快照），预填进当前章的对话线程，
 * 展开右栏，然后把选区收起——条子随选区消失，光标落回正文。
 */
function run(kind: (typeof SELECTION_REWRITE_ACTIONS)[number]["kind"]): void {
  const el = props.editor;
  if (el === null || book.activeDocTab === null) return;
  const text = el.value.slice(el.selectionStart, el.selectionEnd);
  if (!selectionWorthy(text)) return;
  // 预填不覆盖已有草稿（prefillText 的规矩）：与其点了没反应，不如在浮条上把原因说清，选区留着。
  if (agent.draftOf(threadKeyFor(book.activeDocTab)).trim() !== "") {
    hint.value = "输入框里还有没发的字，先发出去或清空。";
    return;
  }
  agent.prefillComposer(threadKeyFor(book.activeDocTab), selectionRewritePrompt(kind, text));
  layout.setPaneCollapsed("right", false);
  el.focus();
  el.setSelectionRange(el.selectionEnd, el.selectionEnd);
  refresh();
}

/**
 * 存为范文（2026-12-05）：重读真实选区，写进本书 `.mochen/data/style-samples.json`。
 * 与三条改写动作不同：这里不发预填、不动右栏，也不收起选区——作者可能想接着标下一段。
 */
async function saveSample(): Promise<void> {
  const el = props.editor;
  if (el === null || book.activeDocTab === null) return;
  const text = el.value.slice(el.selectionStart, el.selectionEnd).trim();
  if (!selectionWorthy(text)) {
    notifications.notify({
      title: "作者范文库",
      message: "这段太短，先划一整句再存。",
      level: "warning"
    });
    return;
  }
  const result = await samples.add(text, book.activeDocTab);
  notifications.notify({
    title: "作者范文库",
    message: result.message,
    level: result.ok ? "success" : "warning"
  });
}
</script>

<template>
  <div v-if="selection !== null" class="selection-rewrite-bar" role="toolbar" aria-label="选段改写">
    <template v-if="selection.worthy">
      <span class="selection-rewrite-count">已选 {{ selection.chars }} 字</span>
      <span v-if="hint" class="selection-rewrite-hint" role="status">{{ hint }}</span>
      <template v-else>
        <button
          v-for="action in SELECTION_REWRITE_ACTIONS"
          :key="action.kind"
          class="selection-rewrite-button"
          type="button"
          :title="action.hint"
          @click="run(action.kind)"
        >
          {{ action.label }}
        </button>
        <button
          class="selection-rewrite-button"
          type="button"
          title="把这一段存进本书范文库；写作时按对话 / 叙述注入给模型当标杆"
          @click="saveSample"
        >
          存为范文
        </button>
        <button
          class="selection-rewrite-button"
          type="button"
          :title="`范文库（${samples.count} 段）`"
          @click="samplesOpen = true"
        >
          范文库
        </button>
      </template>
    </template>
    <span v-else class="selection-rewrite-hint">
      选了 {{ selection.chars }} 字——太长了，分两次来，每次别超过
      {{ SELECTION_REWRITE_MAX_CHARS }} 字。
    </span>
    <StyleSamplesDialog v-if="samplesOpen" @close="samplesOpen = false" />
  </div>
</template>

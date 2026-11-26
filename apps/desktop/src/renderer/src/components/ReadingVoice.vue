<!-- 听稿（2026-11-26）：页脚那枚「听稿」，点开是一张逐句列表的播放器。

     为什么高亮在面板里、不压在 textarea 上：textarea 只有一层文字，想在原文上标当前句
     就得再叠一层同字号镜像（查找高亮那套）。那层已经在用，再叠一份会互相抢滚动与选区。
     面板里逐句列出，既看得到「现在读到哪」，也能点任意一句跳过去——比在长文里找一条
     跟着声音跑的高亮更直接。

     播放器形状参考常见的开源音乐播放器：一颗主播放键居中、两侧上一句/下一句、
     下面一排语速胶囊；面板本身仍是本仓浮层那一族（发丝线、半透明编辑区底、12px 圆角）。 -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useComposerContextPopover } from "../composables/useComposerContextPopover";
import { useReadAloud } from "../composables/useReadAloud";
import { splitSpeechSentences } from "../utils/read-aloud";
import {
  loadReadAloudMemory,
  readAloudDocKey,
  readAloudSpotOf,
  readAloudStorage,
  resolveReadAloudSpot,
  saveReadAloudRate,
  saveReadAloudSpot
} from "../utils/read-aloud-memory";
import AppIcon from "./AppIcon.vue";

const props = defineProps<{
  text: string;
  title?: string;
  disabled?: boolean;
  /** 当前文稿身份：书根 + relPath。缺一边就不记（不知道是谁的稿子，记下来只会串）。 */
  bookRoot?: string;
  relPath?: string;
}>();

const open = ref(false);
const trigger = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const anchor = computed(() => trigger.value);
/** 本机记忆只读一次来决定语速；之后每次值变化再写回，不在渲染路径里反复 parse。 */
const storage = readAloudStorage();
const session = useReadAloud({
  text: () => props.text,
  initialRate: loadReadAloudMemory(storage).rate
});
const {
  supported,
  sentences,
  index,
  state,
  current,
  total,
  status,
  rates,
  rate,
  load,
  toggle,
  jump,
  next,
  prev,
  setRate,
  stop,
  dispose
} = session;
const spotKey = computed(() => readAloudDocKey(props.bookRoot ?? "", props.relPath ?? ""));
/** 这次打开是不是从上次那句接上的；只在真接上时提示，别拿一个 0 冒充「上次」。 */
const resumeAt = ref(-1);

/**
 * 装句子并把位置找回上次停下的那一句。找不到（稿子大改 / 换了书）就从头，
 * 并且把提示收掉——宁可不说，也不说一个错的「上次读到第几句」。
 */
function loadRemembered(): void {
  const spot = readAloudSpotOf(storage, spotKey.value);
  if (spot === null) {
    resumeAt.value = -1;
    load();
    return;
  }
  const at = resolveReadAloudSpot(splitSpeechSentences(props.text), spot);
  resumeAt.value = at;
  load(at);
}

/** 把「现在读到哪」落进本机记忆。关面板前也点名写一次，不靠 watch 的时机。 */
function rememberNow(): void {
  if (index.value < 0) return;
  const text = sentences.value[index.value] ?? "";
  if (text === "") return;
  saveReadAloudSpot(storage, spotKey.value, { at: index.value, text });
}

function dismiss(): void {
  rememberNow();
  stop();
  open.value = false;
}

const { style, close, tab } = useComposerContextPopover(
  () => anchor.value as HTMLElement,
  panel,
  dismiss,
  { widthPx: 350, limitPx: 460, focusSelector: ".read-aloud-play" }
);

function toggleOpen(): void {
  if (open.value) {
    dismiss();
    return;
  }
  open.value = true;
  loadRemembered();
}

function onKeydown(event: KeyboardEvent): void {
  // Esc 只收这一层：浮层里的按键不该越过去关掉别的面板。
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    dismiss();
    return;
  }
  tab(event);
}

// 面板开着时正文变了（改了一个字、换了文稿）：立刻停下并重装句子，绝不念旧稿。
// 重装后仍按记忆找回那一句；改过字就认开头，稿子大改就从头读。
watch(
  () => props.text,
  () => {
    if (!open.value) return;
    stop();
    loadRemembered();
  }
);

// 每读到新的一句、每换一次语速都写回本机：下次打开面板就能接上。
watch(index, (at) => {
  if (at >= 0) rememberNow();
});
watch(rate, (one) => saveReadAloudRate(storage, one));

// 读到哪句，列表就把它带进视野。`nearest` 不把整页滚走，只挪到能看见的位置。
watch(index, () => {
  void nextTick(() => {
    panel.value?.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" });
  });
});

onBeforeUnmount(dispose);
</script>

<template>
  <button
    ref="trigger"
    class="read-aloud-toggle"
    type="button"
    aria-haspopup="dialog"
    :aria-expanded="open"
    aria-label="听稿"
    title="听稿：用系统语音逐句朗读当前正文"
    :disabled="disabled"
    @click="toggleOpen"
  >
    <AppIcon name="volume" :size="14" />
    听稿
  </button>

  <Teleport v-if="open && anchor" to="body">
    <div
      ref="panel"
      class="read-aloud-panel"
      :style="style"
      role="dialog"
      aria-label="听稿播放器"
      tabindex="-1"
      @keydown="onKeydown"
    >
      <header class="read-aloud-head">
        <div class="read-aloud-heading">
          <span class="read-aloud-kicker">听稿</span>
          <span class="read-aloud-title">{{ title || "当前文稿" }}</span>
        </div>
        <button class="read-aloud-close" type="button" aria-label="关闭听稿" @click="close">
          <AppIcon name="close" :size="14" />
        </button>
      </header>

      <p
        class="read-aloud-status"
        :class="{ 'is-warn': state === 'unsupported' || state === 'error' }"
      >
        {{ status }}
      </p>

      <p v-if="resumeAt >= 0 && state === 'idle' && !finished" class="read-aloud-resume">
        上次读到第 {{ resumeAt + 1 }} / {{ total }} 句，按播放接着读
      </p>

      <ol v-if="sentences.length > 0" class="read-aloud-lines">
        <li v-for="(sentence, at) in sentences" :key="at" class="read-aloud-line-item">
          <button
            class="read-aloud-line"
            type="button"
            :class="{ 'is-current': at === index, 'is-past': index > at }"
            :data-current="at === index ? 'true' : undefined"
            :aria-current="at === index ? 'true' : undefined"
            @click="jump(at)"
          >
            {{ sentence }}
          </button>
        </li>
      </ol>

      <div class="read-aloud-controls">
        <button
          class="read-aloud-step"
          type="button"
          aria-label="上一句"
          :disabled="!supported || total === 0"
          @click="prev"
        >
          <span class="read-aloud-flip"><AppIcon name="chevron" :size="15" /></span>
        </button>
        <button
          class="read-aloud-play"
          type="button"
          :aria-label="state === 'playing' ? '暂停朗读' : '开始朗读'"
          :disabled="!supported || total === 0"
          @click="toggle"
        >
          <AppIcon :name="state === 'playing' ? 'pause' : 'play'" :size="18" />
        </button>
        <button
          class="read-aloud-step"
          type="button"
          aria-label="下一句"
          :disabled="!supported || total === 0"
          @click="next"
        >
          <AppIcon name="chevron" :size="15" />
        </button>
        <span class="read-aloud-progress">
          {{ index >= 0 ? `${index + 1} / ${total}` : `0 / ${total}` }}
        </span>
      </div>

      <div class="read-aloud-rates" role="group" aria-label="语速">
        <button
          v-for="one in rates"
          :key="one"
          class="read-aloud-rate"
          type="button"
          :class="{ 'is-active': one === rate }"
          :aria-pressed="one === rate"
          @click="setRate(one)"
        >
          {{ one }}×
        </button>
      </div>

      <p class="read-aloud-now" aria-live="polite">{{ current }}</p>
    </div>
  </Teleport>
</template>

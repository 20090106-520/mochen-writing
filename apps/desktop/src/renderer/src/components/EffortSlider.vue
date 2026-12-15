<!--
  墨宸原生「Codex 推理滑条」（2026-12-14）。

  从 dsh-codex-effort-slider 移植的是**手感与视觉**：连续轨道、离散档位吸附、蓝→紫渐变、
  最高档的紫色星云/星尘与右键设置。宿主不再是 DSH 的官方菜单 DOM，而是墨宸自己的
  ModelSelectMenu；选档仍走父组件的 pick-level，写回模型档案的那条既有链路不变。

  纪律：
  1. 只改这一行，不碰模型列表、子菜单和别的 chip；
  2. 档位为空/不支持 reasoning_effort 时父组件根本不挂本组件；
  3. 任何设置读写失败都退回默认，绝不让菜单打不开。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import type { ThinkingLevel } from "@mochen/contracts";
import { THINKING_LEVEL_COMPACT_LABELS } from "@mochen/contracts";
import {
  LOOKS,
  detentIndex,
  energyOf,
  fillBackground,
  indexOfPct,
  levelIndex,
  pctOfIndex,
  readSliderSettings,
  valueColorOf,
  writeSliderSettings,
  type SliderSettings
} from "../utils/effort-slider";

const props = defineProps<{
  levels: readonly ThinkingLevel[];
  level: ThinkingLevel;
}>();

const emit = defineEmits<{
  pick: [level: ThinkingLevel];
}>();

const TRACK_HEIGHT = 28;
const currentIndex = computed(() => levelIndex(props.levels, props.level));
const count = computed(() => props.levels.length);

/** 拖动中的显示档：松手才写回；键盘与子菜单改档时跟着 props 走。 */
const shownIndex = ref(currentIndex.value);
watch(currentIndex, (next) => {
  if (!dragging.value) shownIndex.value = next;
});
const shownPct = computed(() => pctOfIndex(shownIndex.value, count.value));
const shownLevel = computed(() => props.levels[shownIndex.value] ?? props.level);
const energy = computed(() => energyOf(shownPct.value));
const atMax = computed(() => count.value > 1 && shownIndex.value === count.value - 1);
const fill = computed(() => fillBackground(shownPct.value));
const valueColor = computed(() => valueColorOf(shownPct.value, shownLevel.value));
const trackStyle = computed(() => ({ "--mcs-energy": String(energy.value) }));
const knobStyle = computed(() => ({
  left: `calc(${TRACK_HEIGHT / 2}px + ${shownPct.value} * (100% - ${TRACK_HEIGHT}px))`
}));
const labelStyle = computed(() => ({ color: valueColor.value }));

/** 刻度点与旋钮同一套定位，拖动时永远对齐。 */
function offsetOf(index: number): string {
  const pct = pctOfIndex(index, count.value);
  return `calc(${TRACK_HEIGHT / 2}px + ${pct} * (100% - ${TRACK_HEIGHT}px))`;
}

/** 星尘：黄金比铺相位 + 确定性亮度，不随机，重渲染不跳。 */
const stars = computed(() =>
  LOOKS.map((phase, i) => ({
    top: `${8 + (((i * 7) % 22) / 21) * 84}%`,
    animationDelay: `${-(phase * 2).toFixed(3)}s`,
    animationDuration: `${(1.84 + (i % 7) * 0.04).toFixed(2)}s`,
    opacity: String(0.6 + 0.4 * (((i * 37) % 11) / 10))
  }))
);
const visibleStars = computed(() =>
  atMax.value ? stars.value : stars.value.slice(0, Math.round(energy.value * stars.value.length))
);

const motionOptions: readonly { value: SliderSettings["motion"]; label: string }[] = [
  { value: "fast", label: "快速" },
  { value: "quick", label: "简洁" },
  { value: "full", label: "完整" }
];
const tickOptions: readonly { value: SliderSettings["ticks"]; label: string }[] = [
  { value: "hidden", label: "隐藏" },
  { value: "dim", label: "同色" },
  { value: "highlight", label: "亮白" }
];

const settings = ref<SliderSettings>(readSliderSettings());
const settingsOpen = ref(false);
const rootEl = ref<HTMLElement | null>(null);
const trackEl = ref<HTMLElement | null>(null);

function applySettings(patch: Partial<SliderSettings>): void {
  settings.value = writeSliderSettings(patch);
}

function toggleSettings(): void {
  settingsOpen.value = !settingsOpen.value;
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!settingsOpen.value) return;
  if (event.target instanceof Node && rootEl.value?.contains(event.target)) return;
  settingsOpen.value = false;
}
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
}
onBeforeUnmount(() => {
  if (typeof document !== "undefined") {
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
  }
});

let dragging = false;

function pctFromEvent(event: PointerEvent): number {
  const rect = trackEl.value?.getBoundingClientRect();
  if (!rect || rect.width <= TRACK_HEIGHT) return shownPct.value;
  const usable = rect.width - TRACK_HEIGHT;
  return Math.max(0, Math.min(1, (event.clientX - rect.left - TRACK_HEIGHT / 2) / usable));
}

function moveTo(event: PointerEvent): void {
  if (count.value <= 1) return;
  const pct = pctFromEvent(event);
  const pos = pct * (count.value - 1);
  const next =
    settings.value.motion === "fast"
      ? detentIndex(pos, shownIndex.value, count.value)
      : indexOfPct(pct, count.value);
  shownIndex.value = next;
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || count.value <= 1) return;
  event.stopPropagation();
  dragging = true;
  trackEl.value?.setPointerCapture?.(event.pointerId);
  moveTo(event);
}

function onPointerMove(event: PointerEvent): void {
  if (!dragging) return;
  event.stopPropagation();
  moveTo(event);
}

function onPointerUp(event: PointerEvent): void {
  if (!dragging) return;
  event.stopPropagation();
  dragging = false;
  try {
    if (trackEl.value?.hasPointerCapture?.(event.pointerId)) {
      trackEl.value.releasePointerCapture(event.pointerId);
    }
  } catch {
    /* 捕获已经丢了就算了，档位照样落地 */
  }
  if (shownLevel.value !== props.level) emit("pick", shownLevel.value);
}

function onKeydown(event: KeyboardEvent): void {
  if (count.value <= 1) return;
  const key = event.key;
  let next = shownIndex.value;
  if (key === "ArrowRight" || key === "ArrowUp") next += 1;
  else if (key === "ArrowLeft" || key === "ArrowDown") next -= 1;
  else if (key === "Home") next = 0;
  else if (key === "End") next = count.value - 1;
  else if (key === "Shift+F10" || key === "ContextMenu") {
    event.preventDefault();
    event.stopPropagation();
    settingsOpen.value = true;
    return;
  } else return;
  event.preventDefault();
  event.stopPropagation();
  shownIndex.value = Math.max(0, Math.min(count.value - 1, next));
  emit("pick", props.levels[shownIndex.value]!);
}
</script>

<template>
  <div
    ref="rootEl"
    class="mcs-inline"
    :class="{
      'is-fast': settings.motion === 'fast',
      'is-quick': settings.motion === 'quick',
      'is-full': settings.motion === 'full'
    }"
    :data-energy="atMax ? '1' : '0'"
    :data-ticks="settings.ticks"
    :data-glow="settings.glow ? '1' : '0'"
  >
    <div
      ref="trackEl"
      class="mcs-track"
      role="slider"
      tabindex="0"
      :aria-label="`推理强度：${THINKING_LEVEL_COMPACT_LABELS[shownLevel]}`"
      :aria-valuemin="0"
      :aria-valuemax="count - 1"
      :aria-valuenow="shownIndex"
      :aria-valuetext="THINKING_LEVEL_COMPACT_LABELS[shownLevel]"
      :style="trackStyle"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @lostpointercapture="onPointerUp"
      @keydown="onKeydown"
      @contextmenu.prevent.stop="toggleSettings"
    >
      <span class="mcs-fill" :style="{ background: fill }" />
      <span
        class="mcs-energy"
        :style="{ width: `calc(${shownPct} * (100% - ${TRACK_HEIGHT}px) + ${TRACK_HEIGHT / 2}px)` }"
      />
      <span
        v-for="(star, i) in visibleStars"
        :key="i"
        class="mcs-star"
        :style="{
          top: star.top,
          animationDelay: star.animationDelay,
          animationDuration: star.animationDuration,
          '--mcs-b': star.opacity
        }"
        ><i
      /></span>
      <span v-if="atMax" class="mcs-sweep" />
      <span
        v-for="index in count"
        :key="`tick-${index - 1}`"
        class="mcs-tick"
        :data-on="index - 1 <= shownIndex ? '1' : '0'"
        :style="{ left: offsetOf(index - 1) }"
      />
      <span class="mcs-knob" :style="knobStyle" />
    </div>
    <div class="mcs-caption">
      <span :style="labelStyle">{{ THINKING_LEVEL_COMPACT_LABELS[shownLevel] }}</span>
      <button
        class="mcs-settings-trigger"
        type="button"
        aria-label="推理滑条设置"
        @pointerdown.stop
        @click.stop="toggleSettings"
      >
        设置
      </button>
      <small>{{ shownIndex + 1 }} / {{ count }}</small>
    </div>

    <div
      v-if="settingsOpen"
      class="mcs-settings"
      role="group"
      aria-label="推理滑条设置"
      @pointerdown.stop
      @click.stop
    >
      <div class="mcs-settings-title">墨宸推理滑条</div>
      <div class="mcs-settings-row">
        <span>动画</span>
        <label v-for="option in motionOptions" :key="option.value">
          <input
            type="radio"
            name="mcs-motion"
            :checked="settings.motion === option.value"
            @change="applySettings({ motion: option.value })"
          />{{ option.label }}
        </label>
      </div>
      <div class="mcs-settings-row">
        <span>刻度</span>
        <label v-for="option in tickOptions" :key="option.value">
          <input
            type="radio"
            name="mcs-ticks"
            :checked="settings.ticks === option.value"
            @change="applySettings({ ticks: option.value })"
          />{{ option.label }}
        </label>
      </div>
      <label class="mcs-settings-check">
        <input
          type="checkbox"
          :checked="settings.glow"
          @change="applySettings({ glow: !settings.glow })"
        />当前档彩环
      </label>
      <button class="mcs-settings-close" type="button" @click="settingsOpen = false">完成</button>
    </div>
  </div>
</template>

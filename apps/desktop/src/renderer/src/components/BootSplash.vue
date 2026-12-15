<!--
  墨宸开机启动层（2026-12-14）。

  它盖在整窗最上面，播完自己卸载；**不新增窗口、不改主进程启动时序**——
  窗口本来就是 `ready-to-show` 才 show，首帧已经带着这层黑幕，
  所以用户看到的第一眼就是它，不会先闪一下白色界面。

  版式照用户装进 DSH 的那套启动界面：黑幕厂牌 → 过曝洗白 → 暖白档案底板 →
  六步访问授权 → 色散故障揭幕。品牌换成墨宸，台词与音效都是本仓自己的
  （上游音频不在 MIT 内，见 `utils/boot-splash.ts`）。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  BOOT_BRAND,
  BOOT_CURTAIN_MS,
  BOOT_REVEAL_MS,
  BOOT_WASH_MS,
  bootPolicy,
  bootPreferenceStorage,
  bootShouldPlay,
  bootSoundEnabled,
  formatClock,
  markBootPlayed,
  pad2,
  progressAt,
  setBootSoundEnabled
} from "../utils/boot-splash";
import { bootTheme, bootThemeDef } from "../utils/boot-themes";

type Phase = "curtain" | "wash" | "steps" | "reveal" | "done";

function readStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const storage = readStorage();
/** 长期偏好（音效 / 播放策略）住 localStorage，与会话账分住两个 storage。 */
const prefStorage = bootPreferenceStorage();
const policy = bootPolicy(prefStorage);
/** 主题（2026-12-15）：六步文案与提示音从这里取；没存过 / 认不出走原版档案授权。 */
const theme = bootThemeDef(bootTheme(prefStorage));
const steps = theme.steps;
const reducedMotion =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 首帧就要有结论：算在 setup 里，别等 onMounted 才盖——那会漏一帧白底。 */
const phase = ref<Phase>(
  bootShouldPlay(storage, reducedMotion, policy, prefStorage) ? "curtain" : "done"
);
const stepIndex = ref(0);
const clock = formatClock(new Date());
const soundOn = ref(bootSoundEnabled(prefStorage));

const current = computed(() => steps[stepIndex.value] ?? steps[0]!);
const barWidth = computed(() => `${Math.round(progressAt(stepIndex.value, steps.length) * 100)}%`);
const counter = computed(() => `[ ${pad2(stepIndex.value + 1)} / ${pad2(steps.length)} ]`);

let timer: ReturnType<typeof setTimeout> | null = null;
let audio: AudioContext | null = null;

function clearTimer(): void {
  if (timer === null) return;
  clearTimeout(timer);
  timer = null;
}

function schedule(fn: () => void, ms: number): void {
  clearTimer();
  timer = setTimeout(fn, ms);
}

/** 轻提示音：现场合成，不落文件。没有音频输出就静默，绝不挡启动。 */
function tick(high = false): void {
  if (!soundOn.value) return;
  try {
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const ctx = audio ?? new Ctor();
    audio = ctx;
    void ctx.resume();
    const at = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    // 音色跟着主题走（2026-12-15）：原版正弦、终端的方波要压低一点增益，否则比正弦刺耳。
    osc.type = theme.tone.type;
    osc.frequency.setValueAtTime(high ? theme.tone.high : theme.tone.low, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(theme.tone.type === "square" ? 0.016 : 0.04, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.13);
  } catch {
    soundOn.value = false;
  }
}

/** SFX 开关：点了就落进长期偏好——那枚按钮不然只是「这一次不响」。 */
function toggleSound(): void {
  soundOn.value = !soundOn.value;
  setBootSoundEnabled(prefStorage, soundOn.value);
}

function scheduleStep(): void {
  schedule(() => {
    if (stepIndex.value >= steps.length - 1) {
      finish();
      return;
    }
    stepIndex.value += 1;
    tick(stepIndex.value === steps.length - 1);
    scheduleStep();
  }, current.value.holdMs);
}

function play(): void {
  schedule(() => {
    phase.value = "wash";
    schedule(() => {
      phase.value = "steps";
      stepIndex.value = 0;
      tick();
      scheduleStep();
    }, BOOT_WASH_MS);
  }, BOOT_CURTAIN_MS);
}

/** 揭幕：色散故障 + 幕布收起，走完才记录「这次会话看过了」。 */
function finish(): void {
  clearTimer();
  if (phase.value === "done" || phase.value === "reveal") return;
  phase.value = "reveal";
  schedule(() => {
    phase.value = "done";
    markBootPlayed(storage, prefStorage);
  }, BOOT_REVEAL_MS);
}

/** 跳过：立刻收掉并记账，不留半个定时器在后台把界面再盖回来。 */
function skip(): void {
  clearTimer();
  phase.value = "done";
  markBootPlayed(storage, prefStorage);
}

/** 点击 / Enter / 空格：黑幕与洗白段直接进正片，正片里推进下一步。 */
function advance(): void {
  if (phase.value === "curtain" || phase.value === "wash") {
    clearTimer();
    phase.value = "steps";
    stepIndex.value = 0;
    tick();
    scheduleStep();
    return;
  }
  if (phase.value !== "steps") return;
  clearTimer();
  if (stepIndex.value >= steps.length - 1) {
    finish();
    return;
  }
  stepIndex.value += 1;
  tick(stepIndex.value === steps.length - 1);
  scheduleStep();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    skip();
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    advance();
  }
}

onMounted(() => {
  if (phase.value === "done") return;
  window.addEventListener("keydown", onKeydown);
  play();
});

onBeforeUnmount(() => {
  clearTimer();
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <div
    v-if="phase !== 'done'"
    class="boot-splash"
    :data-phase="phase"
    :data-boot-theme="theme.id"
    role="dialog"
    aria-modal="true"
    aria-label="墨宸启动动画"
    @pointerdown="advance"
  >
    <!-- 第一幕：黑幕 + 厂牌。 -->
    <div class="boot-curtain" aria-hidden="true">
      <svg class="boot-mark" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="23" />
        <path d="M32 9a23 23 0 0 1 0 46" />
        <circle class="boot-mark-dot" cx="32" cy="32" r="4.2" />
        <path class="boot-mark-slash" d="M18 46 46 18" />
      </svg>
      <div class="boot-wordmark">{{ BOOT_BRAND.name }}</div>
      <div class="boot-wordlatin">{{ BOOT_BRAND.latin }}</div>
      <i class="boot-mark-line" aria-hidden="true"></i>
    </div>

    <!-- 第二幕：过曝洗白扫过整窗。 -->
    <div class="boot-wash" aria-hidden="true"></div>

    <!-- 第三幕：暖白档案底板，六步授权。 -->
    <section class="boot-dossier" aria-label="墨宸启动序列">
      <div class="boot-glass" aria-hidden="true"></div>
      <header class="boot-head">
        <div class="boot-brand">
          <strong v-for="line in BOOT_BRAND.lines" :key="line">{{ line }}</strong>
        </div>
        <div class="boot-meta">
          {{ BOOT_BRAND.rev }}
          <b>{{ clock }}</b>
        </div>
        <div class="boot-tools">
          <button class="boot-mute" type="button" @pointerdown.stop @click.stop="toggleSound">
            {{ soundOn ? "SFX ON" : "SFX OFF" }}
          </button>
          <button class="boot-skip" type="button" @pointerdown.stop @click.stop="skip">
            SKIP ›
          </button>
        </div>
      </header>

      <div class="boot-stage">
        <svg class="boot-reticle" viewBox="0 0 460 460" aria-hidden="true">
          <circle class="boot-reticle-outer" cx="230" cy="230" r="196" />
          <circle class="boot-reticle-2" cx="230" cy="230" r="154" />
          <path class="boot-reticle-tick" d="M230 14v14M230 432v14M14 230h14M432 230h14" />
        </svg>
        <h1 :key="`title-${stepIndex}`" class="boot-title">
          {{ current.title }}<i aria-hidden="true"></i>
        </h1>
        <div :key="`latin-${stepIndex}`" class="boot-latin">{{ current.latin }}</div>
        <div class="boot-hint">{{ current.note }}</div>
      </div>

      <footer class="boot-foot">
        <div class="boot-authorization">
          {{ counter }} AUTHORIZATION
          <i class="boot-eq" aria-hidden="true"><b></b><b></b><b></b><b></b></i>
        </div>
        <div class="boot-status">
          <span>{{ current.status }}</span>
          <div
            class="boot-bar"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="Math.round(progressAt(stepIndex, steps.length) * 100)"
          >
            <div class="boot-bar-fill" :style="{ width: barWidth }"></div>
          </div>
        </div>
        <div class="boot-id">
          · ID CONFIRMED : {{ BOOT_BRAND.identityId }}
          <span class="boot-powered"> {{ BOOT_BRAND.footer }}<i aria-hidden="true"></i> </span>
        </div>
      </footer>
    </section>
  </div>
</template>

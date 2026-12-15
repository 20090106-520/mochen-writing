<!-- 免费模型（2026-12-16）：用户要的「用免费模型时打开、不用时关掉、换别的模型」。

     【开关绑的是什么】一枚开关同时管三件事：起停 DSH 内核（本机网关就在它上面）、
     把写作轮切成免费模型 / 切回原来的模型、把免费模型页面（DSH 的 Our Free Model 设置页）
     嵌在下面这块里。真身全在主进程 `dsh-free-model.ts`，这里只拨那个布尔值。
     内嵌页面走和插件页同一套 `WebContentsView`（`dsh-ui-view.ts`）：位置按这儿的 DOM 量。 -->
<script setup lang="ts">
import { nextTick, onUnmounted, ref, toRef, watch } from "vue";
import type { DshUiRect } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { useDshPluginStore } from "../stores/useDshPluginStore";
import { useFreeModelStore } from "../stores/useFreeModelStore";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

const free = useFreeModelStore();
const dsh = useDshPluginStore();

const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

/** 内嵌 DSH 页面那一块：视图浮在页面之上、不参与 CSS 布局，位置只能量出来报给主进程。 */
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
  void dsh.moveUi(rect());
}

/** 内嵌页面跟开关走：开着就嵌进来（状态回来后才嵌），关掉或收起面板就一起收掉。 */
async function syncEmbed(): Promise<void> {
  await nextTick();
  if (props.visible && free.isOn) {
    if (!dsh.uiOpen) {
      dsh.uiOpen = true;
      await nextTick();
      await dsh.openUi(rect());
    } else {
      syncRect();
    }
    return;
  }
  if (dsh.uiOpen) await dsh.closeUi();
}

async function toggle(): Promise<void> {
  if (free.busy) return;
  await free.setOn(!free.isOn);
}

watch(frame, (el) => {
  observer?.disconnect();
  observer = null;
  if (el === null || typeof ResizeObserver !== "function") return;
  observer = new ResizeObserver(() => syncRect());
  observer.observe(el);
});

watch(
  () => [props.visible, free.isOn] as const,
  ([visible]) => {
    if (visible) void free.refresh();
    void syncEmbed();
  },
  { immediate: true }
);

onUnmounted(() => {
  observer?.disconnect();
  observer = null;
  // 面板没了还留着那块原生视图会飘在别的页面上：一起收掉。
  if (dsh.uiOpen) void dsh.closeUi();
});
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="free-model-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="free-model-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-model-title"
        tabindex="-1"
      >
        <header class="free-model-header">
          <div class="free-model-heading">
            <h3 id="free-model-title">免费模型</h3>
            <p>打开＝写作轮走本机免费模型网关；关掉＝网关停下、切回你原来的模型。</p>
          </div>
          <div class="free-model-actions">
            <button
              class="free-model-switch"
              :class="{ 'is-on': free.isOn }"
              type="button"
              role="switch"
              :aria-checked="free.isOn"
              :disabled="free.busy"
              @click="toggle"
            >
              <span class="free-model-knob" aria-hidden="true"></span>
              <span class="free-model-switch-label">{{ free.isOn ? "已打开" : "已关闭" }}</span>
            </button>
            <button
              class="free-model-close"
              type="button"
              aria-label="关闭免费模型面板"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="14" />
            </button>
          </div>
        </header>

        <div class="free-model-bar">
          <span class="free-model-bar-label">网关地址</span>
          <code class="free-model-url">{{ free.baseUrl }}</code>
          <span class="free-model-bar-hint">不需要密钥；关掉开关这个地址就不再监听。</span>
        </div>

        <p v-if="free.notice" class="free-model-notice" role="status">{{ free.notice }}</p>

        <div class="free-model-body">
          <div v-if="free.isOn" ref="frame" class="free-model-frame">
            <p v-if="!dsh.uiOpen" class="free-model-hint">
              {{ dsh.notice || "正在打开免费模型页面…" }}
            </p>
          </div>
          <p v-else class="free-model-hint">
            开关关着：网关没起，写作轮用的是别的模型。打开开关后，免费模型页面（DSH 的 Our Free
            Model 设置页）会出现在这一块里。
          </p>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./free-model-panel.css"></style>

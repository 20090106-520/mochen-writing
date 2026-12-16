<!-- 朱雀 AI 文本检测（2026-12-16）：从独立窗口改成嵌在主窗口里。

     【用户要什么】点左栏「扩展 · AI 味检测」就在软件里面用，不再单开一扇窗。
     真身是主进程的 `WebContentsView`（`zhuque-detector.ts`，与 DSH 界面内嵌同一套），
     这里只画外框、量出中间那块区域报给主进程——远程页面自己浮在上面，不参与 CSS 布局。 -->
<script setup lang="ts">
import { nextTick, onUnmounted, ref, toRef, watch } from "vue";
import type { DshUiRect } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { useZhuqueStore } from "../stores/useZhuqueStore";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

const zhuque = useZhuqueStore();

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

/** 内嵌页面跟面板走：开着就嵌进来，收起就一起收掉。 */
async function syncEmbed(): Promise<void> {
  await nextTick();
  if (props.visible) {
    if (!zhuque.uiOpen) await zhuque.openUi(rect());
    else syncRect();
    return;
  }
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
  observer?.disconnect();
  observer = null;
  // 面板没了还留着那块原生视图会飘在别的页面上：一起收掉。
  if (zhuque.uiOpen) void zhuque.closeUi();
});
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
            <p>腾讯朱雀那一页直接嵌在这里：粘贴正文测一测，测完关掉就回到稿子上。</p>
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
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./zhuque-panel.css"></style>

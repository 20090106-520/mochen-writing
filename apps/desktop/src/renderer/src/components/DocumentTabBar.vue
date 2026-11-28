<!-- 右栏文件标签条（从 DocumentPane.vue 抽出，纯展示：带名/关闭文案与 store 调用都留在父组件；
     这里只多一份「横向还能不能滚」的本地展示状态，用来决定两端渐隐，不外传、不读 store）。 -->
<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";

const props = defineProps<{
  /** 带名（「文稿标签」/「浏览标签」）：文案由父侧的 BAND_LABELS[mode] 传进来，这里不复制判定。 */
  label: string;
  /** 关闭按钮的 aria 文案：同样是父侧按 mode 选好的两句现成文案，不许在子组件里硬编码成单一句式。 */
  closeLabel: string;
  tabs: { id: string; title: string }[];
  activeId: string | null;
}>();
const emit = defineEmits<{ select: [id: string]; close: [] }>();

const scrollEl = ref<HTMLElement | null>(null);
const fadeStart = ref(false);
const fadeEnd = ref(false);
let resizeObserver: ResizeObserver | null = null;

/* 页签超出宽度时，两端各渐隐 18px：左边渐隐只在已经滚过起点时出现，右边渐隐在没滚到底时出现。
   2px 容差留给亚像素换算：真机 1440×902 下 max 会算出 653.x，滚到整 653 时若只留 1px
   仍判定「没到底」，右端渐隐会一直亮着。 */
function syncFades(): void {
  const el = scrollEl.value;
  if (el === null) return;
  const max = el.scrollWidth - el.clientWidth;
  fadeStart.value = el.scrollLeft > 2;
  fadeEnd.value = max > 2 && el.scrollLeft < max - 2;
}

watch(
  () => props.tabs.length,
  () => {
    void nextTick(syncFades);
  }
);

onMounted(() => {
  syncFades();
  if (scrollEl.value !== null) {
    resizeObserver = new ResizeObserver(syncFades);
    resizeObserver.observe(scrollEl.value);
  }
  window.addEventListener("resize", syncFades);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  window.removeEventListener("resize", syncFades);
});
</script>

<template>
  <nav class="section-tabs-bar" :aria-label="label">
    <div
      ref="scrollEl"
      class="section-tabs-scroll"
      :class="{ 'is-fade-start': fadeStart, 'is-fade-end': fadeEnd }"
      role="tablist"
      @scroll.passive="syncFades"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="section-tab"
        :class="{ 'is-active': tab.id === activeId }"
        type="button"
        role="tab"
        :aria-selected="tab.id === activeId"
        :title="tab.title"
        @click="emit('select', tab.id)"
      >
        {{ tab.title }}
      </button>
    </div>
    <button
      v-if="tabs.length"
      class="section-tabs-remove"
      type="button"
      :aria-label="closeLabel"
      @click="emit('close')"
    >
      <AppIcon name="minus" :size="16" />
    </button>
  </nav>
</template>

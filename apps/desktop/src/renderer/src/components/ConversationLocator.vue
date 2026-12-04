<!-- 长对话定位（2026-12-01）：一列「第 N 轮 · 那句提问」，点一下滚到那一条。
     条目判据在 utils/conversation-locator.ts（轮次与卡头同一份）。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import type { AgentEvent } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { conversationLocatorEntries } from "../utils/conversation-locator";

const props = defineProps<{ items: AgentEvent[] }>();
const entries = computed(() => conversationLocatorEntries(props.items));
const open = ref(false);
const root = ref<HTMLElement | null>(null);

/**
 * 只滚对话那一格，不用 `scrollIntoView`：后者会连带滚动祖先（在 Electron 里表现为整页跳一下），
 * 而且目标的 `offsetTop` 还取决于哪一层是 offsetParent。这里直接用两块矩形相减，
 * 再把「目标要贴顶」换算成 scrollTop，只碰 `.conversation-scroll` 这一个滚动容器。
 */
function jump(id: string): void {
  open.value = false;
  const host = root.value?.closest(".conversation-scroll-shell");
  const scroller =
    host?.querySelector<HTMLElement>(".conversation-scroll") ??
    root.value?.closest<HTMLElement>(".conversation-scroll") ??
    null;
  if (scroller === null) return;
  let target: HTMLElement | null = null;
  for (const block of scroller.querySelectorAll<HTMLElement>(".agent-block")) {
    if (block.dataset.blockId === id) {
      target = block;
      break;
    }
  }
  if (target === null) return;
  const top =
    target.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop -
    // 余量 8 → 16（2026-12-02）：定位块不再贴着滚动区上沿，与 .agent-block 的 scroll-margin-block 同档。
    16;
  scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}
</script>

<template>
  <div v-if="entries.length >= 2" ref="root" class="conversation-locator">
    <button
      type="button"
      class="conversation-locator-toggle"
      :aria-expanded="open"
      title="跳到某一轮提问"
      @click="open = !open"
    >
      <AppIcon name="list" :size="13" />
      <span>定位消息 · {{ entries.length }}</span>
    </button>
    <ol v-if="open" class="conversation-locator-list">
      <li v-for="entry in entries" :key="entry.turnId">
        <button type="button" :title="entry.label" @click="jump(entry.id)">
          <span class="conversation-locator-text">{{ entry.label }}</span>
        </button>
      </li>
    </ol>
  </div>
</template>

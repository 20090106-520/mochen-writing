<!-- 编辑器页脚左侧那半格（2026-11-16 从 DocumentPane.vue 搬出）。
     搬的理由是行数预算：DocumentPane 已贴 800 行上限，而这一格要新增本章读数胶囊。
     搬的是模板，不是判定：正文/阅读时长/目标三格的口径与保存状态一字未动。 -->
<script setup lang="ts">
import { computed } from "vue";
import type { DocRef } from "@mochen/contracts";
import ChapterQuota from "./ChapterQuota.vue";
import StyleReadoutChips from "./StyleReadoutChips.vue";
import { useBookStore, type RightPaneMode } from "../stores/useBookStore";
import { useLayoutStore } from "../stores/layoutStore";
import { chapterChipsOf } from "../utils/style-readout";
import { volumeQuotaStats } from "../utils/volume-quota";

const props = defineProps<{
  mode: RightPaneMode;
  characterCount: number;
  readingTimeLabel: string;
  activeDoc: DocRef | null;
  stateText: string;
}>();

const book = useBookStore();
const layout = useLayoutStore();
/** 随草稿实时变：扫的是编辑器里这一篇的当前内容，不是盘上那份。 */
const chips = computed(() => chapterChipsOf(book.draft));

/**
 * 分卷页脚的「本卷已写」：卷纲自己列出的章 → 书内那一篇的扫描字数。
 * 卷纲还没列出任何章（或都还没建稿）时返回 null，页脚就不摆这一格——
 * 一个永远显示 0 的目标输入框比不摆更误导。
 */
const volumeStats = computed(() => {
  if (props.activeDoc?.kind !== "volume") return null;
  const stats = volumeQuotaStats(book.draft, book.docs);
  return stats.chapterCount > 0 ? stats : null;
});

/**
 * 干净态的那句「已保存到本机」与最右边的「已保存」按钮重复（2026-12-02）。
 * 400px 栏宽里它占 60px，把「腔调」读数挤成 40px；干净时改成只读屏可见，
 * 宽度让给读数胶囊。有未保存修改、或有 notice 要说时照常显示。
 */
const quiet = computed(() => props.mode === "manuscript" && !book.dirty && !book.notice);

/**
 * 400px 栏里阅读时长被 container query 收起（见 editor-pane.css 的紧凑档），但读数不该凭空消失：
 * 挂在字数入口的 title 上，鼠标悬停「正文 N 字」仍能看到「约 N 分钟阅读」。宽栏照旧显示两处也不冲突。
 */
const wordCountTitle = computed(() =>
  props.readingTimeLabel
    ? `字数统计：全书字数、章节分布与写作目标进度 · ${props.readingTimeLabel}`
    : "字数统计：全书字数、章节分布与写作目标进度"
);
</script>

<template>
  <div class="editor-footer-meta">
    <template v-if="mode === 'manuscript'">
      <!-- 2026-12-18：字数统计面板的入口从栏头搬到这里——读数的位置就是看详情的入口，头部少一枚图标。 -->
      <button
        class="editor-wordcount-button"
        type="button"
        aria-label="字数统计"
        :title="wordCountTitle"
        @click="layout.openWordCount()"
      >
        正文 {{ characterCount.toLocaleString("zh-CN") }} 字
      </button>
      <span class="reading-time">{{ readingTimeLabel }}</span>
      <ChapterQuota
        v-if="activeDoc?.kind === 'chapter'"
        :chars="characterCount"
        :rel-path="activeDoc?.relPath ?? ''"
      />
      <ChapterQuota
        v-else-if="activeDoc?.kind === 'volume' && volumeStats"
        scope="volume"
        :chars="volumeStats.chars"
        :rel-path="activeDoc.relPath"
      />
    </template>
    <!-- 批次 5-⑳：保存状态全栏只此一处（栏头那份已去掉，见上）。`is-dirty` 是从那边搬过来的：
         原来只有栏头那份会变色，去掉副本若不补上，「有未保存修改」就只剩字面变化、丢了告警色。 -->
    <span
      class="editor-save-status"
      :class="{ 'is-dirty': book.dirty, 'is-quiet': quiet }"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ book.notice || stateText }}
    </span>
    <StyleReadoutChips v-if="mode === 'manuscript'" :chips="chips" />
  </div>
</template>

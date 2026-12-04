<script setup lang="ts">
/**
 * 面板加载骨架（2026-12-02）。
 *
 * 只做一件事：把 `editor-pane.css` 那族现成的骨架条（`.editor-skeleton-line`，
 * 12px 高、6px 圆角、1.4s 呼吸、逐行错开）搬进面板里，**不另写一套皮肤**。
 * 用在「打开/切章时数据还没回来」的地方（存稿仪表、交稿体检、关联章节），
 * 让空档读成「正在来」，而不是「没有内容」。
 */
withDefaults(defineProps<{ lines?: number; label?: string }>(), {
  lines: 3,
  label: "正在载入"
});
</script>

<template>
  <div class="panel-skeleton" role="status" aria-live="polite" :aria-label="label">
    <span v-for="n in lines" :key="n" class="editor-skeleton-line" />
  </div>
</template>

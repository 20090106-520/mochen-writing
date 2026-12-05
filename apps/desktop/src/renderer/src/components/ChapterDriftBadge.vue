<!-- 章节列表的腔调偏离标（2026-11-16）。
     文字恒为「偏」，档位只改颜色：warn 用淡字、off 用告警色；悬停说明说清哪一维偏了多少。
     数据来自 useStyleReadoutStore（按盘上正文量，打开书后一次性扫描）。
     2026-12-05：全书扫描改由 LeftSidebar 触发一次；本组件不挂 watch，只管读自己那一格。 -->
<script setup lang="ts">
import { computed } from "vue";
import { useStyleReadoutStore } from "../stores/useStyleReadoutStore";

const props = defineProps<{ relPath: string }>();

const readout = useStyleReadoutStore();

const mark = computed(() => readout.marks[props.relPath]);
</script>

<template>
  <span
    v-if="mark"
    class="tree-drift"
    :class="{ 'is-off': mark.severity === 'off' }"
    :title="mark.title"
    >偏</span
  >
</template>

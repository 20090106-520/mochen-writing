<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    width?: string;
    height?: string;
    radius?: string;
    circle?: boolean;
    lines?: number;
    animated?: boolean;
  }>(),
  {
    width: "100%",
    height: "12px",
    radius: "var(--kit-radius-sm)",
    circle: false,
    lines: 1,
    animated: true
  }
);

const blockStyle = computed(() => ({
  width: props.width,
  height: props.height,
  borderRadius: props.circle ? "50%" : props.radius
}));

const lineStyle = (index: number) => ({
  height: props.height,
  borderRadius: props.radius,
  width: index === props.lines - 1 && props.lines > 1 ? "62%" : "100%"
});
</script>

<template>
  <div :class="['m-skeleton', { 'is-animated': animated, 'is-circle': circle }]" aria-hidden="true">
    <template v-if="lines > 1">
      <span
        v-for="index in lines"
        :key="index"
        class="m-skeleton__bar"
        :style="lineStyle(index - 1)"
      />
    </template>
    <span v-else class="m-skeleton__bar" :style="blockStyle" />
  </div>
</template>

<style scoped>
.m-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}

.m-skeleton.is-circle {
  width: auto;
  flex: none;
}

.m-skeleton__bar {
  display: block;
  background: linear-gradient(
    90deg,
    var(--kit-surface-hover) 20%,
    var(--kit-surface-selected) 40%,
    var(--kit-surface-hover) 60%
  );
  background-size: 300% 100%;
}

.m-skeleton.is-animated .m-skeleton__bar {
  animation: m-skeleton-shimmer 1.5s var(--kit-ease) infinite;
}

@keyframes m-skeleton-shimmer {
  from {
    background-position: 100% 0;
  }
  to {
    background-position: -100% 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .m-skeleton.is-animated .m-skeleton__bar {
    animation: none;
  }
}
</style>

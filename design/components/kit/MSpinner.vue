<script setup lang="ts">
type SpinnerSize = "sm" | "md" | "lg";

withDefaults(
  defineProps<{
    size?: SpinnerSize;
    label?: string;
  }>(),
  {
    size: "md",
    label: "加载中"
  }
);
</script>

<template>
  <span :class="['m-spinner', `m-spinner--${size}`]" role="status">
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" opacity="0.18" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>
    <span class="kit-sr-only">{{ label }}</span>
  </span>
</template>

<style scoped>
.m-spinner {
  --_size: 18px;

  display: inline-flex;
  width: var(--_size);
  height: var(--_size);
  color: var(--kit-accent);
  vertical-align: -3px;
}

.m-spinner--sm {
  --_size: 14px;
}

.m-spinner--lg {
  --_size: 24px;
}

.m-spinner svg {
  width: 100%;
  height: 100%;
  animation: m-spinner-spin 780ms linear infinite;
}

@keyframes m-spinner-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .m-spinner svg {
    animation-duration: 1800ms;
  }
}
</style>

<script setup lang="ts">
type EmptySize = "sm" | "md";

withDefaults(
  defineProps<{
    title?: string;
    description?: string;
    size?: EmptySize;
  }>(),
  {
    title: "这里还是空的",
    description: "",
    size: "md"
  }
);
</script>

<template>
  <div :class="['m-empty', `m-empty--${size}`]">
    <div class="m-empty__art" aria-hidden="true">
      <span class="m-empty__ring" />
      <span class="m-empty__well">
        <slot name="icon">
          <svg viewBox="0 0 24 24" fill="none">
            <path
              d="M6 5.5h9.5A2.5 2.5 0 0 1 18 8v8.5H9.5A2.5 2.5 0 0 1 7 14V7"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
            <path d="M7 14.5h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
          </svg>
        </slot>
      </span>
    </div>
    <p class="m-empty__title">{{ title }}</p>
    <p v-if="description" class="m-empty__desc">{{ description }}</p>
    <div v-if="$slots.action" class="m-empty__action">
      <slot name="action" />
    </div>
  </div>
</template>

<style scoped>
.m-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
  color: var(--kit-text);
  font-family: var(--kit-font-ui);
  text-align: center;
}

.m-empty--sm {
  padding: 24px 16px;
}

.m-empty__art {
  position: relative;
  display: grid;
  width: 52px;
  height: 52px;
  margin-bottom: 14px;
  place-items: center;
}

.m-empty__ring {
  position: absolute;
  inset: 0;
  border: 1px dashed color-mix(in srgb, var(--kit-line-strong) 70%, transparent);
  border-radius: 50%;
}

.m-empty__well {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid var(--kit-line);
  border-radius: 50%;
  background: var(--kit-surface-sunken);
  color: var(--kit-text-3);
  box-shadow: var(--kit-inset-highlight);
}

.m-empty__well :deep(svg) {
  width: 18px;
  height: 18px;
}

.m-empty--sm .m-empty__art {
  width: 42px;
  height: 42px;
  margin-bottom: 10px;
}

.m-empty--sm .m-empty__well {
  width: 30px;
  height: 30px;
}

.m-empty--sm .m-empty__well :deep(svg) {
  width: 15px;
  height: 15px;
}

.m-empty__title {
  margin: 0;
  font-family: var(--kit-font-display);
  font-size: var(--kit-text-xl);
  font-weight: 600;
  letter-spacing: 0.02em;
  line-height: 1.5;
}

.m-empty--sm .m-empty__title {
  font-size: var(--kit-text-md);
  font-family: var(--kit-font-ui);
  font-weight: 600;
}

.m-empty__desc {
  max-width: 300px;
  margin: 6px 0 0;
  color: var(--kit-text-3);
  font-size: var(--kit-text-sm);
  line-height: 1.65;
}

.m-empty__action {
  margin-top: 16px;
}

.m-empty--sm .m-empty__action {
  margin-top: 12px;
}
</style>

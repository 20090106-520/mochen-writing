<script setup lang="ts">
import { computed } from "vue";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "icon";
type ButtonSize = "sm" | "md" | "lg";

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    loading?: boolean;
    block?: boolean;
    ariaLabel?: string;
  }>(),
  {
    variant: "primary",
    size: "md",
    type: "button",
    disabled: false,
    loading: false,
    block: false
  }
);

const isDisabled = computed(() => props.disabled || props.loading);
</script>

<template>
  <button
    :type="type"
    :disabled="isDisabled"
    :aria-label="ariaLabel"
    :aria-busy="loading || undefined"
    :class="[
      'm-btn',
      `m-btn--${variant}`,
      `m-btn--${size}`,
      { 'is-block': block, 'is-loading': loading }
    ]"
  >
    <span v-if="loading" class="m-btn__spinner" aria-hidden="true" />
    <span v-else-if="$slots.icon" class="m-btn__icon" aria-hidden="true">
      <slot name="icon" />
    </span>
    <span v-if="$slots.default && variant !== 'icon'" class="m-btn__label">
      <slot />
    </span>
  </button>
</template>

<style scoped>
.m-btn {
  --_h: var(--kit-control-md);
  --_pad: 14px;
  --_fs: var(--kit-text-md);
  --_radius: var(--kit-radius-md);

  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: var(--_h);
  padding: 0 var(--_pad);
  border: 1px solid transparent;
  border-radius: var(--_radius);
  font-family: var(--kit-font-ui);
  font-size: var(--_fs);
  font-weight: 550;
  line-height: 1;
  letter-spacing: 0.01em;
  white-space: nowrap;
  color: var(--kit-text);
  background: transparent;
  cursor: pointer;
  user-select: none;
  -webkit-app-region: no-drag;
  transition:
    background-color var(--kit-dur) var(--kit-ease),
    border-color var(--kit-dur) var(--kit-ease),
    color var(--kit-dur) var(--kit-ease),
    box-shadow var(--kit-dur) var(--kit-ease),
    transform var(--kit-dur-fast) var(--kit-ease);
}

.m-btn:focus-visible {
  outline: none;
  box-shadow: var(--kit-ring);
}

.m-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.m-btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  transform: none;
}

/* ---------- sizes ---------- */
.m-btn--sm {
  --_h: var(--kit-control-sm);
  --_pad: 10px;
  --_fs: var(--kit-text-sm);
  --_radius: var(--kit-radius-sm);
}

.m-btn--lg {
  --_h: var(--kit-control-lg);
  --_pad: 20px;
  --_fs: var(--kit-text-lg);
  --_radius: var(--kit-radius-lg);
}

/* ---------- variants ---------- */
.m-btn--primary {
  color: var(--kit-solid-contrast);
  background: var(--kit-solid);
  box-shadow: var(--kit-inset-highlight);
}

.m-btn--primary:hover:not(:disabled) {
  background: var(--kit-solid-hover);
}

.m-btn--primary:active:not(:disabled) {
  background: var(--kit-solid-active);
}

.m-btn--secondary {
  color: var(--kit-text);
  background: var(--kit-surface);
  border-color: var(--kit-line);
  box-shadow: var(--kit-shadow-1);
}

.m-btn--secondary:hover:not(:disabled) {
  background: var(--kit-surface-hover);
  border-color: var(--kit-line-strong);
}

.m-btn--secondary:active:not(:disabled) {
  background: var(--kit-surface-selected);
}

.m-btn--ghost {
  color: var(--kit-text-2);
}

.m-btn--ghost:hover:not(:disabled) {
  color: var(--kit-text);
  background: var(--kit-surface-hover);
}

.m-btn--ghost:active:not(:disabled) {
  background: var(--kit-surface-selected);
}

.m-btn--danger {
  color: var(--kit-on-danger);
  background: var(--kit-danger);
  box-shadow: var(--kit-inset-highlight);
}

.m-btn--danger:hover:not(:disabled) {
  background: var(--kit-danger-hover);
}

.m-btn--danger:active:not(:disabled) {
  background: var(--kit-danger-active);
}

.m-btn--icon {
  width: var(--_h);
  padding: 0;
  color: var(--kit-text-2);
}

.m-btn--icon:hover:not(:disabled) {
  color: var(--kit-text);
  background: var(--kit-surface-hover);
}

.m-btn--icon:active:not(:disabled) {
  background: var(--kit-surface-selected);
}

/* ---------- states ---------- */
.m-btn.is-block {
  width: 100%;
}

.m-btn.is-loading {
  cursor: progress;
}

.m-btn__icon,
.m-btn__icon :deep(svg) {
  display: inline-flex;
  width: var(--kit-icon-md);
  height: var(--kit-icon-md);
}

.m-btn--sm .m-btn__icon,
.m-btn--sm .m-btn__icon :deep(svg) {
  width: var(--kit-icon-sm);
  height: var(--kit-icon-sm);
}

.m-btn__spinner {
  width: 13px;
  height: 13px;
  border: 1.5px solid currentcolor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: m-btn-spin 700ms linear infinite;
}

@keyframes m-btn-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .m-btn__spinner {
    animation-duration: 1600ms;
  }
}
</style>

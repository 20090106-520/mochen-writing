<script setup lang="ts">
import { ref, watchEffect } from "vue";

type CheckboxSize = "sm" | "md";

const props = withDefaults(
  defineProps<{
    label?: string;
    description?: string;
    size?: CheckboxSize;
    disabled?: boolean;
    indeterminate?: boolean;
    ariaLabel?: string;
  }>(),
  {
    size: "md",
    disabled: false,
    indeterminate: false
  }
);

const model = defineModel<boolean>({ default: false });
const uid = `m-checkbox-${Math.random().toString(36).slice(2, 8)}`;
const inputRef = ref<HTMLInputElement | null>(null);

watchEffect(() => {
  if (inputRef.value) inputRef.value.indeterminate = props.indeterminate;
});
</script>

<template>
  <label :class="['m-checkbox', `m-checkbox--${size}`, { 'is-disabled': disabled }]">
    <input
      :id="uid"
      ref="inputRef"
      v-model="model"
      class="m-checkbox__input"
      type="checkbox"
      :disabled="disabled"
      :aria-label="ariaLabel || (!label && !$slots.default ? '复选框' : undefined)"
    />
    <span class="m-checkbox__box" aria-hidden="true">
      <svg v-if="indeterminate" viewBox="0 0 16 16" fill="none">
        <path d="M4.5 8h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      </svg>
      <svg v-else-if="model" viewBox="0 0 16 16" fill="none">
        <path
          d="M3.8 8.4L6.5 11L12.2 5"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
    <span v-if="label || description || $slots.default" class="m-checkbox__text">
      <span class="m-checkbox__label">
        <slot>{{ label }}</slot>
      </span>
      <span v-if="description" class="m-checkbox__desc">{{ description }}</span>
    </span>
  </label>
</template>

<style scoped>
.m-checkbox {
  --_box: 16px;
  --_gap: 9px;

  display: inline-flex;
  align-items: flex-start;
  gap: var(--_gap);
  color: var(--kit-text);
  font-family: var(--kit-font-ui);
  cursor: pointer;
  user-select: none;
}

.m-checkbox--sm {
  --_box: 14px;
  --_gap: 7px;
}

.m-checkbox.is-disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.m-checkbox__input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

.m-checkbox__box {
  display: grid;
  flex: none;
  width: var(--_box);
  height: var(--_box);
  margin-top: 1px;
  place-items: center;
  border: 1px solid var(--kit-line-strong);
  border-radius: var(--kit-radius-xs);
  background: var(--kit-surface);
  color: transparent;
  transition:
    background-color var(--kit-dur-fast) var(--kit-ease),
    border-color var(--kit-dur-fast) var(--kit-ease),
    box-shadow var(--kit-dur-fast) var(--kit-ease);
}

.m-checkbox:hover:not(.is-disabled) .m-checkbox__box {
  border-color: var(--kit-accent);
}

.m-checkbox__input:checked + .m-checkbox__box,
.m-checkbox__input:indeterminate + .m-checkbox__box {
  border-color: var(--kit-accent);
  background: var(--kit-accent);
  color: var(--kit-on-accent);
}

.m-checkbox__input:focus-visible + .m-checkbox__box {
  box-shadow: var(--kit-ring);
}

.m-checkbox__box svg {
  width: calc(var(--_box) - 3px);
  height: calc(var(--_box) - 3px);
}

.m-checkbox__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.m-checkbox__label {
  color: var(--kit-text);
  font-size: var(--kit-text-md);
  font-weight: 500;
  line-height: 1.35;
}

.m-checkbox--sm .m-checkbox__label {
  font-size: var(--kit-text-sm);
  line-height: 1.3;
}

.m-checkbox__desc {
  color: var(--kit-text-3);
  font-size: var(--kit-text-xs);
  line-height: 1.45;
}
</style>

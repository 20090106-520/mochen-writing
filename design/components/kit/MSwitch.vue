<script setup lang="ts">
type SwitchSize = "sm" | "md";

const props = withDefaults(
  defineProps<{
    label?: string;
    description?: string;
    size?: SwitchSize;
    disabled?: boolean;
    ariaLabel?: string;
  }>(),
  {
    size: "md",
    disabled: false
  }
);

const model = defineModel<boolean>({ default: false });
const uid = `m-switch-${Math.random().toString(36).slice(2, 8)}`;
</script>

<template>
  <label :class="['m-switch', `m-switch--${size}`, { 'is-disabled': disabled }]">
    <input
      :id="uid"
      v-model="model"
      class="m-switch__input"
      type="checkbox"
      role="switch"
      :disabled="disabled"
      :aria-label="ariaLabel || (!label && !$slots.default ? '开关' : undefined)"
    />
    <span class="m-switch__track" aria-hidden="true">
      <span class="m-switch__knob" />
    </span>
    <span v-if="label || description || $slots.default" class="m-switch__text">
      <span class="m-switch__label">
        <slot>{{ label }}</slot>
      </span>
      <span v-if="description" class="m-switch__desc">{{ description }}</span>
    </span>
  </label>
</template>

<style scoped>
.m-switch {
  --_w: 34px;
  --_h: 20px;
  --_knob: 16px;
  --_gap: 10px;

  display: inline-flex;
  align-items: flex-start;
  gap: var(--_gap);
  color: var(--kit-text);
  font-family: var(--kit-font-ui);
  cursor: pointer;
  user-select: none;
}

.m-switch--sm {
  --_w: 28px;
  --_h: 16px;
  --_knob: 12px;
  --_gap: 8px;
}

.m-switch.is-disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.m-switch__input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

.m-switch__track {
  position: relative;
  display: block;
  flex: none;
  width: var(--_w);
  height: var(--_h);
  margin-top: 1px;
  border-radius: var(--kit-radius-full);
  background: color-mix(in srgb, var(--kit-text) 18%, transparent);
  transition: background-color var(--kit-dur) var(--kit-ease);
}

.m-switch:hover:not(.is-disabled) .m-switch__track {
  background: color-mix(in srgb, var(--kit-text) 28%, transparent);
}

.m-switch__knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: var(--_knob);
  height: var(--_knob);
  border-radius: 50%;
  background: var(--kit-surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--kit-text) 30%, transparent);
  transition: transform var(--kit-dur) var(--kit-ease);
}

.m-switch__input:checked + .m-switch__track {
  background: var(--kit-accent);
}

.m-switch__input:checked + .m-switch__track .m-switch__knob {
  transform: translateX(calc(var(--_w) - var(--_knob) - 4px));
}

.m-switch__input:focus-visible + .m-switch__track {
  box-shadow: var(--kit-ring);
}

.m-switch__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-top: 0;
}

.m-switch__label {
  color: var(--kit-text);
  font-size: var(--kit-text-md);
  font-weight: 500;
  line-height: 1.35;
}

.m-switch--sm .m-switch__label {
  font-size: var(--kit-text-sm);
  line-height: 1.25;
}

.m-switch__desc {
  color: var(--kit-text-3);
  font-size: var(--kit-text-xs);
  line-height: 1.45;
}
</style>

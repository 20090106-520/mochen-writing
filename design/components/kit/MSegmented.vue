<script setup lang="ts">
import { ref } from "vue";

type SegmentedValue = string | number;
type SegmentedSize = "sm" | "md" | "lg";

interface SegmentedOption {
  label: string;
  value: SegmentedValue;
  disabled?: boolean;
}

const props = withDefaults(
  defineProps<{
    options: SegmentedOption[];
    size?: SegmentedSize;
    disabled?: boolean;
    block?: boolean;
    ariaLabel?: string;
  }>(),
  {
    size: "md",
    disabled: false,
    block: false
  }
);

const model = defineModel<SegmentedValue>();
const emit = defineEmits<{ change: [value: SegmentedValue] }>();

const buttons = ref<HTMLButtonElement[]>([]);

function select(option: SegmentedOption, index: number) {
  if (props.disabled || option.disabled) return;
  model.value = option.value;
  emit("change", option.value);
  buttons.value[index]?.focus({ preventScroll: true });
}

function onKeydown(event: KeyboardEvent, index: number) {
  if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    return;
  }
  event.preventDefault();

  const total = props.options.length;
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
  let next = index;

  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = total - 1;
  else {
    for (let offset = 1; offset <= total; offset += 1) {
      const candidate = (index + step * offset + total) % total;
      if (!props.options[candidate]?.disabled) {
        next = candidate;
        break;
      }
    }
  }

  const option = props.options[next];
  if (option && !option.disabled) select(option, next);
}
</script>

<template>
  <div
    :class="['m-segmented', `m-segmented--${size}`, { 'is-block': block, 'is-disabled': disabled }]"
    role="radiogroup"
    :aria-label="ariaLabel"
  >
    <button
      v-for="(option, index) in options"
      :key="String(option.value)"
      ref="buttons"
      type="button"
      role="radio"
      :aria-checked="model === option.value"
      :tabindex="model === option.value || (!model && index === 0) ? 0 : -1"
      :disabled="disabled || option.disabled"
      :class="['m-segmented__item', { 'is-active': model === option.value }]"
      @click="select(option, index)"
      @keydown="onKeydown($event, index)"
    >
      <slot name="icon" :option="option" :active="model === option.value" />
      <span>{{ option.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.m-segmented {
  --_h: 30px;
  --_pad: 3px;
  --_fs: var(--kit-text-sm);
  --_radius: 9px;

  display: inline-flex;
  align-items: stretch;
  gap: 2px;
  height: calc(var(--_h) + var(--_pad) * 2);
  padding: var(--_pad);
  border: 1px solid var(--kit-line);
  border-radius: var(--_radius);
  background: var(--kit-surface-sunken);
}

.m-segmented--sm {
  --_h: 24px;
  --_fs: var(--kit-text-xs);
  --_radius: var(--kit-radius-sm);
}

.m-segmented--lg {
  --_h: 36px;
  --_fs: var(--kit-text-md);
  --_radius: 10px;
}

.m-segmented.is-block {
  display: flex;
  width: 100%;
}

.m-segmented.is-block .m-segmented__item {
  flex: 1;
}

.m-segmented.is-disabled {
  opacity: 0.5;
}

.m-segmented__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: var(--_h);
  padding: 0 12px;
  border: 0;
  border-radius: calc(var(--_radius) - var(--_pad) + 1px);
  background: transparent;
  color: var(--kit-text-2);
  font-family: var(--kit-font-ui);
  font-size: var(--_fs);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--kit-dur) var(--kit-ease),
    background-color var(--kit-dur) var(--kit-ease),
    box-shadow var(--kit-dur) var(--kit-ease);
}

.m-segmented__item:hover:not(:disabled):not(.is-active) {
  color: var(--kit-text);
}

.m-segmented__item:focus-visible {
  outline: none;
  box-shadow: var(--kit-ring);
}

.m-segmented__item.is-active {
  color: var(--kit-text);
  background: var(--kit-surface);
  box-shadow:
    0 1px 2px color-mix(in srgb, var(--kit-text) 10%, transparent),
    inset 0 0 0 1px var(--kit-line-soft);
}

.m-segmented__item:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.m-segmented__item :deep(svg) {
  width: 14px;
  height: 14px;
}

.m-segmented--sm .m-segmented__item {
  padding: 0 9px;
}
</style>

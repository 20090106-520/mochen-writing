<script setup lang="ts">
import { computed, ref } from "vue";

type InputSize = "sm" | "md" | "lg";

const props = withDefaults(
  defineProps<{
    size?: InputSize;
    type?: string;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    invalid?: boolean;
    clearable?: boolean;
    ariaLabel?: string;
    autocomplete?: string;
  }>(),
  {
    size: "md",
    type: "text",
    placeholder: "",
    disabled: false,
    readonly: false,
    invalid: false,
    clearable: false,
    autocomplete: "off"
  }
);

const model = defineModel<string | number>({ default: "" });
const emit = defineEmits<{ clear: [] }>();

const inputRef = ref<HTMLInputElement | null>(null);
const hasValue = computed(() => String(model.value ?? "").length > 0);

function clear() {
  model.value = "";
  emit("clear");
  inputRef.value?.focus();
}

defineExpose({ focus: () => inputRef.value?.focus() });
</script>

<template>
  <label
    :class="[
      'm-input',
      `m-input--${size}`,
      {
        'is-disabled': disabled,
        'is-readonly': readonly,
        'is-invalid': invalid,
        'has-prefix': !!$slots.prefix,
        'has-suffix': !!$slots.suffix || clearable
      }
    ]"
  >
    <span v-if="$slots.prefix" class="m-input__affix m-input__prefix" aria-hidden="true">
      <slot name="prefix" />
    </span>

    <input
      ref="inputRef"
      v-model="model"
      class="m-input__native"
      :type="type"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      :autocomplete="autocomplete"
    />

    <button
      v-if="clearable && hasValue && !disabled && !readonly"
      type="button"
      class="m-input__clear"
      aria-label="清除输入"
      @mousedown.prevent
      @click.prevent="clear"
    >
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M4.5 4.5l7 7m0-7l-7 7"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        />
      </svg>
    </button>

    <span v-else-if="$slots.suffix" class="m-input__affix m-input__suffix">
      <slot name="suffix" />
    </span>
  </label>
</template>

<style scoped>
.m-input {
  --_h: var(--kit-control-md);
  --_fs: var(--kit-text-md);
  --_radius: var(--kit-radius-md);

  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: var(--_h);
  padding: 0 11px;
  border: 1px solid var(--kit-line);
  border-radius: var(--_radius);
  background: var(--kit-surface);
  color: var(--kit-text);
  cursor: text;
  transition:
    border-color var(--kit-dur) var(--kit-ease),
    box-shadow var(--kit-dur) var(--kit-ease),
    background-color var(--kit-dur) var(--kit-ease);
}

.m-input:hover:not(.is-disabled):not(.is-readonly) {
  border-color: var(--kit-line-strong);
}

.m-input:focus-within {
  border-color: var(--kit-accent);
  box-shadow: var(--kit-ring);
}

.m-input.is-invalid {
  border-color: var(--kit-danger);
}

.m-input.is-invalid:focus-within {
  box-shadow: var(--kit-ring-danger);
}

.m-input.is-disabled {
  background: var(--kit-surface-sunken);
  color: var(--kit-text-3);
  cursor: not-allowed;
  opacity: 0.7;
}

.m-input.is-readonly {
  background: var(--kit-surface-sunken);
  cursor: default;
}

.m-input--sm {
  --_h: var(--kit-control-sm);
  --_fs: var(--kit-text-sm);
  --_radius: var(--kit-radius-sm);
  padding: 0 9px;
}

.m-input--lg {
  --_h: var(--kit-control-lg);
  --_fs: var(--kit-text-lg);
  --_radius: var(--kit-radius-lg);
  padding: 0 13px;
}

.m-input__native {
  min-width: 0;
  flex: 1;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font-family: var(--kit-font-ui);
  font-size: var(--_fs);
  line-height: 1;
}

.m-input__native::placeholder {
  color: var(--kit-text-3);
}

.m-input__native:disabled {
  cursor: not-allowed;
}

.m-input__affix {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--kit-text-3);
}

.m-input__affix :deep(svg) {
  width: var(--kit-icon-md);
  height: var(--kit-icon-md);
}

.m-input__suffix {
  margin-left: auto;
}

.m-input__clear {
  display: grid;
  flex: none;
  width: 18px;
  height: 18px;
  margin-right: -2px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--kit-text-3);
  cursor: pointer;
}

.m-input__clear:hover {
  background: var(--kit-surface-hover);
  color: var(--kit-text);
}

.m-input__clear:focus-visible {
  outline: none;
  box-shadow: var(--kit-ring);
}

.m-input__clear svg {
  width: 12px;
  height: 12px;
}
</style>

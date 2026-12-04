<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";

type SelectValue = string | number | null;
type SelectSize = "sm" | "md" | "lg";

interface SelectOption {
  label: string;
  value: SelectValue;
  description?: string;
  disabled?: boolean;
}

const props = withDefaults(
  defineProps<{
    options: SelectOption[];
    placeholder?: string;
    size?: SelectSize;
    disabled?: boolean;
    invalid?: boolean;
    ariaLabel?: string;
  }>(),
  {
    placeholder: "请选择",
    size: "md",
    disabled: false,
    invalid: false
  }
);

const model = defineModel<SelectValue>({ default: null });
const emit = defineEmits<{ change: [value: SelectValue] }>();

const uid = `m-select-${Math.random().toString(36).slice(2, 8)}`;
const listId = `${uid}-list`;

const triggerRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLDivElement | null>(null);
const open = ref(false);
const activeIndex = ref(-1);
const panelStyle = ref<Record<string, string>>({});

const selectedOption = computed(() => props.options.find((item) => item.value === model.value));
const displayLabel = computed(() => selectedOption.value?.label ?? "");

function isSelectable(option: SelectOption) {
  return !option.disabled;
}

function firstEnabledIndex(from: number, step: 1 | -1) {
  const total = props.options.length;
  for (let offset = 1; offset <= total; offset += 1) {
    const index = (from + step * offset + total) % total;
    if (isSelectable(props.options[index])) return index;
  }
  return -1;
}

function measure() {
  const trigger = triggerRef.value;
  const panel = panelRef.value;
  if (!trigger || !panel) return;

  const rect = trigger.getBoundingClientRect();
  const panelHeight = panel.offsetHeight;
  const openUp = window.innerHeight - rect.bottom < panelHeight + 12 && rect.top > panelHeight + 12;

  panelStyle.value = {
    left: `${rect.left}px`,
    top: openUp ? `${rect.top - panelHeight - 6}px` : `${rect.bottom + 6}px`,
    width: `${rect.width}px`
  };
}

function onViewportChange() {
  measure();
}

function onPointerDown(event: PointerEvent) {
  const target = event.target as Node | null;
  if (!target) return;
  if (triggerRef.value?.contains(target) || panelRef.value?.contains(target)) return;
  close(false);
}

function attachListeners() {
  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("resize", onViewportChange);
  document.addEventListener("pointerdown", onPointerDown, true);
}

function detachListeners() {
  window.removeEventListener("scroll", onViewportChange, true);
  window.removeEventListener("resize", onViewportChange);
  document.removeEventListener("pointerdown", onPointerDown, true);
}

async function openPanel() {
  if (props.disabled || open.value) return;
  open.value = true;
  const selectedIndex = props.options.findIndex((item) => item.value === model.value);
  activeIndex.value = selectedIndex >= 0 ? selectedIndex : firstEnabledIndex(-1, 1);
  await nextTick();
  measure();
  panelRef.value?.focus({ preventScroll: true });
  attachListeners();
}

function close(restoreFocus = true) {
  if (!open.value) return;
  open.value = false;
  detachListeners();
  if (restoreFocus) triggerRef.value?.focus({ preventScroll: true });
}

function choose(option: SelectOption) {
  if (option.disabled) return;
  model.value = option.value;
  emit("change", option.value);
  close();
}

function move(step: 1 | -1) {
  const start = activeIndex.value >= 0 ? activeIndex.value : step === 1 ? -1 : 0;
  const next = firstEnabledIndex(start, step);
  if (next >= 0) activeIndex.value = next;
}

function onKeydown(event: KeyboardEvent) {
  if (props.disabled) return;

  if (!open.value) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      openPanel();
    }
    return;
  }

  switch (event.key) {
    case "ArrowDown":
      event.preventDefault();
      move(1);
      break;
    case "ArrowUp":
      event.preventDefault();
      move(-1);
      break;
    case "Home":
      event.preventDefault();
      activeIndex.value = firstEnabledIndex(-1, 1);
      break;
    case "End":
      event.preventDefault();
      activeIndex.value = firstEnabledIndex(0, -1);
      break;
    case "Enter": {
      event.preventDefault();
      const option = props.options[activeIndex.value];
      if (option) choose(option);
      break;
    }
    case "Escape":
      event.preventDefault();
      close();
      break;
    case "Tab":
      close(false);
      break;
  }
}

function toggle() {
  if (open.value) close();
  else openPanel();
}

watch(open, (value) => {
  if (!value) detachListeners();
});

onBeforeUnmount(detachListeners);
</script>

<template>
  <div :class="['m-select', `m-select--${size}`, { 'is-open': open, 'is-invalid': invalid }]">
    <button
      ref="triggerRef"
      type="button"
      class="m-select__trigger"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="listId"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      :aria-activedescendant="
        open && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
      "
      :disabled="disabled"
      @click="toggle"
      @keydown="onKeydown"
    >
      <span :class="['m-select__value', { 'is-placeholder': !selectedOption }]">
        {{ selectedOption?.label ?? placeholder }}
      </span>
      <svg class="m-select__chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M4 6.5L8 10.5L12 6.5"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>

    <Teleport to="body">
      <Transition name="m-select-pop">
        <div
          v-if="open"
          :id="listId"
          ref="panelRef"
          class="m-select__panel"
          role="listbox"
          tabindex="-1"
          :aria-activedescendant="activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined"
          :style="panelStyle"
          @keydown="onKeydown"
        >
          <div
            v-for="(option, index) in options"
            :id="`${listId}-option-${index}`"
            :key="String(option.value)"
            :class="[
              'm-select__option',
              {
                'is-active': index === activeIndex,
                'is-selected': option.value === model,
                'is-disabled': option.disabled
              }
            ]"
            role="option"
            :aria-selected="option.value === model"
            :aria-disabled="option.disabled || undefined"
            @pointerenter="!option.disabled && (activeIndex = index)"
            @click="choose(option)"
          >
            <span class="m-select__option-text">
              <span class="m-select__option-label">{{ option.label }}</span>
              <span v-if="option.description" class="m-select__option-desc">
                {{ option.description }}
              </span>
            </span>
            <svg
              v-if="option.value === model"
              class="m-select__check"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3.5 8.5L6.5 11.5L12.5 4.5"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.m-select {
  --_h: var(--kit-control-md);
  --_fs: var(--kit-text-md);
  --_radius: var(--kit-radius-md);

  position: relative;
  width: 100%;
}

.m-select__trigger {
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
  font-family: var(--kit-font-ui);
  font-size: var(--_fs);
  text-align: left;
  cursor: pointer;
  transition:
    border-color var(--kit-dur) var(--kit-ease),
    box-shadow var(--kit-dur) var(--kit-ease),
    background-color var(--kit-dur) var(--kit-ease);
}

.m-select__trigger:hover:not(:disabled) {
  border-color: var(--kit-line-strong);
}

.m-select__trigger:focus-visible,
.m-select.is-open .m-select__trigger {
  outline: none;
  border-color: var(--kit-accent);
  box-shadow: var(--kit-ring);
}

.m-select.is-invalid .m-select__trigger {
  border-color: var(--kit-danger);
}

.m-select.is-invalid .m-select__trigger:focus-visible,
.m-select.is-invalid.is-open .m-select__trigger {
  box-shadow: var(--kit-ring-danger);
}

.m-select__trigger:disabled {
  background: var(--kit-surface-sunken);
  color: var(--kit-text-3);
  cursor: not-allowed;
  opacity: 0.7;
}

.m-select--sm {
  --_h: var(--kit-control-sm);
  --_fs: var(--kit-text-sm);
  --_radius: var(--kit-radius-sm);
}

.m-select--sm .m-select__trigger {
  padding: 0 9px;
}

.m-select--lg {
  --_h: var(--kit-control-lg);
  --_fs: var(--kit-text-lg);
  --_radius: var(--kit-radius-lg);
}

.m-select--lg .m-select__trigger {
  padding: 0 13px;
}

.m-select__value {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m-select__value.is-placeholder {
  color: var(--kit-text-3);
}

.m-select__chevron {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--kit-text-3);
  transition: transform var(--kit-dur) var(--kit-ease);
}

.m-select.is-open .m-select__chevron {
  transform: rotate(180deg);
}
</style>

<style>
/* Teleport 到 body，不能用 scoped。 */
.m-select__panel {
  position: fixed;
  z-index: 1000;
  max-height: 264px;
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--kit-line);
  border-radius: var(--kit-radius-lg);
  background: var(--kit-overlay);
  box-shadow: var(--kit-shadow-3), var(--kit-inset-highlight);
  color: var(--kit-text);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-md);
  outline: none;
}

.m-select__panel:focus-visible {
  box-shadow: var(--kit-shadow-3), var(--kit-ring);
}

.m-select__option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 30px;
  padding: 7px 9px;
  border-radius: var(--kit-radius-sm);
  cursor: pointer;
  transition: background-color var(--kit-dur-fast) var(--kit-ease);
}

.m-select__option.is-active {
  background: var(--kit-surface-hover);
}

.m-select__option.is-selected {
  color: var(--kit-accent);
}

.m-select__option.is-disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.m-select__option-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.m-select__option-label {
  overflow: hidden;
  font-size: var(--kit-text-md);
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m-select__option-desc {
  color: var(--kit-text-3);
  font-size: var(--kit-text-xs);
  line-height: 1.35;
}

.m-select__check {
  flex: none;
  width: 14px;
  height: 14px;
}

.m-select-pop-enter-active,
.m-select-pop-leave-active {
  transition:
    opacity var(--kit-dur-fast) var(--kit-ease),
    transform var(--kit-dur-fast) var(--kit-ease);
}

.m-select-pop-enter-from,
.m-select-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.985);
}
</style>

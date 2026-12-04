<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from "vue";

type MenuPlacement = "bottom-start" | "bottom-end" | "top-start" | "top-end";
type MenuValue = string | number;

interface MenuItem {
  type?: "item" | "separator" | "label";
  label?: string;
  value?: MenuValue;
  shortcut?: string;
  description?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
}

const props = withDefaults(
  defineProps<{
    items: MenuItem[];
    placement?: MenuPlacement;
    width?: number;
    disabled?: boolean;
    iconOnly?: boolean;
    ariaLabel?: string;
  }>(),
  {
    placement: "bottom-start",
    width: 224,
    disabled: false,
    iconOnly: false,
    ariaLabel: "菜单"
  }
);

const emit = defineEmits<{ select: [value: MenuValue, item: MenuItem] }>();

const triggerRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLDivElement | null>(null);
const open = ref(false);
const panelStyle = ref<Record<string, string>>({});

function measure() {
  const trigger = triggerRef.value;
  const panel = panelRef.value;
  if (!trigger || !panel) return;

  const rect = trigger.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const gap = 6;
  const isBottom = props.placement.startsWith("bottom");
  const isStart = props.placement.endsWith("start");

  let left = isStart ? rect.left : rect.right - panelRect.width;
  let top = isBottom ? rect.bottom + gap : rect.top - panelRect.height - gap;

  const spaceBelow = window.innerHeight - rect.bottom;
  if (isBottom && spaceBelow < panelRect.height + gap && rect.top > panelRect.height + gap) {
    top = rect.top - panelRect.height - gap;
  } else if (!isBottom && rect.top < panelRect.height + gap) {
    top = rect.bottom + gap;
  }

  left = Math.min(Math.max(left, 8), window.innerWidth - panelRect.width - 8);
  top = Math.min(Math.max(top, 8), window.innerHeight - panelRect.height - 8);

  panelStyle.value = { left: `${left}px`, top: `${top}px`, width: `${props.width}px` };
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

function menuButtons() {
  return Array.from(
    panelRef.value?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not([aria-disabled="true"])'
    ) ?? []
  );
}

async function openMenu(focus: "first" | "last" | null = "first") {
  if (props.disabled || open.value) return;
  open.value = true;
  await nextTick();
  measure();
  attachListeners();
  if (focus) {
    const buttons = menuButtons();
    const target = focus === "first" ? buttons[0] : buttons[buttons.length - 1];
    target?.focus({ preventScroll: true });
  }
}

function close(restoreFocus = true) {
  if (!open.value) return;
  open.value = false;
  detachListeners();
  if (restoreFocus) triggerRef.value?.focus({ preventScroll: true });
}

function toggle() {
  if (open.value) close();
  else openMenu(null);
}

function choose(item: MenuItem) {
  if (item.disabled) return;
  emit("select", item.value as MenuValue, item);
  close(true);
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (props.disabled) return;
  if (!open.value) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter") {
      event.preventDefault();
      openMenu(event.key === "ArrowUp" ? "last" : "first");
    }
  }
}

function onPanelKeydown(event: KeyboardEvent) {
  const buttons = menuButtons();
  if (!buttons.length) return;
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);

  if (event.key === "ArrowDown") {
    event.preventDefault();
    buttons[(current + 1 + buttons.length) % buttons.length]?.focus();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    buttons[(current - 1 + buttons.length) % buttons.length]?.focus();
  } else if (event.key === "Home") {
    event.preventDefault();
    buttons[0]?.focus();
  } else if (event.key === "End") {
    event.preventDefault();
    buttons[buttons.length - 1]?.focus();
  } else if (event.key === "Escape") {
    event.preventDefault();
    close(true);
  } else if (event.key === "Tab") {
    close(true);
  }
}

onBeforeUnmount(detachListeners);
</script>

<template>
  <div class="m-menu">
    <button
      ref="triggerRef"
      type="button"
      :class="['m-menu__trigger', { 'is-open': open, 'is-icon': iconOnly }]"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="ariaLabel"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <slot name="trigger" :open="open" />
    </button>

    <Teleport to="body">
      <Transition name="m-menu-pop">
        <div
          v-if="open"
          ref="panelRef"
          class="m-menu__panel"
          role="menu"
          tabindex="-1"
          :style="panelStyle"
          @keydown="onPanelKeydown"
        >
          <template v-for="(item, index) in items" :key="`${item.type ?? 'item'}-${index}`">
            <div v-if="item.type === 'separator'" class="m-menu__separator" role="separator" />
            <div v-else-if="item.type === 'label'" class="m-menu__group-label">
              {{ item.label }}
            </div>
            <button
              v-else
              type="button"
              role="menuitem"
              :class="[
                'm-menu__item',
                {
                  'is-danger': item.danger,
                  'is-disabled': item.disabled,
                  'is-checked': item.checked
                }
              ]"
              :aria-disabled="item.disabled || undefined"
              @click="choose(item)"
            >
              <span v-if="$slots.leading" class="m-menu__leading" aria-hidden="true">
                <slot name="leading" :item="item" />
              </span>
              <span class="m-menu__text">
                <span class="m-menu__label">{{ item.label }}</span>
                <span v-if="item.description" class="m-menu__desc">{{ item.description }}</span>
              </span>
              <span v-if="item.shortcut" class="m-menu__shortcut">{{ item.shortcut }}</span>
              <svg
                v-if="item.checked"
                class="m-menu__check"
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
            </button>
          </template>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.m-menu {
  display: inline-flex;
}

.m-menu__trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--kit-radius-sm);
  background: transparent;
  color: var(--kit-text-2);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-md);
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color var(--kit-dur) var(--kit-ease),
    color var(--kit-dur) var(--kit-ease);
}

.m-menu__trigger:hover:not(:disabled),
.m-menu__trigger.is-open {
  background: var(--kit-surface-hover);
  color: var(--kit-text);
}

.m-menu__trigger:focus-visible {
  outline: none;
  box-shadow: var(--kit-ring);
}

.m-menu__trigger.is-icon {
  width: 30px;
  padding: 0;
  justify-content: center;
}

.m-menu__trigger:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
</style>

<style>
.m-menu__panel {
  position: fixed;
  z-index: 1000;
  padding: 5px;
  border: 1px solid var(--kit-line);
  border-radius: var(--kit-radius-lg);
  background: var(--kit-overlay);
  box-shadow: var(--kit-shadow-3), var(--kit-inset-highlight);
  color: var(--kit-text);
  font-family: var(--kit-font-ui);
  outline: none;
}

.m-menu__item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 30px;
  padding: 5px 9px;
  border: 0;
  border-radius: var(--kit-radius-sm);
  background: transparent;
  color: var(--kit-text);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-md);
  text-align: left;
  cursor: pointer;
}

.m-menu__item:hover:not(.is-disabled),
.m-menu__item:focus-visible {
  background: var(--kit-surface-hover);
  outline: none;
}

.m-menu__item.is-danger {
  color: var(--kit-danger);
}

.m-menu__item.is-danger:hover:not(.is-disabled),
.m-menu__item.is-danger:focus-visible {
  background: var(--kit-danger-soft);
}

.m-menu__item.is-checked {
  color: var(--kit-accent);
}

.m-menu__item.is-disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.m-menu__leading {
  display: inline-flex;
  flex: none;
  color: currentcolor;
  opacity: 0.75;
}

.m-menu__leading :deep(svg) {
  width: 15px;
  height: 15px;
}

.m-menu__text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.m-menu__label {
  font-size: var(--kit-text-md);
  line-height: 1.4;
}

.m-menu__desc {
  color: var(--kit-text-3);
  font-size: var(--kit-text-xs);
}

.m-menu__shortcut {
  flex: none;
  color: var(--kit-text-3);
  font-family: var(--kit-font-mono);
  font-size: var(--kit-text-2xs);
  letter-spacing: 0.02em;
}

.m-menu__check {
  flex: none;
  width: 14px;
  height: 14px;
}

.m-menu__separator {
  height: 1px;
  margin: 5px 4px;
  background: var(--kit-line-soft);
}

.m-menu__group-label {
  padding: 7px 9px 4px;
  color: var(--kit-text-3);
  font-family: var(--kit-font-mono);
  font-size: var(--kit-text-2xs);
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.m-menu-pop-enter-active,
.m-menu-pop-leave-active {
  transition:
    opacity var(--kit-dur-fast) var(--kit-ease),
    transform var(--kit-dur-fast) var(--kit-ease);
}

.m-menu-pop-enter-from,
.m-menu-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.985);
}
</style>

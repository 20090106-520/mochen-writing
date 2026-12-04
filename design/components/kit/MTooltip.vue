<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from "vue";

type TooltipPlacement = "top" | "bottom" | "left" | "right";

const props = withDefaults(
  defineProps<{
    content: string;
    placement?: TooltipPlacement;
    delay?: number;
    disabled?: boolean;
    maxWidth?: number;
  }>(),
  {
    placement: "top",
    delay: 160,
    disabled: false,
    maxWidth: 240
  }
);

const uid = `m-tooltip-${Math.random().toString(36).slice(2, 8)}`;
const triggerRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const visible = ref(false);
const panelStyle = ref<Record<string, string>>({});

let timer: ReturnType<typeof setTimeout> | undefined;

function updatePosition() {
  const trigger = triggerRef.value;
  const panel = panelRef.value;
  if (!trigger || !panel) return;

  const rect = trigger.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const gap = 8;
  let left = 0;
  let top = 0;
  let arrow = 0;

  if (props.placement === "top" || props.placement === "bottom") {
    left = rect.left + rect.width / 2 - panelRect.width / 2;
    top = props.placement === "top" ? rect.top - panelRect.height - gap : rect.bottom + gap;
    arrow = rect.left + rect.width / 2 - left;
  } else {
    top = rect.top + rect.height / 2 - panelRect.height / 2;
    left = props.placement === "left" ? rect.left - panelRect.width - gap : rect.right + gap;
    arrow = rect.top + rect.height / 2 - top;
  }

  const pad = 8;
  left = Math.min(Math.max(left, pad), window.innerWidth - panelRect.width - pad);
  top = Math.min(Math.max(top, pad), window.innerHeight - panelRect.height - pad);

  if (props.placement === "top" || props.placement === "bottom") {
    arrow = rect.left + rect.width / 2 - left;
    arrow = Math.min(Math.max(arrow, 12), panelRect.width - 12);
    panelStyle.value = { left: `${left}px`, top: `${top}px`, "--arrow-offset": `${arrow}px` };
  } else {
    arrow = rect.top + rect.height / 2 - top;
    arrow = Math.min(Math.max(arrow, 12), panelRect.height - 12);
    panelStyle.value = { left: `${left}px`, top: `${top}px`, "--arrow-offset": `${arrow}px` };
  }
}

async function show(withDelay = true) {
  if (props.disabled || !props.content) return;
  window.clearTimeout(timer);
  timer = setTimeout(
    async () => {
      visible.value = true;
      await nextTick();
      updatePosition();
      window.addEventListener("scroll", updatePosition, true);
      window.addEventListener("resize", updatePosition);
    },
    withDelay ? props.delay : 0
  );
}

function hide() {
  window.clearTimeout(timer);
  visible.value = false;
  window.removeEventListener("scroll", updatePosition, true);
  window.removeEventListener("resize", updatePosition);
}

onBeforeUnmount(hide);
</script>

<template>
  <span
    ref="triggerRef"
    class="m-tooltip__trigger"
    @mouseenter="show()"
    @mouseleave="hide()"
    @focusin="show(false)"
    @focusout="hide()"
    @keydown.esc="hide()"
  >
    <slot />
  </span>

  <Teleport to="body">
    <Transition name="m-tooltip-fade">
      <span
        v-if="visible"
        :id="uid"
        ref="panelRef"
        :class="['m-tooltip', `m-tooltip--${placement}`]"
        role="tooltip"
        :style="[panelStyle, { maxWidth: `${maxWidth}px` }]"
      >
        {{ content }}
      </span>
    </Transition>
  </Teleport>
</template>

<style scoped>
.m-tooltip__trigger {
  display: inline-flex;
}
</style>

<style>
.m-tooltip {
  position: fixed;
  z-index: 1200;
  padding: 6px 9px;
  border: 1px solid color-mix(in srgb, var(--kit-solid-contrast) 12%, transparent);
  border-radius: var(--kit-radius-sm);
  background: var(--kit-solid);
  box-shadow: var(--kit-shadow-2);
  color: var(--kit-solid-contrast);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-xs);
  font-weight: 450;
  line-height: 1.5;
  letter-spacing: 0.01em;
  pointer-events: none;
}

.m-tooltip::after {
  position: absolute;
  width: 7px;
  height: 7px;
  background: inherit;
  content: "";
  transform: rotate(45deg);
}

.m-tooltip--top::after,
.m-tooltip--bottom::after {
  left: calc(var(--arrow-offset, 50%) - 4px);
}

.m-tooltip--top::after {
  top: calc(100% - 3px);
}

.m-tooltip--bottom::after {
  bottom: calc(100% - 3px);
}

.m-tooltip--left::after,
.m-tooltip--right::after {
  top: calc(var(--arrow-offset, 50%) - 4px);
}

.m-tooltip--left::after {
  left: calc(100% - 3px);
}

.m-tooltip--right::after {
  right: calc(100% - 3px);
}

.m-tooltip-fade-enter-active,
.m-tooltip-fade-leave-active {
  transition:
    opacity var(--kit-dur-fast) var(--kit-ease),
    transform var(--kit-dur-fast) var(--kit-ease);
}

.m-tooltip-fade-enter-from,
.m-tooltip-fade-leave-to {
  opacity: 0;
  transform: scale(0.96);
}
</style>

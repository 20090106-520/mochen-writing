<script setup lang="ts">
import { computed, ref } from "vue";

type TabValue = string | number;
type TabsVariant = "line" | "pill";
type TabsSize = "sm" | "md";

interface TabItem {
  label: string;
  value: TabValue;
  count?: number;
  disabled?: boolean;
}

const props = withDefaults(
  defineProps<{
    items: TabItem[];
    variant?: TabsVariant;
    size?: TabsSize;
    ariaLabel?: string;
  }>(),
  {
    variant: "line",
    size: "md"
  }
);

const model = defineModel<TabValue>();
const emit = defineEmits<{ change: [value: TabValue] }>();

const uid = `m-tabs-${Math.random().toString(36).slice(2, 8)}`;
const buttons = ref<HTMLButtonElement[]>([]);

const activeIndex = computed(() =>
  Math.max(
    0,
    props.items.findIndex((item) => item.value === model.value)
  )
);

const tabId = (index: number) => `${uid}-tab-${index}`;
const panelId = `${uid}-panel`;

function select(item: TabItem, index: number) {
  if (item.disabled) return;
  model.value = item.value;
  emit("change", item.value);
  buttons.value[index]?.focus({ preventScroll: true });
}

function onKeydown(event: KeyboardEvent, index: number) {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
  event.preventDefault();

  const total = props.items.length;
  let next = index;

  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = total - 1;
  else {
    const step = event.key === "ArrowRight" ? 1 : -1;
    for (let offset = 1; offset <= total; offset += 1) {
      const candidate = (index + step * offset + total) % total;
      if (!props.items[candidate]?.disabled) {
        next = candidate;
        break;
      }
    }
  }

  const item = props.items[next];
  if (item && !item.disabled) select(item, next);
}
</script>

<template>
  <div :class="['m-tabs', `m-tabs--${variant}`, `m-tabs--${size}`]">
    <div class="m-tabs__list" role="tablist" :aria-label="ariaLabel">
      <button
        v-for="(item, index) in items"
        :id="tabId(index)"
        :key="String(item.value)"
        ref="buttons"
        type="button"
        role="tab"
        :aria-selected="model === item.value"
        :aria-controls="$slots.default ? panelId : undefined"
        :tabindex="model === item.value ? 0 : -1"
        :disabled="item.disabled"
        :class="['m-tabs__tab', { 'is-active': model === item.value }]"
        @click="select(item, index)"
        @keydown="onKeydown($event, index)"
      >
        <span class="m-tabs__label">{{ item.label }}</span>
        <span v-if="item.count !== undefined" class="m-tabs__count">{{ item.count }}</span>
      </button>
    </div>

    <div
      v-if="$slots.default"
      :id="panelId"
      class="m-tabs__panel"
      role="tabpanel"
      :aria-labelledby="tabId(activeIndex)"
      tabindex="0"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.m-tabs {
  width: 100%;
}

.m-tabs__list {
  display: flex;
  align-items: center;
  gap: 18px;
}

.m-tabs__tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--kit-text-2);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-md);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: color var(--kit-dur) var(--kit-ease);
}

.m-tabs__tab:hover:not(:disabled) {
  color: var(--kit-text);
}

.m-tabs__tab:focus-visible {
  outline: none;
  border-radius: var(--kit-radius-xs);
  box-shadow: var(--kit-ring);
}

.m-tabs__tab.is-active {
  color: var(--kit-text);
}

.m-tabs__tab:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.m-tabs__count {
  min-width: 17px;
  padding: 1px 5px;
  border-radius: var(--kit-radius-full);
  background: var(--kit-surface-hover);
  color: var(--kit-text-3);
  font-family: var(--kit-font-mono);
  font-size: var(--kit-text-2xs);
  line-height: 1.5;
  text-align: center;
}

.m-tabs__tab.is-active .m-tabs__count {
  background: var(--kit-accent-soft);
  color: var(--kit-accent);
}

.m-tabs__panel {
  padding-top: 14px;
  color: var(--kit-text-2);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-md);
  line-height: 1.65;
}

.m-tabs__panel:focus-visible {
  outline: none;
  box-shadow: var(--kit-ring);
  border-radius: var(--kit-radius-sm);
}

/* ---------- line ---------- */
.m-tabs--line .m-tabs__list {
  border-bottom: 1px solid var(--kit-line);
}

.m-tabs--line .m-tabs__tab {
  margin-bottom: -1px;
}

.m-tabs--line .m-tabs__tab::after {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 1.5px;
  border-radius: 2px;
  background: transparent;
  content: "";
  transition: background-color var(--kit-dur) var(--kit-ease);
}

.m-tabs--line .m-tabs__tab.is-active::after {
  background: var(--kit-accent);
}

/* ---------- pill ---------- */
.m-tabs--pill .m-tabs__list {
  display: inline-flex;
  gap: 2px;
  height: 34px;
  padding: 3px;
  border: 1px solid var(--kit-line);
  border-radius: 9px;
  background: var(--kit-surface-sunken);
}

.m-tabs--pill .m-tabs__tab {
  height: 26px;
  padding: 0 11px;
  border-radius: var(--kit-radius-sm);
}

.m-tabs--pill .m-tabs__tab.is-active {
  background: var(--kit-surface);
  box-shadow:
    0 1px 2px color-mix(in srgb, var(--kit-text) 10%, transparent),
    inset 0 0 0 1px var(--kit-line-soft);
}

.m-tabs--pill .m-tabs__panel {
  padding-top: 12px;
}

/* ---------- size ---------- */
.m-tabs--sm .m-tabs__tab {
  height: 28px;
  gap: 5px;
  font-size: var(--kit-text-sm);
}

.m-tabs--sm .m-tabs__count {
  font-size: 9px;
}

.m-tabs--sm.m-tabs--pill .m-tabs__list {
  height: 30px;
}

.m-tabs--sm.m-tabs--pill .m-tabs__tab {
  height: 22px;
  padding: 0 9px;
}
</style>

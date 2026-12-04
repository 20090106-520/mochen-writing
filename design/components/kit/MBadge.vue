<script setup lang="ts">
type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";
type BadgeVariant = "soft" | "solid" | "outline";
type BadgeSize = "sm" | "md";

withDefaults(
  defineProps<{
    tone?: BadgeTone;
    variant?: BadgeVariant;
    size?: BadgeSize;
    dot?: boolean;
  }>(),
  {
    tone: "neutral",
    variant: "soft",
    size: "md",
    dot: false
  }
);
</script>

<template>
  <span :class="['m-badge', `m-badge--${tone}`, `m-badge--${variant}`, `m-badge--${size}`]">
    <span v-if="dot" class="m-badge__dot" aria-hidden="true" />
    <slot />
  </span>
</template>

<style scoped>
.m-badge {
  --_tone: var(--kit-text-2);
  --_soft: var(--kit-surface-hover);
  --_line: var(--kit-line);
  --_on: var(--kit-solid-contrast);

  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: var(--kit-radius-full);
  font-family: var(--kit-font-ui);
  font-size: var(--kit-text-2xs);
  font-weight: 550;
  line-height: 1;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.m-badge--sm {
  height: 17px;
  padding: 0 6px;
  font-size: 9px;
}

.m-badge--neutral {
  --_tone: var(--kit-text-2);
  --_soft: var(--kit-surface-hover);
  --_line: var(--kit-line);
  --_on: var(--kit-solid-contrast);
}

.m-badge--accent {
  --_tone: var(--kit-accent);
  --_soft: var(--kit-accent-soft);
  --_line: var(--kit-accent-line);
  --_on: var(--kit-on-accent);
}

.m-badge--success {
  --_tone: var(--kit-success);
  --_soft: var(--kit-success-soft);
  --_line: var(--kit-success-line);
  --_on: var(--kit-on-accent);
}

.m-badge--warning {
  --_tone: var(--kit-warning);
  --_soft: var(--kit-warning-soft);
  --_line: var(--kit-warning-line);
  --_on: #241b09;
}

.m-badge--danger {
  --_tone: var(--kit-danger);
  --_soft: var(--kit-danger-soft);
  --_line: var(--kit-danger-line);
  --_on: var(--kit-on-danger);
}

.m-badge--soft {
  border-color: transparent;
  background: var(--_soft);
  color: color-mix(in srgb, var(--_tone) 82%, var(--kit-text));
}

.m-badge--solid {
  background: var(--_tone);
  color: var(--_on);
}

.m-badge--outline {
  border-color: var(--_line);
  background: transparent;
  color: color-mix(in srgb, var(--_tone) 86%, var(--kit-text));
}

.m-badge__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentcolor;
}

.m-badge--sm .m-badge__dot {
  width: 4px;
  height: 4px;
}
</style>

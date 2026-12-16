<script setup lang="ts">
/** 免费模型页里的一枚拨动开关：受控组件，只报「拨了」，值由父级写回后端再读回来。 */
defineProps<{ checked: boolean; disabled?: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <button
    class="ofm-switch"
    :class="{ 'is-on': checked }"
    type="button"
    role="switch"
    :aria-checked="checked"
    :disabled="disabled"
    @click="emit('toggle')"
  >
    <span class="ofm-switch-track" aria-hidden="true"><span class="ofm-switch-knob"></span></span>
    <span class="ofm-switch-label"><slot /></span>
  </button>
</template>

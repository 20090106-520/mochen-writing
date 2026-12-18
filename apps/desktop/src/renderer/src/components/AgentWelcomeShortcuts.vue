<!-- 空对话欢迎区的「欢迎快捷按钮」（2026-12-17）：内容来自 设置 → 创作空间 → 当前类型档案
     的三条快捷提问。空对话（没消息）时才出现；点一下把这句话填进输入框（还可修改再发），
     与工作台建议走同一条 prefillComposer 通路，不绕过用户的发送权。 -->
<script setup lang="ts">
defineProps<{ shortcuts: string[] }>();
const emit = defineEmits<{ pick: [text: string] }>();
</script>

<template>
  <div
    v-if="shortcuts.length > 0"
    class="agent-welcome-shortcuts"
    role="group"
    aria-label="欢迎快捷提问"
  >
    <span class="agent-welcome-label">快捷提问</span>
    <button
      v-for="(text, index) in shortcuts"
      :key="index"
      class="agent-welcome-shortcut"
      type="button"
      :title="text"
      @click="emit('pick', text)"
    >
      {{ text }}
    </button>
  </div>
</template>

<!-- 有文稿时的对话空态（2026-11-27）：稿子开着，中栏先给一个能说话的地方。
     工作台仍然保留给「没开稿」的首页；这里的建议仍由 CenterColumn 的同一份
     workbenchSuggestions 喂进来，点击也回同一条 onWorkbenchSuggestion 通路。 -->
<script setup lang="ts">
import { WORKBENCH_SUGGESTION_TITLES, type WorkbenchSuggestion } from "../utils/workbench-state";

defineProps<{ agentLabel: string; suggestions: WorkbenchSuggestion[] }>();
const emit = defineEmits<{ suggestion: [suggestion: WorkbenchSuggestion] }>();
</script>

<template>
  <div class="chapter-chat-empty">
    <span class="chapter-chat-eyebrow">{{ agentLabel }}</span>
    <h1>这一章开着。</h1>
    <p>跟墨宸说一句，改稿或提问都行；提案会落到当前正文上，你不批准，一个字也不会动。</p>
    <div
      v-if="suggestions.length"
      class="workbench-suggestions chapter-chat-suggestions"
      role="group"
      aria-label="建议指令"
    >
      <button
        v-for="item in suggestions"
        :key="item.id"
        class="workbench-suggestion"
        type="button"
        :title="WORKBENCH_SUGGESTION_TITLES[item.kind]"
        @click="emit('suggestion', item)"
      >
        {{ item.text }}
      </button>
    </div>
  </div>
</template>

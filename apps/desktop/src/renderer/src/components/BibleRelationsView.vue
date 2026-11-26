<!-- 人物关系详情（2026-11-26）：图 + 可点的关系清单 + 这张卡自己的矛盾提示。

     图给全局形状，清单给可读的名字与「变化」；两者读同一份 relationRowsOf。
     提示只报这张卡上真会打架的地方（指向自己、对象被删/归档、同一目标两种关系、
     两边写法不一致、称呼撞车），不把「对方没写回」当错——同一段关系只写一次是本仓约定。 -->
<script setup lang="ts">
import { computed } from "vue";
import type { BibleEntry } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import BibleRelationsGraph from "./BibleRelationsGraph.vue";
import { relationIssuesOf, relationRowsOf } from "../utils/relations";

const props = defineProps<{
  entry: BibleEntry;
  entries: readonly BibleEntry[];
}>();

const emit = defineEmits<{ select: [string]; edit: [] }>();

const rows = computed(() => relationRowsOf(props.entry, props.entries));
const issues = computed(() => relationIssuesOf(props.entry, props.entries));

function jump(target: BibleEntry | null): void {
  if (target !== null) emit("select", target.id);
}
</script>

<template>
  <section v-if="entry.type === 'character'" class="bible-relations" aria-label="人物关系">
    <div class="bible-relations-head">
      <span class="bible-relations-title">人物关系</span>
      <span class="bible-relations-count">{{ rows.length }} 条</span>
      <button class="bible-relations-edit" type="button" @click="emit('edit')">编辑关系</button>
    </div>

    <BibleRelationsGraph :entries="entries" :focus-id="entry.id" @select="emit('select', $event)" />

    <ul v-if="rows.length > 0" class="bible-relations-list">
      <li v-for="row in rows" :key="`${row.relation.targetId}-${row.relation.kind}`">
        <button
          class="bible-relation-row"
          type="button"
          :disabled="row.target === null"
          @click="jump(row.target)"
        >
          <span class="bible-relation-name">{{ row.target?.title ?? "未登记人物" }}</span>
          <span class="bible-relation-kind-badge">{{ row.label }}</span>
          <span class="bible-relation-known-badge" :class="{ 'is-secret': !row.relation.known }">
            {{ row.relation.known ? "对方知情" : "对方不知情" }}
          </span>
          <span v-if="row.relation.change" class="bible-relation-change-text">
            {{ row.relation.change }}
          </span>
          <AppIcon v-if="row.target !== null" name="chevron" :size="12" />
        </button>
      </li>
    </ul>

    <ul v-if="issues.length > 0" class="bible-relations-issues" aria-label="关系提示">
      <li v-for="issue in issues" :key="issue.key">
        <AppIcon name="info" :size="12" />
        {{ issue.text }}
      </li>
    </ul>
  </section>
</template>

<style scoped src="./bible-relations.css"></style>

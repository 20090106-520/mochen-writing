<!-- 人物关系详情（2026-11-26）：图 + 可点的关系清单 + 这张卡自己的矛盾提示。

     图给全局形状，清单给可读的名字与「变化」；两者读同一份 relationRowsOf。
     提示只报这张卡上真会打架的地方（指向自己、对象被删/归档、同一目标两种关系、
     两边写法不一致、称呼撞车），不把「对方没写回」当错——同一段关系只写一次是本仓约定。 -->
<script setup lang="ts">
import { computed } from "vue";
import type { BibleEntry, BibleRelation } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import BibleRelationsGraph from "./BibleRelationsGraph.vue";
import { activeRelationChapter } from "../utils/relation-chapter";
import { relationIssuesOf, relationLabelOf, relationRowsOf } from "../utils/relations";
import { useBookStore } from "../stores/useBookStore";

const props = defineProps<{
  entry: BibleEntry;
  entries: readonly BibleEntry[];
}>();

const emit = defineEmits<{ select: [string]; edit: [] }>();

const book = useBookStore();
const chapters = computed(() =>
  book.docs
    .filter((doc) => doc.kind === "chapter")
    .map((doc) => ({
      relPath: doc.relPath,
      title: doc.title
    }))
);

const chapter = computed(() =>
  activeRelationChapter(book.activeDocTab, book.docs, book.meta?.chapterOrder ?? [])
);
const rows = computed(() => relationRowsOf(props.entry, props.entries, chapter.value?.at));
const issues = computed(() => relationIssuesOf(props.entry, props.entries));

/** 按章变化按书里的章节顺序排，不按当初录入的顺序——不然时间线会看着倒着走。 */
function stageRowsOf(relation: BibleRelation) {
  return (relation.stages ?? [])
    .map((stage) => {
      const at = chapters.value.findIndex((chapter) => chapter.relPath === stage.chapter);
      return {
        ...stage,
        at,
        chapterLabel: at >= 0 ? chapters.value[at]!.title : "章节已删",
        kindLabel: relationLabelOf(stage.kind)
      };
    })
    .sort(
      (a, b) =>
        (a.at < 0 ? Number.MAX_SAFE_INTEGER : a.at) - (b.at < 0 ? Number.MAX_SAFE_INTEGER : b.at)
    );
}

function jump(target: BibleEntry | null): void {
  if (target !== null) emit("select", target.id);
}
</script>

<template>
  <section v-if="entry.type === 'character'" class="bible-relations" aria-label="人物关系">
    <div class="bible-relations-head">
      <span class="bible-relations-title">人物关系</span>
      <span class="bible-relations-count">
        {{ rows.length }} 条<template v-if="chapter"> · 按「{{ chapter.title }}」</template>
      </span>
      <button class="bible-relations-edit" type="button" @click="emit('edit')">编辑关系</button>
    </div>

    <BibleRelationsGraph :entries="entries" :focus-id="entry.id" @select="emit('select', $event)" />

    <ul v-if="rows.length > 0" class="bible-relations-list">
      <li
        v-for="(row, rowIndex) in rows"
        :key="`${row.relation.targetId}-${row.relation.kind}-${rowIndex}`"
      >
        <button
          class="bible-relation-row"
          type="button"
          :disabled="row.target === null"
          @click="jump(row.target)"
        >
          <span class="bible-relation-name">{{ row.target?.title ?? "未登记人物" }}</span>
          <span class="bible-relation-kind-badge">{{ relationLabelOf(row.state.kind) }}</span>
          <span class="bible-relation-known-badge" :class="{ 'is-secret': !row.state.known }">
            {{ row.state.known ? "对方知情" : "对方不知情" }}
          </span>
          <span v-if="row.state.fromLabel" class="bible-relation-from-badge">
            {{ row.state.fromLabel }}
          </span>
          <span v-if="row.state.note" class="bible-relation-change-text">
            {{ row.state.note }}
          </span>
          <AppIcon v-if="row.target !== null" name="chevron" :size="12" />
        </button>
        <ul
          v-if="row.relation.stages !== undefined && row.relation.stages.length > 0"
          class="bible-relation-stages"
        >
          <li
            v-for="(stage, stageIndex) in stageRowsOf(row.relation)"
            :key="`${stage.chapter}-${stageIndex}`"
          >
            <span class="bible-relation-stage-when">从「{{ stage.chapterLabel }}」起</span>
            <span class="bible-relation-kind-badge">{{ stage.kindLabel }}</span>
            <span class="bible-relation-known-badge" :class="{ 'is-secret': !stage.known }">
              {{ stage.known ? "对方知情" : "对方不知情" }}
            </span>
            <span v-if="stage.note" class="bible-relation-stage-note-text">{{ stage.note }}</span>
          </li>
        </ul>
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

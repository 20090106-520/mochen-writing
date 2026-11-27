<!-- 人物关系图（2026-11-26）：手摆的一张 SVG，不引图形库。

     给了 focusId ⇒ 以这个人为中心的关系网；没给 ⇒ 全 Cast 按关系条数取前八个围一圈。
     边是弯的（二次贝塞尔），不是直线：两段关系交叉时直线会叠成一条，弯线才看得出是两条。
     「对方不知情」画虚线——暗恋、卧底、没揭穿的仇，在图上就该看得见。 -->
<script setup lang="ts">
import { computed } from "vue";
import type { BibleEntry } from "@mochen/contracts";
import { imeOwnsKey } from "../utils/slash-commands";
import { activeRelationChapter } from "../utils/relation-chapter";
import { relationGraphOf, RELATION_VIEW_H, RELATION_VIEW_W } from "../utils/relation-graph";
import { useBookStore } from "../stores/useBookStore";

const props = defineProps<{
  entries: readonly BibleEntry[];
  focusId?: string | null;
}>();

const emit = defineEmits<{ select: [string] }>();

const book = useBookStore();
// 图跟当前打开的章节走；书架/大纲上打开时没有「第几章」，回基础关系。
const chapter = computed(() =>
  activeRelationChapter(book.activeDocTab, book.docs, book.meta?.chapterOrder ?? [])
);
const graph = computed(() => relationGraphOf(props.entries, props.focusId, chapter.value?.at));

function nodeOf(key: string) {
  return graph.value.nodes.find((node) => node.key === key);
}

function edgePath(from: string, to: string): string {
  const a = nodeOf(from);
  const b = nodeOf(to);
  if (a === undefined || b === undefined) return "";
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2 - 12;
  return `M ${a.x} ${a.y} Q ${midX} ${midY} ${b.x} ${b.y}`;
}

function shortTitle(title: string): string {
  const chars = [...title.trim()];
  return chars.length <= 5 ? title.trim() : `${chars.slice(0, 4).join("")}…`;
}

function choose(entryId: string | null): void {
  if (entryId !== null) emit("select", entryId);
}

/** 键盘进入：问过组合态再吞键，情有可原的输入法候选不会把人跳走。 */
function keydown(entryId: string | null, event: KeyboardEvent): void {
  if (imeOwnsKey(event)) return;
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  choose(entryId);
}
</script>

<template>
  <figure class="bible-relations-figure">
    <figcaption class="bible-relations-caption">
      {{ focusId ? "这张卡的关系网" : "人物关系图" }}
      <span v-if="chapter" class="bible-relations-caption-note">当前章「{{ chapter.title }}」</span>
      <span class="bible-relations-caption-note">点一个人物跳过去</span>
    </figcaption>

    <svg
      v-if="graph.edges.length > 0"
      class="bible-relations-svg"
      :viewBox="`0 0 ${RELATION_VIEW_W} ${RELATION_VIEW_H}`"
      role="img"
      aria-label="人物关系图"
    >
      <g v-for="(edge, index) in graph.edges" :key="`${edge.from}-${edge.to}-${index}`">
        <path
          class="bible-relations-edge"
          :class="{ 'is-secret': !edge.known }"
          :d="edgePath(edge.from, edge.to)"
        />
        <title>
          {{ edge.label }}{{ edge.known ? "" : "（对方不知情）"
          }}{{ edge.fromLabel ? `；${edge.fromLabel}` : ""
          }}{{ edge.change ? `；${edge.change}` : "" }}
        </title>
      </g>

      <g
        v-for="node in graph.nodes"
        :key="node.key"
        class="bible-relations-node"
        :class="{
          'is-center': node.center,
          'is-missing': node.missing,
          'is-archived': node.archived,
          'is-link': node.entryId !== null && !node.center
        }"
        :role="node.entryId !== null && !node.center ? 'button' : undefined"
        :tabindex="node.entryId !== null && !node.center ? 0 : undefined"
        @click="choose(node.entryId)"
        @keydown="keydown(node.entryId, $event)"
      >
        <circle :cx="node.x" :cy="node.y" :r="node.center ? 21 : 17" />
        <text :x="node.x" :y="node.y + 4" text-anchor="middle" class="bible-relations-initial">
          {{ shortTitle(node.title).slice(0, 1) }}
        </text>
        <text
          :x="node.x"
          :y="node.y + (node.center ? 35 : 31)"
          text-anchor="middle"
          class="bible-relations-label"
        >
          {{ shortTitle(node.title) }}
        </text>
      </g>
    </svg>

    <p v-else class="bible-relations-empty">
      {{
        focusId
          ? "这张人物卡还没有关系——编辑时加一条，图上就会长出来。"
          : "还没有两张人物卡之间的关系；在人物卡的编辑态里写第一条。"
      }}
    </p>

    <p v-if="graph.hidden > 0" class="bible-relations-more">
      另有 {{ graph.hidden }} 人没画进来（图只取关系最多的八个，免得挤成毛线团）。
    </p>
  </figure>
</template>

<style scoped src="./bible-relations.css"></style>

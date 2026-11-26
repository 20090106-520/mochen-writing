<!-- 人物关系编辑器（2026-11-26）：编辑态里的一张关系表。

     一行一条：对象（只列其他人物卡）、类型、对方是否知情、本卷变化、删除。
     同一段关系只在这张卡写一次——不去对方卡上逼你补一条，否则作者改一次名要改两个地方。 -->
<script setup lang="ts">
import { computed } from "vue";
import {
  BIBLE_RELATION_KINDS,
  type BibleEntry,
  type BibleRelation,
  type BibleRelationStage
} from "@mochen/contracts";
import { RELATION_KIND_OPTIONS } from "../utils/relations";
import { useBookStore } from "../stores/useBookStore";

const props = defineProps<{
  entries: readonly BibleEntry[];
  ownerId: string;
  modelValue: readonly BibleRelation[];
}>();

const emit = defineEmits<{ "update:modelValue": [BibleRelation[]] }>();

const book = useBookStore();
const chapters = computed(() =>
  book.docs
    .filter((doc) => doc.kind === "chapter")
    .map((doc) => ({ relPath: doc.relPath, title: doc.title }))
);

const targets = computed(() =>
  props.entries.filter((entry) => entry.type === "character" && entry.id !== props.ownerId)
);

function commit(next: readonly BibleRelation[]): void {
  emit("update:modelValue", [...next]);
}

function add(): void {
  const first = targets.value.find(
    (entry) => !props.modelValue.some((relation) => relation.targetId === entry.id)
  );
  if (first === undefined) return;
  commit([...props.modelValue, { targetId: first.id, kind: "ally", known: true }]);
}

function patch(index: number, partial: Partial<BibleRelation>): void {
  commit(
    props.modelValue.map((relation, at) => (at === index ? { ...relation, ...partial } : relation))
  );
}

function remove(index: number): void {
  commit(props.modelValue.filter((_, at) => at !== index));
}

function setTarget(index: number, event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (value !== "") patch(index, { targetId: value });
}

function setKind(index: number, event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if ((BIBLE_RELATION_KINDS as readonly string[]).includes(value)) {
    patch(index, { kind: value as BibleRelation["kind"] });
  }
}

function setKnown(index: number, event: Event): void {
  patch(index, { known: (event.target as HTMLInputElement).checked });
}

function setChange(index: number, event: Event): void {
  const value = (event.target as HTMLInputElement).value.trim();
  patch(index, { change: value === "" ? undefined : value });
}

function patchStage(index: number, at: number, partial: Partial<BibleRelationStage>): void {
  const relation = props.modelValue[index];
  if (relation === undefined) return;
  const stages = (relation.stages ?? []).map((stage, stageIndex) =>
    stageIndex === at ? { ...stage, ...partial } : stage
  );
  patch(index, { stages });
}

function addStage(index: number): void {
  const relation = props.modelValue[index];
  if (relation === undefined) return;
  const used = new Set((relation.stages ?? []).map((stage) => stage.chapter));
  const first = chapters.value.find((chapter) => !used.has(chapter.relPath));
  if (first === undefined) return;
  patch(index, {
    stages: [
      ...(relation.stages ?? []),
      { chapter: first.relPath, kind: relation.kind, known: relation.known }
    ]
  });
}

/**
 * 还能不能再加一段章变化：必须还有一章没被这段关系占用。
 * 不能按 stages.length 和 chapters.length 比大小——已删章节也占着数组长度，
 * 会把「第 1 章 + 已删章」误判成两章都占满，实际上第 2 章空着。
 */
function canAddStage(index: number): boolean {
  const relation = props.modelValue[index];
  if (relation === undefined) return false;
  const used = new Set((relation.stages ?? []).map((stage) => stage.chapter));
  return chapters.value.some((chapter) => !used.has(chapter.relPath));
}

/** 这一段变化指向的章还在不在书里；不在就给下拉留一个禁用项，别让它显示成空白。 */
function chapterExists(relPath: string): boolean {
  return chapters.value.some((chapter) => chapter.relPath === relPath);
}

/** 已删章节的短标签：下拉很窄，只留文件名；完整路径放 title 里，悬停能看全。 */
function deletedChapterLabel(relPath: string): string {
  const name = relPath.replace(/\\/g, "/").split("/").pop() ?? relPath;
  return `章节已删（${name.replace(/\.md$/i, "")}）`;
}

function removeStage(index: number, at: number): void {
  const relation = props.modelValue[index];
  if (relation === undefined) return;
  const stages = (relation.stages ?? []).filter((_, stageIndex) => stageIndex !== at);
  patch(index, { stages: stages.length === 0 ? undefined : stages });
}

function setStageChapter(index: number, at: number, event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (value !== "") patchStage(index, at, { chapter: value });
}

/**
 * 这一章是不是已经被同一段关系的另一条阶段占了。
 * 下拉里把已用章置灰，比保存后再由体检报「同章重复」更早拦住；当前这一行自己不算。
 */
function chapterTaken(index: number, at: number, relPath: string): boolean {
  // 自己这一行当前选中的章永远可选：已经重复的旧数据也要能原样保留，不能被灰掉。
  if ((props.modelValue[index]?.stages ?? [])[at]?.chapter === relPath) return false;
  return (props.modelValue[index]?.stages ?? []).some(
    (stage, stageIndex) => stageIndex !== at && stage.chapter === relPath
  );
}

function setStageKind(index: number, at: number, event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if ((BIBLE_RELATION_KINDS as readonly string[]).includes(value)) {
    patchStage(index, at, { kind: value as BibleRelation["kind"] });
  }
}

function setStageKnown(index: number, at: number, event: Event): void {
  patchStage(index, at, { known: (event.target as HTMLInputElement).checked });
}

function setStageNote(index: number, at: number, event: Event): void {
  const value = (event.target as HTMLInputElement).value.trim();
  patchStage(index, at, { note: value === "" ? undefined : value });
}
</script>

<template>
  <section class="bible-relations-editor" aria-label="人物关系">
    <div class="bible-relations-head">
      <span class="bible-relations-title">人物关系</span>
      <button
        class="bible-relations-add"
        type="button"
        :disabled="targets.length === 0"
        @click="add"
      >
        + 加一条
      </button>
    </div>

    <p v-if="targets.length === 0" class="bible-relations-hint">先建另一张人物卡，再回来写关系。</p>

    <div
      v-for="(relation, index) in modelValue"
      :key="`${relation.targetId}-${index}`"
      class="bible-relation-edit-group"
    >
      <div class="bible-relation-edit-row">
        <select
          class="bible-relation-select"
          aria-label="关系对象"
          :value="relation.targetId"
          @change="setTarget(index, $event)"
        >
          <option v-for="target in targets" :key="target.id" :value="target.id">
            {{ target.title }}{{ target.archived ? "（已归档）" : "" }}
          </option>
        </select>

        <select
          class="bible-relation-select bible-relation-kind-select"
          aria-label="关系类型"
          :value="relation.kind"
          @change="setKind(index, $event)"
        >
          <option v-for="option in RELATION_KIND_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>

        <label class="bible-relation-known-toggle">
          <input type="checkbox" :checked="relation.known" @change="setKnown(index, $event)" />
          对方知情
        </label>

        <input
          class="bible-relation-change-input"
          type="text"
          aria-label="本卷变化"
          placeholder="变化（可留空）"
          :value="relation.change ?? ''"
          @input="setChange(index, $event)"
        />

        <button
          class="bible-relation-remove"
          type="button"
          aria-label="删除这条关系"
          @click="remove(index)"
        >
          ×
        </button>
      </div>

      <div
        v-if="relation.stages !== undefined && relation.stages.length > 0"
        class="bible-relation-stages-edit"
      >
        <div
          v-for="(stage, stageIndex) in relation.stages"
          :key="`${stage.chapter}-${stageIndex}`"
          class="bible-relation-stage-row"
        >
          <select
            class="bible-relation-select bible-relation-stage-chapter"
            aria-label="变化起始章节"
            :value="stage.chapter"
            @change="setStageChapter(index, stageIndex, $event)"
          >
            <option
              v-if="!chapterExists(stage.chapter)"
              :value="stage.chapter"
              disabled
              :title="stage.chapter"
            >
              {{ deletedChapterLabel(stage.chapter) }}
            </option>
            <option
              v-for="chapter in chapters"
              :key="chapter.relPath"
              :value="chapter.relPath"
              :disabled="chapterTaken(index, stageIndex, chapter.relPath)"
            >
              {{ chapter.title }}
            </option>
          </select>

          <select
            class="bible-relation-select bible-relation-stage-kind"
            aria-label="这一章起的关系类型"
            :value="stage.kind"
            @change="setStageKind(index, stageIndex, $event)"
          >
            <option
              v-for="option in RELATION_KIND_OPTIONS"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>

          <label class="bible-relation-stage-known">
            <input
              type="checkbox"
              :checked="stage.known"
              @change="setStageKnown(index, stageIndex, $event)"
            />
            对方知情
          </label>

          <input
            class="bible-relation-stage-note"
            type="text"
            aria-label="这一章起的变化"
            placeholder="这一章起发生了什么（可留空）"
            :value="stage.note ?? ''"
            @input="setStageNote(index, stageIndex, $event)"
          />

          <button
            class="bible-relation-remove"
            type="button"
            aria-label="删除这条章节变化"
            @click="removeStage(index, stageIndex)"
          >
            ×
          </button>
        </div>
      </div>

      <button
        class="bible-relation-add-stage"
        type="button"
        :disabled="!canAddStage(index)"
        @click="addStage(index)"
      >
        + 章节变化
      </button>
    </div>

    <p v-if="modelValue.length > 0" class="bible-relations-hint">
      同一段关系只在这张卡写一次；勾掉「对方知情」，图上会画成虚线。「章节变化」从选中那一章起
      替掉上面的基础关系，写到更后面的章才会生效，不会提前剧透。
    </p>
  </section>
</template>

<style scoped src="./bible-relations.css"></style>

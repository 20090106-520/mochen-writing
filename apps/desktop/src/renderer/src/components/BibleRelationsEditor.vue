<!-- 人物关系编辑器（2026-11-26）：编辑态里的一张关系表。

     一行一条：对象（只列其他人物卡）、类型、对方是否知情、本卷变化、删除。
     同一段关系只在这张卡写一次——不去对方卡上逼你补一条，否则作者改一次名要改两个地方。 -->
<script setup lang="ts">
import { computed } from "vue";
import { BIBLE_RELATION_KINDS, type BibleEntry, type BibleRelation } from "@mochen/contracts";
import { RELATION_KIND_OPTIONS } from "../utils/relations";

const props = defineProps<{
  entries: readonly BibleEntry[];
  ownerId: string;
  modelValue: readonly BibleRelation[];
}>();

const emit = defineEmits<{ "update:modelValue": [BibleRelation[]] }>();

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
      class="bible-relation-edit-row"
    >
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

    <p v-if="modelValue.length > 0" class="bible-relations-hint">
      同一段关系只在这张卡写一次；勾掉「对方知情」，图上会画成虚线。
    </p>
  </section>
</template>

<style scoped src="./bible-relations.css"></style>

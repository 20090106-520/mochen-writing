<!-- 并排对照：改写建议的原文（左）与建议（右）逐行对齐。行级分类与配对判据在 utils/diff-side-by-side.ts。 -->
<script setup lang="ts">
import { computed } from "vue";
import { buildSideBySide } from "../utils/diff-side-by-side";
import type { DiffLine } from "../utils/diff-lines";

const props = defineProps<{ diff: string }>();
const rows = computed(() => buildSideBySide(props.diff));

/** 一格的行级配色。空白的对面那格不染增/删色，只留一条淡底，读起来仍是「并排」。 */
function cellClass(line: DiffLine | null): Record<string, boolean> {
  return {
    "is-add": line?.type === "add",
    "is-remove": line?.type === "remove",
    "is-context": line === null || line.type === "context",
    "is-blank": line === null
  };
}
</script>

<template>
  <div class="diff-side">
    <div class="diff-side-head">
      <span>原文</span>
      <span>建议</span>
    </div>
    <div v-for="(row, i) in rows" :key="i" class="diff-side-row" :class="`is-${row.kind}`">
      <div v-if="row.kind === 'header'" class="diff-side-cell is-header">
        <span v-text="row.left?.text" />
      </div>
      <template v-else>
        <div class="diff-side-cell" :class="cellClass(row.left)">
          <template v-if="row.left">
            <span class="diff-side-marker">{{ row.left.type === "remove" ? "−" : " " }}</span>
            <span class="diff-side-text">
              <template v-if="row.left.segments">
                <span
                  v-for="(seg, s) in row.left.segments"
                  :key="s"
                  :class="{ 'diff-frag': seg.changed }"
                  v-text="seg.text"
                />
              </template>
              <template v-else>{{ row.left.text }}</template>
            </span>
          </template>
        </div>
        <div class="diff-side-cell" :class="cellClass(row.right)">
          <template v-if="row.right">
            <span class="diff-side-marker">{{ row.right.type === "add" ? "+" : " " }}</span>
            <span class="diff-side-text">
              <template v-if="row.right.segments">
                <span
                  v-for="(seg, s) in row.right.segments"
                  :key="s"
                  :class="{ 'diff-frag': seg.changed }"
                  v-text="seg.text"
                />
              </template>
              <template v-else>{{ row.right.text }}</template>
            </span>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* 版面与 DiffHighlighter 同一族：等宽、1.7 行高、8px 圆角、同色语义。
   这里只多一条「左右两列等宽对齐」的栅格；配色与字号一个都没有另起一套。 */
.diff-side {
  margin: 10px 12px;
  border: 1px solid var(--border-light, rgba(255, 255, 255, 0.06));
  border-radius: 8px;
  overflow: auto;
  max-height: 320px;
  font-family: var(--code-font);
  font-size: var(--code-font-size);
  line-height: 1.7;
  background: color-mix(in srgb, var(--editor) 82%, transparent);
}

.diff-side-head {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-bottom: 1px solid var(--border-light, rgba(255, 255, 255, 0.06));
  color: var(--text-faint);
}

.diff-side-head > span {
  padding: 3px 8px;
}

.diff-side-head > span + span {
  border-left: 1px solid var(--border-light, rgba(255, 255, 255, 0.06));
}

.diff-side-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-height: 20px;
}

.diff-side-row.is-header {
  display: block;
}

.diff-side-cell {
  display: flex;
  min-width: 0;
  padding: 1px 6px;
}

.diff-side-cell + .diff-side-cell {
  border-left: 1px solid var(--border-light, rgba(255, 255, 255, 0.04));
}

.diff-side-cell.is-add {
  background: rgba(80, 200, 120, 0.08);
}

.diff-side-cell.is-remove {
  background: rgba(240, 96, 96, 0.08);
}

.diff-side-cell.is-blank {
  background: color-mix(in srgb, var(--editor) 55%, transparent);
}

.diff-side-cell.is-header {
  color: var(--accent, #6c9eff);
  background: rgba(108, 158, 255, 0.06);
  font-style: italic;
}

.diff-side-marker {
  width: 14px;
  flex-shrink: 0;
  font-weight: 600;
  user-select: none;
}

.is-add .diff-side-marker {
  color: #50c878;
}

.is-remove .diff-side-marker {
  color: #f06060;
}

.diff-side-text {
  min-width: 0;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-secondary, #bbb);
}

.is-add .diff-side-text {
  color: #c8e6c9;
}

.is-remove .diff-side-text {
  color: #f5c6cb;
}

.is-context .diff-side-text {
  color: var(--text-secondary, #bbb);
}

/* 逐字片段与 DiffHighlighter 同一对语义色：整行标「这一行变了」，这一层标「哪几个字变了」。 */
.diff-frag {
  border-radius: 4px;
  background: rgba(80, 200, 120, 0.28);
}

.is-remove .diff-frag {
  background: rgba(240, 96, 96, 0.3);
  text-decoration: line-through;
  text-decoration-color: rgba(240, 96, 96, 0.55);
}
</style>

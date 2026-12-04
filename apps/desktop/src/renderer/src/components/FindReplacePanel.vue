<!-- 文档内查找替换面板（Ctrl+F）。UI 层只管渲染、派发动作；匹配与高亮真身全在 store。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useFindReplaceStore } from "../stores/useFindReplaceStore";
import AppIcon from "./AppIcon.vue";
import { imeOwnsKey } from "../utils/slash-commands";
import {
  bookReplacePreview,
  FIND_PREVIEW_LIMIT,
  type BookFindHit,
  type ReplacePreviewItem
} from "../utils/find-book";

/**
 * `undo-notice` 由父层（DocumentPane）给：文案的唯一真身在 `utils/edit-undo.ts` 的 `undoNotice`，
 * 面板这里只负责显示与把「撤销」这个动作发回去——面板自己拼一句「已替换 N 处」就是第二份实现。
 */
defineProps<{ undoNotice: string }>();

const emit = defineEmits<{
  replace: [nextText: string, count: number];
  "replace-all": [nextText: string, count: number];
  undo: [];
  jump: [hit: BookFindHit];
  "replace-book": [input: { query: string; replacement: string; caseSensitive: boolean }];
}>();

const find = useFindReplaceStore();
const {
  query,
  replacement,
  caseSensitive,
  useRegex,
  wholeWord,
  matchCount,
  currentIndex,
  scope,
  bookHits
} = storeToRefs(find);

const queryInput = ref<HTMLInputElement | null>(null);
const replaceInput = ref<HTMLInputElement | null>(null);

// 面板打开时自动聚焦查找输入
watch(
  () => find.visible,
  (vis) => {
    if (vis) {
      void microfocus();
    }
  }
);

function microfocus(): void {
  requestAnimationFrame(() => queryInput.value?.focus());
}

/** 全书范围禁用替换的两档：主进程全书替换只认字面，正则/全词放进去就是两种口径。 */
const bookReplaceBlocked = computed(
  () => scope.value === "book" && (useRegex.value || wholeWord.value)
);

/** 结果清单只摆前 100 条：再多也翻不完，总数在标题里照实报。 */
const BOOK_LIST_LIMIT = 100;
const visibleBookHits = computed(() => bookHits.value.slice(0, BOOK_LIST_LIMIT));

function goNext(): void {
  find.nextMatch();
  emitBookJump();
}

function goPrev(): void {
  find.prevMatch();
  emitBookJump();
}

/** 本章范围没有「跳到别处」这回事；全书范围才把当前条交给父层开篇定位。 */
function emitBookJump(): void {
  if (scope.value !== "book") return;
  const hit = find.currentBookHit;
  if (hit !== null) emit("jump", hit);
}

function jumpTo(hit: BookFindHit, index: number): void {
  find.selectIndex(index);
  emit("jump", hit);
}

function onQueryKeydown(e: KeyboardEvent): void {
  // 组合态里那一下回车/上档是输入法在选词，不是「查找下一个」也不是「收起面板」。
  // 真机 P536O 量到过 defaultPrevented 从 false 翻成 true、拼音留在框里的样子。
  if (imeOwnsKey(e)) return;
  if (e.key === "Enter") {
    e.preventDefault();
    // Shift+Enter 反方向查找；Enter 正方向。
    if (e.shiftKey) goPrev();
    else goNext();
  } else if (e.key === "Escape") {
    // Esc 留在 escape-policy 链里；不在组件内自己做，避免双轨。
    // 这里只 blur，让冒泡的键走全局通道。
    queryInput.value?.blur();
  }
}

function onReplaceKeydown(e: KeyboardEvent): void {
  if (imeOwnsKey(e)) return;
  if (e.key === "Enter") {
    e.preventDefault();
    doReplace();
  }
}

function doReplace(): void {
  if (scope.value === "book" || matchCount.value === 0) return;
  // 单处替换的处数恒为 1：这是语义，不是"当前匹配数"（匹配 12 处也只换光标那 1 处）。
  emit("replace", find.replaceCurrent(), 1);
}

/* ── 替换预览（2026-12-01）：先看再换 ──
 * 全部替换不可逆感知最强，所以不直接动手：先把「哪几处、换成什么」摆出来，
 * 人点确认才真正替换。本章与全书共用这一块，来源不同而已。 */
const previewItems = ref<ReplacePreviewItem[] | null>(null);
const previewTotal = ref(0);

function clearPreview(): void {
  previewItems.value = null;
  previewTotal.value = 0;
}

function doReplaceAll(): void {
  if (matchCount.value === 0) return;
  if (scope.value === "book" && bookReplaceBlocked.value) return;
  previewTotal.value = matchCount.value;
  previewItems.value =
    scope.value === "book"
      ? bookReplacePreview(bookHits.value, replacement.value, FIND_PREVIEW_LIMIT)
      : find.previewReplace(FIND_PREVIEW_LIMIT);
}

function confirmReplaceAll(): void {
  if (previewItems.value === null) return;
  if (scope.value === "book") {
    clearPreview();
    emit("replace-book", {
      query: query.value,
      replacement: replacement.value,
      caseSensitive: caseSensitive.value
    });
    return;
  }
  // 处数必须在替换**之前**取：`replaceAll` 内部会按新文本重算 positions，反序就只剩 0，
  // 于是提示会写成"已替换 0 处"——一件确实发生了 12 次的事被界面报成没发生。
  const count = matchCount.value;
  const nextText = find.replaceAll();
  clearPreview();
  emit("replace-all", nextText, count);
}

// 输入或选项一变，旧预览立刻作废：留着它等于让一份没确认过的结果替新输入背书。
watch([query, replacement, caseSensitive, useRegex, wholeWord, scope], () => clearPreview());

/** 撤销那一下不在这儿做判定：文案与栈都在父层，这里只把动作发回去。 */
function doUndo(): void {
  emit("undo");
}

onMounted(() => microfocus());
</script>

<template>
  <div class="find-replace-panel" role="dialog" aria-label="文档内查找替换">
    <div class="find-replace-row">
      <div class="find-replace-scope" role="group" aria-label="查找范围">
        <button
          type="button"
          class="find-scope-btn"
          :class="{ 'is-active': scope === 'chapter' }"
          title="只在当前这一篇里找"
          @click="find.setScope('chapter')"
        >
          本章
        </button>
        <button
          type="button"
          class="find-scope-btn"
          :class="{ 'is-active': scope === 'book' }"
          title="在当前这本书的所有文稿里找"
          @click="find.setScope('book')"
        >
          全书
        </button>
      </div>
      <div class="find-input-wrap">
        <AppIcon name="search" :size="13" class="find-replace-icon" />
        <input
          ref="queryInput"
          v-model="query"
          class="find-replace-input"
          type="text"
          spellcheck="false"
          placeholder="查找…"
          aria-label="查找内容"
          @keydown="onQueryKeydown($event)"
        />
        <span class="find-replace-counter">
          <template v-if="matchCount > 0">{{ currentIndex + 1 }}/{{ matchCount }}</template>
          <template v-else-if="query.length > 0">无匹配</template>
        </span>
      </div>

      <div class="find-replace-toggles">
        <button
          type="button"
          class="find-toggle"
          :class="{ 'is-active': caseSensitive }"
          title="区分大小写（Aa）"
          aria-label="区分大小写"
          @click="find.toggleCaseSensitive()"
        >
          Aa
        </button>
        <button
          type="button"
          class="find-toggle"
          :class="{ 'is-active': useRegex }"
          title="正则表达式（.*）"
          aria-label="正则表达式"
          @click="find.toggleUseRegex()"
        >
          .*
        </button>
        <button
          type="button"
          class="find-toggle"
          :class="{ 'is-active': wholeWord }"
          title="全词匹配（\b）"
          aria-label="全词匹配"
          @click="find.toggleWholeWord()"
        >
          W
        </button>
      </div>

      <div class="find-replace-nav">
        <button
          type="button"
          class="find-nav-btn"
          title="上一个匹配"
          aria-label="上一个匹配"
          @click="goPrev()"
        >
          <AppIcon name="arrow-up" :size="12" />
        </button>
        <button
          type="button"
          class="find-nav-btn"
          title="下一个匹配"
          aria-label="下一个匹配"
          @click="goNext()"
        >
          <AppIcon name="chevron" :size="12" style="transform: rotate(90deg)" />
        </button>
      </div>

      <button
        type="button"
        class="find-close-btn"
        title="关闭（Esc）"
        aria-label="关闭查找替换"
        @click="find.close()"
      >
        <AppIcon name="close" :size="14" />
      </button>
    </div>

    <div class="find-replace-row find-replace-row--replace">
      <div class="find-input-wrap">
        <input
          ref="replaceInput"
          v-model="replacement"
          class="find-replace-input"
          type="text"
          spellcheck="false"
          placeholder="替换为…"
          aria-label="替换内容"
          @keydown="onReplaceKeydown($event)"
        />
      </div>
      <div class="find-replace-actions">
        <button
          v-if="scope === 'chapter'"
          type="button"
          class="find-action-btn"
          :disabled="matchCount === 0"
          @click="doReplace()"
        >
          替换
        </button>
        <button
          type="button"
          class="find-action-btn find-action-btn--muted"
          :disabled="matchCount === 0 || bookReplaceBlocked"
          :title="bookReplaceBlocked ? '全书替换按字面匹配：关掉正则与全词' : ''"
          @click="doReplaceAll()"
        >
          全部替换
        </button>
      </div>
    </div>

    <p v-if="scope === 'book' && bookReplaceBlocked" class="find-replace-hint">
      全书替换按字面匹配：先关掉「.* 正则」与「W 全词」，或切回本章。
    </p>

    <!-- 替换预览（2026-12-01）：点「全部替换」先摆结果，确认才真正动手。 -->
    <div v-if="previewItems" class="find-preview">
      <p class="find-preview-title">
        将替换 {{ previewTotal }} 处<template v-if="previewTotal > previewItems.length"
          >，先看前 {{ previewItems.length }} 处</template
        >
      </p>
      <ul class="find-preview-list">
        <li v-for="(item, i) in previewItems" :key="i" class="find-preview-item">
          <span class="find-preview-line">
            {{ item.source ? item.source + " · " : "" }}{{ item.lineNumber }}
          </span>
          <span class="find-preview-before">{{ item.before }}</span>
          <span class="find-preview-arrow">→</span>
          <span class="find-preview-after">{{ item.after }}</span>
        </li>
      </ul>
      <div class="find-preview-actions">
        <button type="button" class="find-action-btn" @click="confirmReplaceAll()">
          确认替换 {{ previewTotal }} 处
        </button>
        <button
          type="button"
          class="find-action-btn find-action-btn--muted"
          @click="clearPreview()"
        >
          取消
        </button>
      </div>
    </div>

    <!-- 全书命中清单（2026-12-01）：点一条就开那一篇并定位到行；上下钮也按这一串走。 -->
    <div v-if="scope === 'book' && visibleBookHits.length" class="find-book-results">
      <p class="find-book-title">
        全书命中 {{ matchCount }} 处<template v-if="bookHits.length > visibleBookHits.length"
          >，先列前 {{ visibleBookHits.length }} 条</template
        >
      </p>
      <button
        v-for="(hit, i) in visibleBookHits"
        :key="`${hit.docRelPath}-${hit.lineNumber}-${i}`"
        type="button"
        class="find-book-hit"
        :class="{ 'is-current': i === currentIndex }"
        @click="jumpTo(hit, i)"
      >
        <span class="find-book-doc">{{ hit.docTitle }}</span>
        <span class="find-book-line">{{ hit.lineNumber }}</span>
        <span class="find-book-snippet">
          {{ hit.beforeContext }}<mark>{{ hit.matchText }}</mark
          >{{ hit.afterContext }}
        </span>
      </button>
    </div>

    <!-- 替换之后的退路（2026-10-09 扫描总单·不存在表）。
         文案来自父层那份 undoNotice，这里只显示；没有可撤销的东西时整行不进 DOM。 -->
    <p v-if="undoNotice" class="find-undo-row">
      <span class="find-undo-notice">{{ undoNotice }}</span>
      <button type="button" class="find-undo-btn" title="退回替换前的文本" @click="doUndo()">
        撤销（Ctrl+Z）
      </button>
    </p>
  </div>
</template>

<style scoped>
.find-replace-panel {
  display: grid;
  gap: 6px;
  padding: 8px 13px;
  border-bottom: 1px solid var(--line-soft, rgba(255, 255, 255, 0.08));
  background: var(--surface-muted, rgba(40, 42, 54, 0.92));
  backdrop-filter: blur(4px);
}

.find-replace-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.find-replace-row--replace {
  padding-left: 0;
}

.find-input-wrap {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
  gap: 6px;
  min-height: var(--control-h-sm);
  padding: 3px 9px;
  border: 1px solid var(--line-soft, rgba(255, 255, 255, 0.1));
  border-radius: var(--radius-control);
  background: var(--surface-main, #21222c);
  transition: border-color var(--dur-fast) var(--ease-out-soft);
}

.find-input-wrap:hover {
  border-color: var(--line, rgba(255, 255, 255, 0.18));
}

.find-input-wrap:focus-within {
  border-color: var(--accent, #7c5c3e);
  outline: 1px solid color-mix(in srgb, var(--accent, #7c5c3e) 55%, transparent);
  outline-offset: -1px;
}

.find-replace-icon {
  color: var(--text-tertiary, #717378);
  flex-shrink: 0;
}

.find-replace-input {
  flex: 1 1 auto;
  min-width: 0;
  background: transparent;
  border: 0;
  outline: 0;
  color: var(--text-primary, #e8e8e8);
  font-family: var(--editor-font, inherit);
  font-size: 0.857143rem;
  padding: 3px 0;
}

.find-replace-input::placeholder {
  color: var(--text-tertiary, #717378);
}

.find-replace-counter {
  flex-shrink: 0;
  min-width: 36px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 0.714286rem;
  color: var(--text-tertiary, #999);
}

.find-replace-toggles {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}

.find-toggle {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--text-tertiary, #999);
  font-size: 0.785714rem;
  font-weight: 600;
  font-family: var(--editor-font, monospace);
  cursor: pointer;
}

.find-toggle:hover {
  background: var(--surface-hover, rgba(255, 255, 255, 0.05));
  /* 状态档底上的升档：基规则那枚三级灰压在 hover 档只有 4.38:1（浅）。
     判据见 composables/appearance-surface-ladder.test.ts。 */
  color: var(--text-on-state);
}

.find-toggle.is-active {
  background: var(--surface-selected, rgba(124, 92, 62, 0.14));
  /* 字色是正文级（口径同 `.format-button.is-active` 与台账 §七十五 那条 `.nav-row.is-active`）：
     原先是 `color: var(--accent, #7c5c3e)`，accent 压在 selected 档上浅底 6/8 套不到 4.5
     （16 组实测最低 3.42）。accent 只留在下面那圈边框上（非文本，按 3:1 线）。
     判据见 composables/appearance-surface-ladder.test.ts。 */
  color: var(--text-primary);
  border-color: color-mix(in srgb, var(--accent, #7c5c3e) 40%, transparent);
}

.find-replace-nav {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.find-nav-btn {
  display: grid;
  place-items: center;
  width: var(--control-h-sm);
  height: var(--control-h-sm);
  border-radius: var(--radius-control);
  background: transparent;
  border: 1px solid transparent;
  color: var(--text-secondary, #ccc);
  cursor: pointer;
}

.find-nav-btn:hover {
  background: var(--surface-hover, rgba(255, 255, 255, 0.05));
  color: var(--text-primary, #e8e8e8);
}

.find-nav-btn:active {
  background: var(--surface-selected, rgba(124, 92, 62, 0.14));
  /* 按下那一档比 hover 更深（浅 0.12），基规则的二级灰在这里只剩 4.09:1。 */
  color: var(--text-on-state);
}

.find-close-btn {
  display: grid;
  place-items: center;
  width: var(--control-h-sm);
  height: var(--control-h-sm);
  border-radius: var(--radius-control);
  background: transparent;
  border: 1px solid transparent;
  color: var(--text-tertiary, #999);
  cursor: pointer;
  flex-shrink: 0;
}

.find-close-btn:hover {
  background: var(--surface-hover, rgba(255, 255, 255, 0.06));
  color: var(--text-primary, #e8e8e8);
}

.find-replace-actions {
  display: flex;
  gap: 5px;
  flex-shrink: 0;
}

.find-action-btn {
  height: var(--control-h-sm);
  padding: 0 10px;
  border-radius: var(--radius-control);
  background: var(--accent, #7c5c3e);
  border: 0;
  color: var(--neutral-solid-contrast, #fff);
  font-size: var(--control-font-sm);
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.find-action-btn:hover:not(:disabled) {
  filter: brightness(1.1);
}

.find-action-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.find-action-btn--muted {
  background: transparent;
  border: 1px solid var(--line-soft, rgba(255, 255, 255, 0.1));
  color: var(--text-secondary, #ccc);
}

.find-action-btn--muted:hover:not(:disabled) {
  background: var(--surface-hover, rgba(255, 255, 255, 0.05));
  filter: none;
  /* 状态档底：muted 那枚的基规则字色是二级灰，压在 hover 档只有 4.38:1。 */
  color: var(--text-on-state);
}

/* 替换后的退路那一行：文案在左、按钮在右，字号与「替换/全部替换」那两枚同档。
   颜色一律取本文件已经在用的 token，不引入没定义过的变量名（theme-token-guard 会咬）。 */
.find-undo-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
}

.find-undo-notice {
  color: var(--text-secondary, #ccc);
  font-size: 0.714286rem;
}

.find-undo-btn {
  height: 22px;
  padding: 0 9px;
  border-radius: 6px;
  background: transparent;
  border: 1px solid var(--line-soft, rgba(255, 255, 255, 0.1));
  color: var(--text-secondary, #ccc);
  font-size: 0.714286rem;
  cursor: pointer;
  white-space: nowrap;
}

.find-undo-btn:hover {
  background: var(--surface-hover, rgba(255, 255, 255, 0.05));
  /* 这里原来写的是 `var(--neutral-solid-contrast, #fff)`——那是**实心主按钮**的字色，
     配的是 `--neutral-solid` 那整块底；这枚按钮的底是 hover 档（浅色 ≈ #e9e9e7），
     白字压上去等于没写。它是「退路」那一行唯一的入口，不能看不见。 */
  color: var(--text-on-state);
}

/* ── 范围 / 预览 / 全书命中（2026-12-01） ── */

.find-replace-scope {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  padding: 1px;
  border: 1px solid var(--line-soft, rgba(255, 255, 255, 0.08));
  border-radius: 6px;
}

.find-scope-btn {
  height: 22px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary, #999);
  font-size: 0.714286rem;
  cursor: pointer;
  white-space: nowrap;
}

.find-scope-btn:hover {
  color: var(--text-on-state);
}

.find-scope-btn.is-active {
  box-shadow: inset 0 0 0 1px var(--line-soft, rgba(255, 255, 255, 0.12));
  color: var(--text-primary);
}

.find-replace-hint {
  margin: 0;
  font-size: 0.714286rem;
  color: var(--text-tertiary, #999);
}

.find-preview {
  display: grid;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid var(--line-soft, rgba(255, 255, 255, 0.08));
  border-radius: 8px;
  background: var(--surface-main, #21222c);
}

.find-preview-title {
  margin: 0;
  font-size: 0.714286rem;
  color: var(--text-secondary, #ccc);
}

.find-preview-list {
  display: grid;
  gap: 3px;
  margin: 0;
  padding: 0;
  max-height: 150px;
  overflow-y: auto;
  list-style: none;
}

.find-preview-item {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  font-size: 0.714286rem;
  color: var(--text-secondary, #ccc);
}

.find-preview-line {
  flex-shrink: 0;
  min-width: 32px;
  text-align: right;
  color: var(--text-tertiary, #999);
  font-variant-numeric: tabular-nums;
}

.find-preview-before,
.find-preview-after {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.find-preview-arrow {
  flex-shrink: 0;
  color: var(--text-tertiary, #999);
}

.find-preview-after {
  color: var(--text-primary, #e8e8e8);
}

.find-preview-actions {
  display: flex;
  gap: 6px;
}

.find-book-results {
  display: grid;
  gap: 2px;
}

.find-book-title {
  margin: 0;
  font-size: 0.714286rem;
  color: var(--text-tertiary, #999);
}

.find-book-hit {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary, #ccc);
  font-size: 0.714286rem;
  text-align: left;
  cursor: pointer;
}

.find-book-hit:hover {
  color: var(--text-on-state);
}

.find-book-hit.is-current {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #7c5c3e) 40%, transparent);
  color: var(--text-primary);
}

.find-book-doc {
  flex-shrink: 0;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.find-book-line {
  flex-shrink: 0;
  min-width: 26px;
  text-align: right;
  color: var(--text-tertiary, #999);
  font-variant-numeric: tabular-nums;
}

.find-book-snippet {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.find-book-snippet mark {
  background: transparent;
  color: var(--text-primary, #e8e8e8);
  font-weight: 600;
}
</style>

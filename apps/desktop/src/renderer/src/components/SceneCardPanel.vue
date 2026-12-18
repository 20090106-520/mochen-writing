<script setup lang="ts">
import { computed, nextTick, ref, toRef } from "vue";
import { storeToRefs } from "pinia";
import { useBookStore } from "../stores/useBookStore";
import { useSceneCardStore } from "../stores/useSceneCardStore";
import { useModalFocus } from "../composables/useModalFocus";
import AppIcon from "./AppIcon.vue";
import { revealEditorLine } from "../utils/editor-reveal";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();
const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

const book = useBookStore();
const store = useSceneCardStore();
const { activeDocTab, docs } = storeToRefs(book);
const current = computed(() => docs.value.find((doc) => doc.relPath === activeDocTab.value));
const cards = computed(() =>
  activeDocTab.value === null
    ? []
    : store.cards
        .filter((card) => card.chapter === activeDocTab.value)
        .sort((a, b) => a.sortOrder - b.sortOrder)
);
const expanded = ref<Record<string, boolean>>({});
const draggingId = ref<string | null>(null);
const quickNote = ref("");
const viewMode = ref<"summary" | "detail" | "continuity" | "ledger">("summary");
const ledgerFilter = ref<"all" | "pending" | "done" | "deferred" | "dropped">("pending");
const statusLabels = {
  planned: "未开始",
  writing: "写作中",
  done: "已完成",
  check: "待检查"
} as const;
const statusClass = (status: keyof typeof statusLabels): string => `is-${status}`;
const doneCount = computed(() => cards.value.filter((card) => card.status === "done").length);
const checkCount = computed(() => cards.value.filter((card) => card.status === "check").length);
const issueCount = computed(() =>
  cards.value.reduce((count, card) => count + missingFields(card).length, 0)
);
const progressPercent = computed(() =>
  cards.value.length ? Math.round((doneCount.value / cards.value.length) * 100) : 0
);
const previousCard = computed(() =>
  cards.value.length > 1 ? cards.value[cards.value.length - 2] : null
);
const nextCard = computed(() =>
  cards.value.length > 0 ? cards.value[cards.value.length - 1] : null
);
const ledgerRows = computed(() =>
  store.cards.flatMap((card) =>
    card.consequenceItems
      .filter((item) => ledgerFilter.value === "all" || item.status === ledgerFilter.value)
      .map((item) => ({ card, item }))
  )
);
const ledgerCounts = computed(() => ({
  pending: store.cards.reduce(
    (n, card) => n + card.consequenceItems.filter((item) => item.status === "pending").length,
    0
  ),
  done: store.cards.reduce(
    (n, card) => n + card.consequenceItems.filter((item) => item.status === "done").length,
    0
  ),
  deferred: store.cards.reduce(
    (n, card) => n + card.consequenceItems.filter((item) => item.status === "deferred").length,
    0
  ),
  dropped: store.cards.reduce(
    (n, card) => n + card.consequenceItems.filter((item) => item.status === "dropped").length,
    0
  )
}));
const tabs = [
  { id: "summary", label: "摘要" },
  { id: "detail", label: "详细" },
  { id: "continuity", label: "连续性" },
  { id: "ledger", label: "后果账本" }
] as const;
const ledgerFilters = [
  { id: "pending", label: "待处理" },
  { id: "done", label: "已兑现" },
  { id: "deferred", label: "延后" },
  { id: "dropped", label: "放弃" },
  { id: "all", label: "全部" }
] as const;
function addCard(): void {
  if (activeDocTab.value) store.add(activeDocTab.value);
}
function removeCard(id: string): void {
  store.remove(id);
}
function toggleCard(id: string): void {
  expanded.value[id] = !(expanded.value[id] ?? true);
}
function setAllExpanded(value: boolean): void {
  for (const card of cards.value) expanded.value[card.id] = value;
}
function onDrop(targetId: string): void {
  if (draggingId.value && activeDocTab.value)
    store.reorder(activeDocTab.value, draggingId.value, targetId);
  draggingId.value = null;
}
function missingFields(card: (typeof cards.value)[number]): string[] {
  const missing: string[] = [];
  if (!card.want.trim()) missing.push("人物目标");
  if (!card.obstacle.trim()) missing.push("阻力");
  if (!card.change.trim()) missing.push("场景变化");
  if (!card.consequence.trim() && card.consequenceItems.length === 0) missing.push("后果");
  return missing;
}
function addConsequence(card: (typeof cards.value)[number]): void {
  card.consequenceItems.push({ id: `con_${Date.now().toString(36)}`, text: "", status: "pending" });
  card.updatedAt = Date.now();
}
function removeConsequence(card: (typeof cards.value)[number], id: string): void {
  card.consequenceItems = card.consequenceItems.filter((item) => item.id !== id);
  card.updatedAt = Date.now();
}
function saveQuickNote(): void {
  const text = quickNote.value.trim();
  if (!text) return;
  const target =
    cards.value[cards.value.length - 1] ??
    (activeDocTab.value ? store.add(activeDocTab.value) : null);
  if (!target) return;
  target.unresolved = target.unresolved ? `${target.unresolved}\n${text}` : text;
  target.updatedAt = Date.now();
  expanded.value[target.id] = true;
  quickNote.value = "";
}
function lineAt(text: string, offset: number): number {
  return text.slice(0, Math.max(0, offset)).split("\n").length;
}
function bindSelection(card: (typeof cards.value)[number]): void {
  const editor = document.querySelector<HTMLTextAreaElement>("textarea.document-editor");
  if (!editor || activeDocTab.value === null || editor.selectionStart === editor.selectionEnd)
    return;
  const start = lineAt(editor.value, editor.selectionStart);
  const end = lineAt(editor.value, editor.selectionEnd);
  card.bodyStartLine = start;
  card.bodyEndLine = Math.max(start, end);
  card.updatedAt = Date.now();
}
async function jumpToCard(card: (typeof cards.value)[number]): Promise<void> {
  if (!card.bodyStartLine || activeDocTab.value === null) return;
  await book.openDocTab(activeDocTab.value);
  await nextTick();
  revealEditorLine(card.bodyStartLine);
}
async function jumpToLedgerRow(card: (typeof cards.value)[number]): Promise<void> {
  await book.openDocTab(card.chapter);
  if (card.bodyStartLine) {
    await nextTick();
    revealEditorLine(card.bodyStartLine);
  }
}
function docTitle(relPath: string): string {
  return docs.value.find((doc) => doc.relPath === relPath)?.title ?? relPath;
}
function label(field: string): string {
  return (
    (
      {
        viewpoint: "视角人物",
        location: "地点 / 时间",
        want: "人物想要什么",
        obstacle: "阻力 / 代价",
        hiddenInfo: "读者不知道的事",
        change: "这一场发生了什么变化",
        consequence: "马上留下的后果",
        carryIn: "从上一章带入",
        knownFacts: "视角人物已知",
        unresolved: "尚未解决",
        newConsequences: "本场新后果"
      } as Record<string, string>
    )[field] ?? field
  );
}
function placeholderOf(field: string): string {
  return (
    (
      {
        viewpoint: "这一场跟着谁的视角走？",
        location: "在哪、什么时候？",
        want: "这一场他想要什么？",
        obstacle: "谁或什么挡住了他？代价是什么？",
        hiddenInfo: "读者此刻还不知道什么？",
        change: "这一场结束，谁的处境变了？",
        consequence: "这一场立刻留下什么后果？",
        carryIn: "上一章留下、这一场要接住的事",
        knownFacts: "视角人物此刻已经知道什么？",
        unresolved: "这一场结束还没解决什么？",
        newConsequences: "这一场新埋下的账"
      } as Record<string, string>
    )[field] ?? ""
  );
}
const continuityFields = ["carryIn", "knownFacts", "unresolved", "newConsequences"] as const;
const sceneFields = [
  "viewpoint",
  "location",
  "want",
  "obstacle",
  "hiddenInfo",
  "change",
  "consequence"
] as const;
</script>

<template>
  <div v-if="visible" class="scene-overlay assist-overlay" @click.self="emit('close')">
    <div
      ref="root"
      class="scene-panel assist-panel"
      role="dialog"
      aria-modal="true"
      aria-label="场景卡片"
      tabindex="-1"
    >
      <header class="scene-header assist-head">
        <div class="assist-head-main">
          <span class="assist-glyph"><AppIcon name="map" :size="18" /></span>
          <div class="assist-titles">
            <h3>场景卡片</h3>
            <p>{{ current?.title ?? "请先打开一个章节" }} · 把一场戏该有的人物、阻力与后果记下来</p>
          </div>
        </div>
        <div class="scene-actions assist-head-actions">
          <button
            type="button"
            class="scene-add assist-primary"
            :disabled="!current"
            @click="addCard"
          >
            <AppIcon name="plus" :size="14" />
            <span>新建场景</span>
          </button>
          <button
            type="button"
            class="scene-close assist-close"
            aria-label="关闭场景卡片"
            @click="emit('close')"
          >
            <AppIcon name="close" :size="16" />
          </button>
        </div>
      </header>

      <div v-if="current" class="scene-body">
        <div class="scene-summary">
          <div class="scene-summary-grid">
            <div class="scene-kpi">
              <span>本场场景</span>
              <strong>{{ cards.length }}</strong>
            </div>
            <div class="scene-kpi is-done">
              <span>已完成</span>
              <strong>{{ doneCount }}</strong>
            </div>
            <div class="scene-kpi is-check">
              <span>待检查</span>
              <strong>{{ checkCount }}</strong>
            </div>
            <div class="scene-kpi is-issue">
              <span>待补字段</span>
              <strong>{{ issueCount }}</strong>
            </div>
          </div>
          <div class="scene-progress-row">
            <div
              class="scene-progress"
              role="progressbar"
              aria-label="场景完成进度"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="progressPercent"
            >
              <span :style="{ width: `${progressPercent}%` }" />
            </div>
            <span class="scene-progress-label">完成度 {{ progressPercent }}%</span>
          </div>
        </div>

        <div class="scene-body-inner">
          <nav class="scene-view-tabs assist-seg" role="tablist" aria-label="场景卡片视图">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              class="scene-view-tab assist-seg-btn"
              :class="{ 'is-active': viewMode === tab.id }"
              type="button"
              role="tab"
              :aria-selected="viewMode === tab.id"
              @click="viewMode = tab.id"
            >
              {{ tab.label }}
            </button>
          </nav>

          <template v-if="viewMode === 'ledger'">
            <div class="scene-ledger">
              <div class="ledger-filter" role="group" aria-label="按后果状态筛选">
                <button
                  v-for="filter in ledgerFilters"
                  :key="filter.id"
                  type="button"
                  class="ledger-filter-btn"
                  :class="{ 'is-active': ledgerFilter === filter.id }"
                  :aria-pressed="ledgerFilter === filter.id"
                  @click="ledgerFilter = filter.id"
                >
                  {{ filter.label }}
                  <b v-if="filter.id !== 'all'">{{ ledgerCounts[filter.id] }}</b>
                </button>
              </div>
              <p v-if="ledgerRows.length === 0" class="assist-empty">
                <span class="assist-empty-icon"><AppIcon name="ledger" :size="16" /></span>
                <strong>当前筛选下还没有后果记录</strong>
                <span>在每个场景的「后果追踪」里记下要兑现的事，会汇总到这里。</span>
              </p>
              <div v-else class="ledger-list">
                <div
                  v-for="row in ledgerRows"
                  :key="`${row.card.id}-${row.item.id}`"
                  class="ledger-row"
                >
                  <span class="ledger-dot" :class="`is-${row.item.status}`" aria-hidden="true" />
                  <div class="ledger-main">
                    <strong>{{ row.item.text || "未填写后果" }}</strong>
                    <span
                      >{{ docTitle(row.card.chapter) }} · {{ row.card.title || "未命名场景" }}</span
                    >
                  </div>
                  <button type="button" class="assist-ghost" @click="jumpToLedgerRow(row.card)">
                    跳转正文
                  </button>
                </div>
              </div>
            </div>
          </template>

          <template v-else>
            <p class="scene-hint">
              把“人物要什么、被什么挡住、场面留下什么”写下来，生成时作为你的创作依据，而不是套模板。
            </p>

            <div v-if="previousCard || nextCard" class="scene-flow">
              <div v-if="previousCard" class="scene-flow-item">
                <span class="scene-flow-label">上一场留下</span>
                <strong>{{ previousCard.title || "未命名场景" }}</strong>
                <small>{{
                  previousCard.newConsequences || previousCard.consequence || "尚未记录后果"
                }}</small>
              </div>
              <div v-if="nextCard" class="scene-flow-item is-next">
                <span class="scene-flow-label">当前 / 下一场接续</span>
                <strong>{{ nextCard.title || "未命名场景" }}</strong>
                <small>{{ nextCard.unresolved || nextCard.carryIn || "尚未记录待办" }}</small>
              </div>
            </div>

            <form class="scene-quick-note" @submit.prevent="saveQuickNote">
              <span class="scene-quick-icon" aria-hidden="true">
                <AppIcon name="edit" :size="14" />
              </span>
              <input
                v-model="quickNote"
                class="scene-quick-input"
                type="text"
                placeholder="快速记录：这一场还不能忘记什么？"
                aria-label="快速记录连续性事项"
              />
              <button
                type="submit"
                class="assist-ghost scene-quick-submit"
                :disabled="quickNote.trim() === ''"
              >
                记录
              </button>
            </form>

            <p v-if="store.saveError" class="scene-error" role="status">{{ store.saveError }}</p>

            <div v-if="cards.length === 0" class="assist-empty scene-empty">
              <span class="assist-empty-icon"><AppIcon name="map" :size="16" /></span>
              <strong>还没有场景卡</strong>
              <span>先记一张，哪怕只写一句也可以——人物要什么、被什么挡住、留下什么。</span>
              <button type="button" class="assist-primary scene-empty-action" @click="addCard">
                <AppIcon name="plus" :size="14" />
                <span>新建第一张场景卡</span>
              </button>
            </div>
            <template v-else>
              <div class="scene-list-tools">
                <span>共 {{ cards.length }} 场 · 拖动左侧序号可调整场景顺序</span>
                <div class="scene-list-tools-actions">
                  <button type="button" class="assist-ghost" @click="setAllExpanded(false)">
                    全部收起
                  </button>
                  <button type="button" class="assist-ghost" @click="setAllExpanded(true)">
                    全部展开
                  </button>
                </div>
              </div>

              <div class="scene-list">
                <article
                  v-for="(card, index) in cards"
                  :key="card.id"
                  class="scene-card"
                  :class="[
                    statusClass(card.status),
                    {
                      'is-collapsed': !(expanded[card.id] ?? true),
                      'is-dragging': draggingId === card.id
                    }
                  ]"
                  draggable="true"
                  @dragstart="draggingId = card.id"
                  @dragover.prevent
                  @drop.prevent="onDrop(card.id)"
                  @dragend="draggingId = null"
                >
                  <div class="scene-card-head">
                    <div class="scene-card-lead">
                      <span class="scene-index" title="拖动调整顺序">{{
                        String(index + 1).padStart(2, "0")
                      }}</span>
                      <button
                        type="button"
                        class="scene-collapse"
                        :aria-expanded="expanded[card.id] ?? true"
                        :aria-label="`${(expanded[card.id] ?? true) ? '收起' : '展开'}场景 ${index + 1}`"
                        @click="toggleCard(card.id)"
                      >
                        <AppIcon name="chevron" :size="14" />
                      </button>
                      <input
                        v-model="card.title"
                        class="scene-title"
                        :aria-label="`场景 ${index + 1} 标题`"
                        placeholder="未命名场景"
                      />
                    </div>
                    <div class="scene-card-actions">
                      <select
                        v-model="card.status"
                        class="scene-status"
                        :aria-label="`场景 ${index + 1} 状态`"
                      >
                        <option v-for="(name, value) in statusLabels" :key="value" :value="value">
                          {{ name }}
                        </option>
                      </select>
                      <button
                        type="button"
                        class="scene-delete"
                        :aria-label="`删除场景 ${index + 1}`"
                        title="删除这一场"
                        @click="removeCard(card.id)"
                      >
                        <AppIcon name="trash" :size="14" />
                      </button>
                    </div>
                  </div>

                  <div class="scene-link-row">
                    <span class="scene-link-state" :class="{ 'is-bound': card.bodyStartLine }">
                      <template v-if="card.bodyStartLine">
                        已绑定正文第 {{ card.bodyStartLine }}–{{
                          card.bodyEndLine ?? card.bodyStartLine
                        }}
                        行
                      </template>
                      <template v-else>尚未绑定正文</template>
                    </span>
                    <div class="scene-link-actions">
                      <button type="button" class="assist-ghost" @click="bindSelection(card)">
                        绑定当前选区
                      </button>
                      <button
                        v-if="card.bodyStartLine"
                        type="button"
                        class="assist-ghost"
                        @click="jumpToCard(card)"
                      >
                        跳回正文
                      </button>
                    </div>
                  </div>

                  <div
                    v-if="viewMode !== 'continuity' && (expanded[card.id] ?? true)"
                    class="scene-details"
                  >
                    <section class="scene-section">
                      <h4 class="scene-section-title">场面</h4>
                      <div class="scene-grid">
                        <label v-for="field in sceneFields" :key="field" class="scene-field">
                          <span>{{ label(field) }}</span>
                          <textarea
                            v-model="card[field]"
                            class="assist-textarea"
                            rows="2"
                            :placeholder="placeholderOf(field)"
                          />
                        </label>
                      </div>
                    </section>
                    <section v-if="viewMode === 'detail'" class="scene-section">
                      <h4 class="scene-section-title">人物状态</h4>
                      <div class="scene-grid">
                        <label class="scene-field">
                          <span>人物进入状态</span>
                          <textarea
                            v-model="card.entryState"
                            class="assist-textarea"
                            rows="2"
                            placeholder="进入这一场时，人物处在什么状态？"
                          />
                        </label>
                        <label class="scene-field">
                          <span>人物离开状态</span>
                          <textarea
                            v-model="card.exitState"
                            class="assist-textarea"
                            rows="2"
                            placeholder="离开这一场时，人物发生了什么变化？"
                          />
                        </label>
                      </div>
                    </section>
                  </div>

                  <section
                    v-if="viewMode === 'continuity' || (expanded[card.id] ?? true)"
                    class="scene-section scene-continuity"
                  >
                    <h4 class="scene-section-title">连续性账本</h4>
                    <div class="scene-grid">
                      <label v-for="field in continuityFields" :key="field" class="scene-field">
                        <span>{{ label(field) }}</span>
                        <textarea
                          v-model="card[field]"
                          class="assist-textarea"
                          rows="2"
                          :placeholder="placeholderOf(field)"
                        />
                      </label>
                    </div>
                    <div class="scene-consequences">
                      <div class="scene-subhead">
                        <span>后果追踪</span>
                        <button type="button" class="assist-ghost" @click="addConsequence(card)">
                          <AppIcon name="plus" :size="12" />
                          <span>添加</span>
                        </button>
                      </div>
                      <p v-if="card.consequenceItems.length === 0" class="scene-consequence-empty">
                        还没有后果记录。点「添加」写下这一场立刻留下、之后需要兑现的事。
                      </p>
                      <label
                        v-for="item in card.consequenceItems"
                        :key="item.id"
                        class="consequence-row"
                      >
                        <input
                          v-model="item.text"
                          class="assist-input consequence-input"
                          type="text"
                          placeholder="留下一个需要兑现的后果"
                        />
                        <select
                          v-model="item.status"
                          class="consequence-status"
                          aria-label="后果状态"
                        >
                          <option value="pending">待处理</option>
                          <option value="done">已兑现</option>
                          <option value="deferred">延后</option>
                          <option value="dropped">放弃</option>
                        </select>
                        <button
                          type="button"
                          class="consequence-remove"
                          aria-label="删除后果"
                          title="删除这条后果"
                          @click="removeConsequence(card, item.id)"
                        >
                          <AppIcon name="close" :size="13" />
                        </button>
                      </label>
                    </div>
                  </section>
                </article>
              </div>
            </template>
          </template>
        </div>
      </div>

      <div v-else class="scene-body scene-body-alone">
        <p class="assist-empty scene-empty">
          <span class="assist-empty-icon"><AppIcon name="book" :size="16" /></span>
          <strong>先打开一个章节</strong>
          <span>打开章节后，才能记录当前章节的场景。</span>
        </p>
      </div>

      <footer class="assist-foot">
        <span>场景卡跟着书稿保存；拖动序号调整顺序，不改编排。</span>
        <span v-if="current">共 {{ cards.length }} 场 · 已完成 {{ doneCount }} 场</span>
      </footer>
    </div>
  </div>
</template>

<style scoped src="./scene-card-panel.css"></style>

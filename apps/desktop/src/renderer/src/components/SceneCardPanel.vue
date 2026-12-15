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
  <div v-if="visible" class="scene-overlay" @click.self="emit('close')">
    <div
      ref="root"
      class="scene-panel"
      role="dialog"
      aria-modal="true"
      aria-label="场景卡片"
      tabindex="-1"
    >
      <header class="scene-header">
        <div>
          <h3>场景卡片</h3>
          <p>{{ current?.title ?? "请先打开一个章节" }}</p>
        </div>
        <div class="scene-actions">
          <button type="button" class="scene-add" :disabled="!current" @click="addCard">
            + 新建场景</button
          ><button
            type="button"
            class="scene-close"
            aria-label="关闭场景卡片"
            @click="emit('close')"
          >
            <AppIcon name="close" :size="14" />
          </button>
        </div>
      </header>
      <div v-if="current" class="scene-summary">
        <div>
          <strong>{{ cards.length }}</strong
          ><span>个场景</span>
        </div>
        <div>
          <strong>{{ doneCount }}</strong
          ><span>已完成</span>
        </div>
        <div>
          <strong>{{ checkCount }}</strong
          ><span>待检查</span>
        </div>
        <div class="scene-progress">
          <span :style="{ width: `${cards.length ? (doneCount / cards.length) * 100 : 0}%` }" />
        </div>
        <span v-if="issueCount" class="scene-issue-count">{{ issueCount }} 项待补</span>
      </div>
      <nav v-if="current" class="scene-view-tabs" aria-label="场景卡片视图">
        <button
          v-for="tab in [
            { id: 'summary', label: '摘要' },
            { id: 'detail', label: '详细' },
            { id: 'continuity', label: '连续性' }
          ]"
          :key="tab.id"
          type="button"
          :class="{ active: viewMode === tab.id }"
          @click="viewMode = tab.id as typeof viewMode"
        >
          {{ tab.label }}
        </button>
      </nav>
      <div v-if="viewMode === 'ledger'" class="scene-ledger">
        <div class="ledger-filter">
          <button
            v-for="filter in [
              { id: 'pending', label: '待处理' },
              { id: 'done', label: '已兑现' },
              { id: 'deferred', label: '延后' },
              { id: 'dropped', label: '放弃' },
              { id: 'all', label: '全部' }
            ]"
            :key="filter.id"
            type="button"
            :class="{ active: ledgerFilter === filter.id }"
            @click="ledgerFilter = filter.id as typeof ledgerFilter"
          >
            {{ filter.label }}
            <b v-if="filter.id !== 'all'">{{
              ledgerCounts[filter.id as keyof typeof ledgerCounts]
            }}</b>
          </button>
        </div>
        <p v-if="ledgerRows.length === 0" class="scene-empty">当前筛选下还没有后果记录。</p>
        <div v-else class="ledger-list">
          <div v-for="row in ledgerRows" :key="`${row.card.id}-${row.item.id}`" class="ledger-row">
            <div class="ledger-main">
              <strong>{{ row.item.text || "未填写后果" }}</strong
              ><span
                >{{
                  docs.find((doc) => doc.relPath === row.card.chapter)?.title ?? row.card.chapter
                }}
                · {{ row.card.title }}</span
              >
            </div>
            <button type="button" @click="jumpToLedgerRow(row.card)">跳转</button>
          </div>
        </div>
      </div>
      <div v-if="cards.length" class="scene-list-tools">
        <span>拖动左侧序号可调整场景顺序</span>
        <button type="button" @click="setAllExpanded(false)">全部收起</button>
        <button type="button" @click="setAllExpanded(true)">全部展开</button>
      </div>
      <p class="scene-hint">
        把“人物要什么、被什么挡住、场面留下什么”写下来，生成时作为你的创作依据，而不是套模板。
      </p>
      <div v-if="previousCard || nextCard" class="scene-flow">
        <div v-if="previousCard" class="scene-flow-item">
          <span>上一场留下</span><strong>{{ previousCard.title }}</strong
          ><small>{{
            previousCard.newConsequences || previousCard.consequence || "尚未记录后果"
          }}</small>
        </div>
        <div v-if="nextCard" class="scene-flow-item">
          <span>当前/下一场接续</span><strong>{{ nextCard.title }}</strong
          ><small>{{ nextCard.unresolved || nextCard.carryIn || "尚未记录待办" }}</small>
        </div>
      </div>
      <form v-if="current" class="scene-quick-note" @submit.prevent="saveQuickNote">
        <input
          v-model="quickNote"
          type="text"
          placeholder="快速记录：这一场还不能忘记什么？"
          aria-label="快速记录连续性事项"
        />
        <button type="submit" :disabled="quickNote.trim() === ''">记录</button>
      </form>
      <p v-if="store.saveError" class="scene-error" role="status">{{ store.saveError }}</p>
      <p v-if="!current" class="scene-empty">打开章节后，才能记录当前章节的场景。</p>
      <p v-else-if="cards.length === 0" class="scene-empty">
        还没有场景卡。先记一张，哪怕只写一句也可以。
      </p>
      <div v-else-if="viewMode !== 'ledger'" class="scene-list">
        <article
          v-for="(card, index) in cards"
          :key="card.id"
          class="scene-card"
          :class="statusClass(card.status)"
          draggable="true"
          @dragstart="draggingId = card.id"
          @dragover.prevent
          @drop.prevent="onDrop(card.id)"
          @dragend="draggingId = null"
        >
          <div class="scene-card-head">
            <button
              type="button"
              class="scene-collapse"
              :aria-expanded="expanded[card.id] ?? true"
              @click="toggleCard(card.id)"
            >
              <span class="scene-index" title="拖动调整顺序">{{
                String(index + 1).padStart(2, "0")
              }}</span>
              <input
                v-model="card.title"
                class="scene-title"
                :aria-label="`场景 ${index + 1} 标题`"
                placeholder="场景标题"
                @click.stop
              />
            </button>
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
              <button type="button" class="scene-delete" @click="removeCard(card.id)">删除</button>
            </div>
          </div>
          <div class="scene-link-row">
            <span v-if="card.bodyStartLine"
              >已绑定正文第 {{ card.bodyStartLine }}–{{
                card.bodyEndLine ?? card.bodyStartLine
              }}
              行</span
            >
            <span v-else>尚未绑定正文</span>
            <button type="button" @click="bindSelection(card)">绑定当前选区</button>
            <button v-if="card.bodyStartLine" type="button" @click="jumpToCard(card)">
              跳回正文
            </button>
          </div>
          <div
            v-if="viewMode !== 'continuity' && (expanded[card.id] ?? true)"
            class="scene-details"
          >
            <div class="scene-grid">
              <label v-for="field in sceneFields" :key="field" class="scene-field"
                ><span>{{ label(field) }}</span
                ><textarea
                  v-model="card[field]"
                  rows="2"
                  :placeholder="field === 'change' ? '谁的处境被改变了？' : ''"
                />
              </label>
            </div>
            <div class="scene-continuity">
              <h4>连续性账本</h4>
              <label v-for="field in continuityFields" :key="field" class="scene-field"
                ><span>{{ label(field) }}</span
                ><textarea v-model="card[field]" rows="2" />
              </label>
            </div>
            <div v-if="viewMode === 'detail'" class="scene-grid scene-states">
              <label class="scene-field"
                ><span>人物进入状态</span
                ><textarea
                  v-model="card.entryState"
                  rows="2"
                  placeholder="进入这一场时，人物处在什么状态？"
                />
              </label>
              <label class="scene-field"
                ><span>人物离开状态</span
                ><textarea
                  v-model="card.exitState"
                  rows="2"
                  placeholder="离开这一场时，人物发生了什么变化？"
                />
              </label>
            </div>
          </div>
          <div
            v-if="viewMode === 'continuity' || (expanded[card.id] ?? true)"
            class="scene-continuity"
          >
            <h4>连续性账本</h4>
            <label v-for="field in continuityFields" :key="field" class="scene-field"
              ><span>{{ label(field) }}</span
              ><textarea v-model="card[field]" rows="2" />
            </label>
            <div class="scene-consequences">
              <div class="scene-subhead">
                <span>后果追踪</span
                ><button type="button" @click="addConsequence(card)">+ 添加</button>
              </div>
              <label v-for="item in card.consequenceItems" :key="item.id" class="consequence-row">
                <input v-model="item.text" type="text" placeholder="留下一个需要兑现的后果" />
                <select v-model="item.status" aria-label="后果状态">
                  <option value="pending">待处理</option>
                  <option value="done">已兑现</option>
                  <option value="deferred">延后</option>
                  <option value="dropped">放弃</option>
                </select>
                <button
                  type="button"
                  aria-label="删除后果"
                  @click="removeConsequence(card, item.id)"
                >
                  ×
                </button>
              </label>
            </div>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped src="./scene-card-panel.css"></style>

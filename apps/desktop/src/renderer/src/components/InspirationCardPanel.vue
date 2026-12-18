<!-- 灵感卡面板（2026-12-15）：描写卡 · 桥段卡，共 52 张。
     它和「提示词模板」是两种东西：模板是这一轮干什么活（续写 / 润色），
     灵感卡是一段字该怎么落笔（「让声音先到」「吵架别骂脏话」）。
     点一张 → 把三行（抬头 + 主指令 + 参考句）填进输入框，然后收起面板。

     判定与数据都在 utils/inspiration-cards.ts，这一层只管：筛、抽、选。 -->
<script setup lang="ts">
import { computed, nextTick, ref, toRef, watch } from "vue";
import { useModalFocus } from "../composables/useModalFocus";
import AppIcon from "./AppIcon.vue";
import {
  ALL_FILTER,
  INSPIRATION_CARDS,
  INSPIRATION_FAMILIES,
  categoriesFor,
  categoryLabel,
  drawRandomCard,
  familyLabel,
  filterInspirationCards,
  formatCardForComposer,
  type InspirationCard,
  type InspirationFamilyFilter
} from "../utils/inspiration-cards";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: []; apply: [text: string, title: string] }>();

/** 焦点、Esc、Tab 困在层内、关掉后焦点归位：一律交给 useModalFocus，这里不写第二份。 */
const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

const family = ref<InspirationFamilyFilter>(ALL_FILTER);
const category = ref<string>(ALL_FILTER);
const query = ref("");
/** 刚抽到的那张：排到最前并在卡面点亮。换筛选 / 收起面板就清掉。 */
const drawnId = ref<string | null>(null);

const familyTabs: { id: InspirationFamilyFilter; label: string; hint: string }[] = [
  { id: ALL_FILTER, label: "全部", hint: "描写卡与桥段卡一起看" },
  ...INSPIRATION_FAMILIES.map((item) => ({ id: item.id, label: item.label, hint: item.hint }))
];

/** 分类行只摆当前族认的分类；族是「全部」时十三枚都在。 */
const categoryOptions = computed(() => categoriesFor(family.value));

const matched = computed(() =>
  filterInspirationCards(INSPIRATION_CARDS, {
    family: family.value,
    category: category.value,
    query: query.value
  })
);

const drawnCard = computed(() =>
  drawnId.value === null ? null : (matched.value.find((card) => card.id === drawnId.value) ?? null)
);

/** 抽到的那张排最前，抽完不用在一屏卡里找它；其余保持卡库原序。 */
const visibleCards = computed(() => {
  const drawn = drawnCard.value;
  if (drawn === null) return matched.value;
  return [drawn, ...matched.value.filter((card) => card.id !== drawn.id)];
});

const drawnNote = computed(() =>
  drawnCard.value === null ? "" : `抽到「${drawnCard.value.title}」——它排在最前面，点它填进输入框。`
);

function setFamily(next: InspirationFamilyFilter): void {
  if (family.value === next) return;
  family.value = next;
  // 原分类不在新族里就退回「全部」，否则会筛出一片空、像卡库坏了。
  if (
    category.value !== ALL_FILTER &&
    !categoriesFor(next).some((item) => item.id === category.value)
  ) {
    category.value = ALL_FILTER;
  }
}

watch([family, category, query], () => {
  drawnId.value = null;
});

watch(
  () => props.visible,
  (open) => {
    if (open) return;
    // 收起时把上一轮清干净：下次打开是一张干净的桌，不带着上次的搜索词与抽签结果。
    family.value = ALL_FILTER;
    category.value = ALL_FILTER;
    query.value = "";
    drawnId.value = null;
  }
);

function draw(): void {
  // 多张时避开刚抽到的那张——连点两次抽到同一张会让人以为按钮坏了；只有一张时它就抽自己。
  const pool =
    matched.value.length > 1
      ? matched.value.filter((card) => card.id !== drawnId.value)
      : matched.value;
  const picked = drawRandomCard(pool);
  if (picked === null) return; // 按钮在空组时是 disabled 的，这里只是兜底
  drawnId.value = picked.id;
  void nextTick(() => {
    root.value
      ?.querySelector<HTMLElement>(`[data-card-id="${picked.id}"]`)
      ?.scrollIntoView({ block: "nearest" });
  });
}

function choose(card: InspirationCard): void {
  emit("apply", formatCardForComposer(card), card.title);
  emit("close");
}
</script>

<template>
  <div v-if="visible" class="insp-overlay assist-overlay" @click.self="emit('close')">
    <div
      ref="root"
      class="insp-panel assist-panel"
      role="dialog"
      aria-modal="true"
      aria-label="灵感卡"
      tabindex="-1"
    >
      <header class="insp-header assist-head">
        <div class="assist-head-main">
          <span class="assist-glyph"><AppIcon name="sparkles" :size="18" /></span>
          <div class="assist-titles">
            <h3>灵感卡</h3>
            <p>卡上只给写法方向，不替你落笔——点一张填进输入框。</p>
          </div>
        </div>
        <div class="insp-header-actions assist-head-actions">
          <button
            class="insp-draw assist-primary"
            type="button"
            :disabled="matched.length === 0"
            title="从当前这一组里随机抽一张，排到最前面"
            @click="draw"
          >
            <AppIcon name="sparkles" :size="14" />
            <span>随机抽一张</span>
          </button>
          <button
            class="insp-close assist-close"
            type="button"
            aria-label="关闭灵感卡"
            @click="emit('close')"
          >
            <AppIcon name="close" :size="16" />
          </button>
        </div>
      </header>

      <div class="insp-toolbar">
        <div class="insp-families assist-seg" role="group" aria-label="卡片类型">
          <button
            v-for="tab in familyTabs"
            :key="tab.id"
            class="insp-family assist-seg-btn"
            :class="{ 'is-active': family === tab.id }"
            type="button"
            :title="tab.hint"
            :aria-pressed="family === tab.id"
            @click="setFamily(tab.id)"
          >
            {{ tab.label }}
          </button>
        </div>
        <label class="insp-search">
          <AppIcon name="search" :size="14" />
          <input
            v-model="query"
            type="text"
            placeholder="搜卡名、写法或例句…"
            aria-label="搜索灵感卡"
          />
          <button
            v-if="query !== ''"
            class="insp-search-clear"
            type="button"
            aria-label="清空搜索"
            @click="query = ''"
          >
            <AppIcon name="close" :size="12" />
          </button>
        </label>
      </div>

      <div class="insp-categories" role="group" aria-label="分类">
        <button
          class="insp-chip"
          :class="{ 'is-active': category === ALL_FILTER }"
          type="button"
          :aria-pressed="category === ALL_FILTER"
          @click="category = ALL_FILTER"
        >
          全部分类
        </button>
        <button
          v-for="item in categoryOptions"
          :key="item.id"
          class="insp-chip"
          :class="{ 'is-active': category === item.id }"
          type="button"
          :title="item.hint"
          :aria-pressed="category === item.id"
          @click="category = item.id"
        >
          {{ item.label }}
        </button>
      </div>

      <p v-if="drawnNote !== ''" class="insp-drawn-note" role="status">
        <AppIcon name="sparkles" :size="14" />
        <span>{{ drawnNote }}</span>
      </p>

      <div class="insp-body">
        <p v-if="matched.length === 0" class="assist-empty insp-empty">
          <span class="assist-empty-icon"><AppIcon name="search" :size="16" /></span>
          <strong>这一组里没有对得上的卡</strong>
          <span>换个分类，或把搜索词改短一点。</span>
        </p>
        <div v-else class="insp-grid">
          <button
            v-for="item in visibleCards"
            :key="item.id"
            class="insp-card"
            :class="{
              'is-description': item.family === 'description',
              'is-plot': item.family === 'plot',
              'is-drawn': item.id === drawnId
            }"
            type="button"
            :data-card-id="item.id"
            @click="choose(item)"
          >
            <span class="insp-card-top">
              <span class="insp-card-badge">{{ familyLabel(item.family) }}</span>
              <span class="insp-card-category">{{ categoryLabel(item.category) }}</span>
              <span v-if="item.id === drawnId" class="insp-card-picked">刚抽到</span>
            </span>
            <span class="insp-card-title">{{ item.title }}</span>
            <span class="insp-card-directive">{{ item.directive }}</span>
            <span class="insp-card-example">
              <b>例</b>
              <span>{{ item.example }}</span>
            </span>
            <span class="insp-card-action">
              <span>填入输入框</span>
              <span aria-hidden="true">→</span>
            </span>
          </button>
        </div>
      </div>

      <footer class="insp-footer assist-foot">
        <span v-if="matched.length === INSPIRATION_CARDS.length">
          全库 {{ INSPIRATION_CARDS.length }} 张
        </span>
        <span v-else> 筛出 {{ matched.length }} 张 · 全库 {{ INSPIRATION_CARDS.length }} 张 </span>
        <span>只在输入框空着时填入，不覆盖你正在写的字</span>
      </footer>
    </div>
  </div>
</template>

<style scoped src="./inspiration-card-panel.css"></style>

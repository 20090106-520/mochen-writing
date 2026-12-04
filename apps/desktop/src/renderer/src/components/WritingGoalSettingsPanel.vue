<script setup lang="ts">
import { computed } from "vue";
import { useWritingGoalStore } from "../stores/useWritingGoalStore";
import { normalizeTotalWordTarget } from "../utils/goal-shape";

const goalStore = useWritingGoalStore();

const wordTargetPresets = [500, 1000, 2000, 3000, 5000];
const timeTargetPresets = [15, 30, 45, 60, 90];

/**
 * 全书字数目标（2026-12-02）。
 *
 * 这一格此前只活在字数统计面板的一枚「设定写作目标（默认 10 万字）」按钮里：
 * 按下就写死 100,000，之后**没有任何入口能改**——进度条的目标值于是永远停在那一个数。
 * 现在设置页给预设 + 自定义 + 「不设」三条路，写回同一格 `goal.totalWordTarget`。
 */
const totalTarget = computed(() => goalStore.goal.totalWordTarget);
const totalTargetPresets = [50_000, 100_000, 200_000, 300_000];

function setTotalTarget(value: number): void {
  const normalized = normalizeTotalWordTarget(value);
  if (normalized !== null) goalStore.updateGoal({ totalWordTarget: normalized });
}

/** 输入框用 change 而不是 input：每敲一位都写一次盘会把目标文件刷成流水。 */
function onCustomTotalTarget(event: Event): void {
  const input = event.target as HTMLInputElement;
  const normalized = normalizeTotalWordTarget(Number(input.value));
  if (normalized === null) {
    // 输入不是数字：拨回当前真值，而不是静默把目标清成 0。
    input.value = totalTarget.value > 0 ? String(totalTarget.value) : "";
    return;
  }
  goalStore.updateGoal({ totalWordTarget: normalized });
  input.value = normalized > 0 ? String(normalized) : "";
}

function toggleEnabled(): void {
  goalStore.updateGoal({ enabled: !goalStore.goal.enabled });
}

function setWordTarget(value: number): void {
  goalStore.updateGoal({ dailyWordTarget: value });
}

function setTimeTarget(value: number): void {
  goalStore.updateGoal({ dailyTimeTarget: value });
}

function onCustomWordTarget(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (value >= 100 && value <= 50000) {
    goalStore.updateGoal({ dailyWordTarget: value });
  }
}
</script>

<template>
  <div class="writing-goal-settings">
    <!-- 这一栏改的是**当前这本书**的目标（P0-7）：存不进书目录时要当场说出来——
         设置页与写作目标浮层不是同时开着的，只让浮层说话等于没说。 -->
    <p v-if="goalStore.saveError" class="goal-settings-save-error" role="status" aria-live="polite">
      {{ goalStore.saveError }}
    </p>

    <!-- 开关 -->
    <section class="settings-group">
      <h2 class="settings-group-title">写作目标</h2>
      <!-- 三组都套 .settings-card（2026-11-12）：这一页原先整页裸排，
           而设置中心里模型配置 / 智能体 / 快捷键 / 关于 / 远程备份都是卡片——
           同一栏目录里两种版式，翻页像换了半个应用。
           更要紧的是开关那一行：标签在左、勾选框被 `space-between` 推到 660px 外的
           内容列右缘，中间空着，没有行框也没有分隔线，读起来不像「一行」而是
           「一句话」加「一个漂着的勾」。套进卡片之后它就是「标签 + 行尾控件」那一行，
           与关于页「更新 [检查更新]」是同一件事。 -->
      <div class="settings-card">
        <label class="goal-toggle-row">
          <span>启用每日写作目标</span>
          <input type="checkbox" :checked="goalStore.goal.enabled" @change="toggleEnabled" />
        </label>
      </div>
      <!-- 目标环已于 2026-10-07 退役（见 CenterColumn.vue 顶部注释）；进度改在字数统计面板看。
           文案指向真实存在的入口，不再承诺一枚已经不存在的按钮。 -->
      <p class="settings-group-note">启用后可在右栏「字数统计」面板查看每日进度。</p>
    </section>

    <!-- 字数目标 -->
    <section class="settings-group">
      <h2 class="settings-group-title">每日字数目标</h2>
      <div class="settings-card goal-card">
        <div class="goal-preset-grid">
          <button
            v-for="opt in wordTargetPresets"
            :key="opt"
            class="goal-preset-btn"
            :class="{ 'is-active': goalStore.goal.dailyWordTarget === opt }"
            type="button"
            @click="setWordTarget(opt)"
          >
            {{ opt }} 字
          </button>
        </div>
        <label class="goal-custom-row">
          <span>自定义：</span>
          <input
            type="number"
            :value="goalStore.goal.dailyWordTarget"
            min="100"
            max="50000"
            step="100"
            @change="onCustomWordTarget"
          />
          <span>字/天</span>
        </label>
      </div>
    </section>

    <!-- 时长目标 -->
    <section class="settings-group">
      <h2 class="settings-group-title">每日时长目标</h2>
      <div class="settings-card goal-card">
        <div class="goal-preset-grid">
          <button
            v-for="opt in timeTargetPresets"
            :key="opt"
            class="goal-preset-btn"
            :class="{ 'is-active': goalStore.goal.dailyTimeTarget === opt }"
            type="button"
            @click="setTimeTarget(opt)"
          >
            {{ opt }} 分钟
          </button>
        </div>
      </div>
    </section>

    <!-- 全书字数目标（2026-12-02）：字数统计面板的进度条只认这一格。
         此前它只能被那枚写死 10 万字的按钮打开一次，之后无处可改。 -->
    <section class="settings-group">
      <h2 class="settings-group-title">全书字数目标</h2>
      <div class="settings-card goal-card">
        <div class="goal-preset-grid">
          <button
            v-for="opt in totalTargetPresets"
            :key="opt"
            class="goal-preset-btn"
            :class="{ 'is-active': totalTarget === opt }"
            type="button"
            @click="setTotalTarget(opt)"
          >
            {{ opt / 10_000 }} 万字
          </button>
          <button
            class="goal-preset-btn"
            :class="{ 'is-active': totalTarget === 0 }"
            type="button"
            @click="setTotalTarget(0)"
          >
            不设
          </button>
        </div>
        <label class="goal-custom-row">
          <span>自定义：</span>
          <input
            type="number"
            :value="totalTarget > 0 ? totalTarget : ''"
            min="1000"
            max="10000000"
            step="10000"
            placeholder="未设"
            @change="onCustomTotalTarget"
          />
          <span>字</span>
        </label>
      </div>
      <p class="settings-group-note">
        只影响右栏「字数统计」里那条全书进度；每日目标管的是今天写多少，两件事不互相顶替。
      </p>
    </section>
  </div>
</template>

<style scoped>
.writing-goal-settings {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.goal-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  /* 14px 18px 与 `.settings-item` 那族同一条竖线（卡片自己只有 6px 0）。 */
  padding: 14px 18px;
  cursor: pointer;
  user-select: none;
}

/* 网格与自定义行都装在这张卡里：内边距由卡给一次，里面的两行不再各留一份。 */
.goal-card {
  padding: 14px 18px;
}

.goal-toggle-row span {
  color: var(--text-primary);
  font-size: 0.928571rem;
}

.goal-toggle-row input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: var(--accent);
  cursor: pointer;
}

.goal-preset-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
  margin-bottom: 10px;
}

.goal-preset-btn {
  min-height: var(--control-h-md);
  padding: 0 4px;
  /* 令牌与圆角对齐全仓（2026-11-12）：这一页原先用 --border / --bg-secondary
     与 6px 圆角，是 deepwrite 时期的一套旧口径——同一条目录里别的页早就换成
     --line-soft / --surface-raised / 8px（按钮那一档），只有这里还是方的。 */
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: var(--surface-raised);
  color: var(--text-primary);
  font-size: var(--control-font-md);
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out-soft),
    border-color var(--dur-fast) var(--ease-out-soft),
    color var(--dur-fast) var(--ease-out-soft);
}

.goal-preset-btn:hover {
  border-color: var(--accent);
}

/* 选中档的字色用 `--accent-contrast`（皮肤会给它取值），不写死 #fff：
   深色皮肤下强调色会变浅，白字在那上头读不出来。 */
.goal-preset-btn.is-active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast, #fff);
  font-weight: 500;
}

.goal-custom-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.928571rem;
  color: var(--text-primary);
}

.goal-custom-row input[type="number"] {
  /* 2026-12-02：接回输入档（32 高 / 控件圆角 / 12px）。此前写死 28 高与 8px 圆角，
     换「直角」皮肤时只有这一枚还是圆的，也比同页的下拉与输入矮一档。 */
  width: 96px;
  min-height: var(--control-h-input);
  padding: 0 10px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: var(--surface-raised);
  color: var(--text-primary);
  font-size: var(--control-font-md);
  transition: border-color var(--dur-fast) var(--ease-out-soft);
}

.goal-custom-row input[type="number"]:focus {
  border-color: var(--accent);
}

/* 目标没能落进这本书的目录（P0-7）：颜色走 --danger，字号用 rem（跟着「界面字号」一起缩放）。 */
.goal-settings-save-error {
  margin: 0 0 12px;
  padding: 6px 8px;
  border: 1px solid var(--danger);
  border-radius: 6px;
  color: var(--danger);
  font-size: 0.857143rem;
}
</style>

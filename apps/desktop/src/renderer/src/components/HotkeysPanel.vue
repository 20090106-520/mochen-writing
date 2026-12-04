<!--
  设置中心「快捷键」分类：展示表数据真身在 utils/hotkey-guide.ts，
  判定真身在 utils/hotkeys.ts / escape-policy.ts（一致性由 hotkey-guide.test.ts 钉死）。
  本组件只渲染，不持有任何键位文案（铁律 6：同一文案只许一份实现）。
  卡片外壳是 settings-page.css 的 settings-card（deepwrite 设置中心形态）。

  2026-12-04 三个增强：
  ① 顶上一行「当前发送键」：键位表是**默认档**写的，用户把发送键换成 Ctrl+Enter 之后，
     表里「Enter 发送」那一行就与事实相反。这里不复制键位文案，只读 send-key-preference
     的 label / note 摆出现行档，并给一条去「智能体」页更换的活路（控件真身仍只有那一处）。
  ② 页内筛选：动作多起来之后一屏扫不完；按键名 / 说明 / 生效前提过滤，命中为空说一句。
  ③ 13 枚全局 Ctrl 键可改：本页只做捕获与校验（真身在 utils/hotkey-bindings），
     固定键位标「固定」并只读；改完立刻写偏好，判定层下一次按键即生效。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { ESCAPE_NOTE_PREFIX, ESCAPE_POLICY_SUMMARY, HOTKEY_GUIDE } from "../utils/hotkey-guide";
import {
  loadSubmitKey,
  submitKeyOptions,
  submitKeyPreferenceStorage
} from "../utils/send-key-preference";
import {
  BINDABLE_HOTKEY_ACTIONS,
  DEFAULT_HOTKEY_BINDINGS,
  comboTextOf,
  formatHotkeyCombo,
  hotkeyBindingConflict,
  hotkeyBindingFromEvent,
  hotkeyBindingsPreferenceStorage,
  loadHotkeyBindings,
  saveHotkeyBindings,
  type BindableHotkeyAction,
  type HotkeyBindings
} from "../utils/hotkey-bindings";
import type { HotkeyGuideRow } from "../utils/hotkey-guide";
import { useLayoutStore } from "../stores/layoutStore";
import { imeOwnsKey } from "../utils/slash-commands";

const layout = useLayoutStore();
/** 发送键档：设置中心与工作区互斥挂载，这里读一次就够；改档在「智能体」页那一处。 */
const submitOption = computed(() => {
  const value = loadSubmitKey(submitKeyPreferenceStorage());
  return submitKeyOptions().find((option) => option.value === value);
});
const submitLabel = computed(() => submitOption.value?.label ?? "");
const submitNote = computed(() => submitOption.value?.note ?? "");

/** 去「智能体」页：发送键控件真身在那儿，本页不复制第二枚开关。 */
function goAgent(): void {
  layout.showSettings("agent");
}

/** 可改键位表：进页面读一次；改完立刻写回，判定层每按一次键重读，所以无需通知任何 store。 */
const bindings = ref<HotkeyBindings>(loadHotkeyBindings(hotkeyBindingsPreferenceStorage()));
/** 正在等新组合的动作；同时只允许一行进入捕获态，避免两个按钮抢键。 */
const editingAction = ref<BindableHotkeyAction | null>(null);
const bindingError = ref("");
const bindingNotice = ref("");

const bindingLabelOf = (action: BindableHotkeyAction): string =>
  formatHotkeyCombo(bindings.value[action]);

/** 可改行显示当前档，固定行保留指南里的默认文案；命中筛选仍按屏上这行字找。 */
const displayGroups = computed<HotkeyGuideRow[][]>(() =>
  HOTKEY_GUIDE.map((group) =>
    group.rows.map((row) =>
      row.bindable === undefined ? row : { ...row, keys: bindingLabelOf(row.bindable) }
    )
  )
);

const isDefault = (action: BindableHotkeyAction): boolean =>
  comboTextOf(bindings.value[action]) === comboTextOf(DEFAULT_HOTKEY_BINDINGS[action]);

const allDefault = computed(() => BINDABLE_HOTKEY_ACTIONS.every((action) => isDefault(action)));

/** 一键回默认的按钮文案不用动态长度，保持模板与测试锚点稳定。 */
function restoreAll(): void {
  const previous = bindings.value;
  bindings.value = { ...DEFAULT_HOTKEY_BINDINGS };
  const stored = saveHotkeyBindings(hotkeyBindingsPreferenceStorage(), bindings.value);
  editingAction.value = null;
  if (!stored) {
    // useHotkeys 每次按键都重读存储；没存住就真的没生效，界面也不许装成已生效。
    bindings.value = previous;
    bindingNotice.value = "";
    bindingError.value = "没能写进本机存储，键位没有改动";
    return;
  }
  bindingError.value = "";
  bindingNotice.value = "全部键位已恢复默认";
}

function restoreOne(action: BindableHotkeyAction): void {
  const fallback = DEFAULT_HOTKEY_BINDINGS[action];
  const candidate = { ...bindings.value, [action]: fallback };
  // 单行恢复也可能撞上「别人正占着这枚默认键」——照写下去会存出一份重复表，
  // 下一次按键整份回默认，等于悄悄把用户所有改键都清了。发现占用就只报不做。
  const conflict = hotkeyBindingConflict(candidate, action, fallback);
  if (conflict !== null) {
    bindingError.value = `${conflict}；先改走它，或点「全部恢复默认」`;
    return;
  }
  const previous = bindings.value;
  bindings.value = candidate;
  const stored = saveHotkeyBindings(hotkeyBindingsPreferenceStorage(), bindings.value);
  if (editingAction.value === action) editingAction.value = null;
  if (!stored) {
    bindings.value = previous;
    bindingNotice.value = "";
    bindingError.value = "没能写进本机存储，键位没有改动";
    return;
  }
  bindingError.value = "";
  bindingNotice.value = `${formatHotkeyCombo(fallback)} 已恢复默认`;
}

function startEdit(action: BindableHotkeyAction): void {
  editingAction.value = action;
  bindingError.value = "";
  bindingNotice.value = "";
}

function cancelEdit(action: BindableHotkeyAction): void {
  if (editingAction.value === action) editingAction.value = null;
}

/**
 * 捕获新组合。preventDefault + stopPropagation 是必须的：设置页背后还挂着全局 keydown，
 * 不拦住的话「按 Ctrl+S」会顺手把稿子存一遍、按 Ctrl+F 会真的弹查找框。
 * 只认 hotkeyBindingFromEvent 的窄白名单（Ctrl [+ Shift] + 字母/逗号），其余给中文原因。
 */
function capture(action: BindableHotkeyAction, event: KeyboardEvent): void {
  if (editingAction.value !== action) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === "Escape") {
    editingAction.value = null;
    bindingError.value = "";
    return;
  }
  const next = hotkeyBindingFromEvent(event);
  if (next === null) {
    bindingError.value = "只支持 Ctrl + 单个字母（可再加 Shift）或 Ctrl+,；Alt / Meta 不接受";
    return;
  }
  const conflict = hotkeyBindingConflict(bindings.value, action, next);
  if (conflict !== null) {
    bindingError.value = conflict;
    return;
  }
  const previous = bindings.value;
  bindings.value = { ...previous, [action]: next };
  const stored = saveHotkeyBindings(hotkeyBindingsPreferenceStorage(), bindings.value);
  editingAction.value = null;
  if (!stored) {
    // useHotkeys 每次按键都重读存储：写失败时内存里这一份改了也没人用，回退比假装成功诚实。
    bindings.value = previous;
    bindingError.value = `没能写进本机存储，${formatHotkeyCombo(next)} 没有生效`;
    return;
  }
  bindingError.value = "";
  bindingNotice.value = `${formatHotkeyCombo(next)} 已生效`;
}

/** 页内筛选：一条命中键名 / 说明 / 生效前提任一段即可；空组整组收起。 */
const query = ref("");

/**
 * 输入框里的 Esc 只清查询（2026-12-04）。必须先让输入法：合成态的 Esc 是取消候选，
 * 清查询会顺手把用户打了一半的字也抹掉；真按下时还要 stopPropagation——
 * 全局 Esc 裁决链会把设置页整页收掉（`@keydown.esc` 不拦就是「清一下查询顺便关窗」）。
 */
function onFilterKeydown(event: KeyboardEvent): void {
  if (imeOwnsKey(event)) return;
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  query.value = "";
}

const filteredGroups = computed(() => {
  const needle = query.value.trim().toLowerCase();
  if (needle === "")
    return displayGroups.value.map((rows, index) => ({ rows, title: HOTKEY_GUIDE[index]!.title }));
  return displayGroups.value
    .map((rows, index) => ({
      title: HOTKEY_GUIDE[index]!.title,
      rows: rows.filter((row) =>
        [row.keys, row.label, row.when].join(" ").toLowerCase().includes(needle)
      )
    }))
    .filter((group) => group.rows.length > 0);
});
</script>

<template>
  <section class="settings-group">
    <div class="settings-card hotkeys-now">
      <span class="settings-item-text">
        <strong>当前发送键：{{ submitLabel }}</strong>
        <small>{{ submitNote }} 下面的键位表按当前档列出；发送键那一行以这里为准。</small>
      </span>
      <button class="settings-action-button" type="button" @click="goAgent">
        去「智能体」页更换
      </button>
    </div>

    <div class="hotkeys-filter">
      <AppIcon name="search" :size="14" />
      <input
        v-model="query"
        type="search"
        placeholder="筛选键位：键名、动作或生效条件"
        aria-label="筛选快捷键"
        @keydown="onFilterKeydown"
      />
      <button v-if="query !== ''" class="hotkeys-filter-clear" type="button" @click="query = ''">
        清除
      </button>
      <button
        v-if="!allDefault"
        class="hotkeys-filter-clear"
        type="button"
        title="13 枚可改键位一起回到默认"
        @click="restoreAll"
      >
        全部恢复默认
      </button>
    </div>

    <p v-if="bindingError !== ''" class="hotkeys-binding-error" role="alert">
      {{ bindingError }}
    </p>
    <p v-else-if="bindingNotice !== ''" class="hotkeys-binding-notice" role="status">
      {{ bindingNotice }}
    </p>

    <div v-for="group in filteredGroups" :key="group.title" class="settings-card">
      <h3 class="hotkeys-group-title">{{ group.title }}</h3>
      <table class="hotkeys-table">
        <tbody>
          <tr v-for="row in group.rows" :key="row.keys + row.label">
            <th class="hotkeys-keys" scope="row">
              <kbd>{{ row.keys }}</kbd>
              <span v-if="row.bindable === undefined" class="hotkeys-fixed">固定</span>
              <button
                v-else-if="editingAction === row.bindable"
                class="hotkeys-edit is-capturing"
                type="button"
                @keydown="capture(row.bindable, $event)"
                @blur="cancelEdit(row.bindable)"
              >
                按下新组合…
              </button>
              <button
                v-else
                class="hotkeys-edit"
                type="button"
                :aria-label="`改键：${row.label}`"
                @click="startEdit(row.bindable)"
                @keydown="capture(row.bindable, $event)"
              >
                改键
              </button>
            </th>
            <td class="hotkeys-label">{{ row.label }}</td>
            <td class="hotkeys-when">{{ row.when }}</td>
            <td class="hotkeys-binding-actions">
              <button
                v-if="row.bindable !== undefined && !isDefault(row.bindable)"
                class="hotkeys-edit"
                type="button"
                @click="restoreOne(row.bindable)"
              >
                恢复默认
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="filteredGroups.length === 0" class="settings-search-empty" role="status">
      没有匹配的键位；换个键名或动作再试。
    </p>
    <p class="hotkeys-escape-note">{{ ESCAPE_NOTE_PREFIX }}{{ ESCAPE_POLICY_SUMMARY }}</p>
  </section>
</template>

<style scoped>
/* 发送键现状（2026-12-04）：表里那行按默认档写，这一行说清用户实际选了什么。 */
.hotkeys-now {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px;
}

.hotkeys-now .settings-item-text {
  flex: 1 1 auto;
}

/* 页内筛选：与设置页左上那枚搜索框同一套形制（图标 + 输入 + 清除）。 */
.hotkeys-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: var(--surface-card);
  color: var(--text-soft);
}

.hotkeys-filter:focus-within {
  border-color: var(--accent);
}

.hotkeys-filter input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 9px 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
}

.hotkeys-filter-clear {
  flex: none;
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  cursor: pointer;
}

.hotkeys-filter-clear:hover {
  color: var(--text);
}

/* 可改键位（2026-12-04）：行内「改键」按钮、捕获态、固定标记、恢复默认列。 */
.hotkeys-edit {
  margin-left: 8px;
  padding: 2px 8px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  font-size: 0.857143rem;
  cursor: pointer;
}

.hotkeys-edit:hover {
  border-color: var(--accent);
  color: var(--text);
}

.hotkeys-edit.is-capturing {
  border-color: var(--accent);
  color: var(--accent);
  cursor: text;
}

.hotkeys-fixed {
  margin-left: 6px;
  color: var(--text-faint);
  font-size: 0.785714rem;
}

.hotkeys-binding-actions {
  width: 1%;
  white-space: nowrap;
  text-align: right;
}

.hotkeys-binding-error,
.hotkeys-binding-notice {
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--radius-control);
  font-size: 0.928571rem;
}

.hotkeys-binding-error {
  border: 1px solid var(--danger);
  background: var(--danger-soft);
  color: var(--danger-text);
}

.hotkeys-binding-notice {
  border: 1px solid var(--line-soft);
  background: var(--surface-card);
  color: var(--text-soft);
}
</style>

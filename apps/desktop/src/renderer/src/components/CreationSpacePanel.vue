<!-- 创作空间 · 智能体设置（2026-12-17；在 deepwrite v1.8.6 完整「创作空间」基础上本仓化）：
     按作品类型（短篇/剧本/长篇/学术写作/剧本杀）编辑主智能体档案——系统提示词、三个欢迎
     快捷按钮、素材库/技能库读取范围、短篇剧情默认阶段；保存落到主进程
     config/workspace-agent-prompts.json，并在下一轮真正接进 prompt 拼装。
     本仓化增强（不照搬原版）：类型页签带未保存脏点、跨类型草稿一并落盘、
     「放弃修改」一键退回已保存、读取范围整库全选/清空与已选计数、默认阶段计数、
     Ctrl/⌘+S 保存、底部吸附操作条。判定全在 utils/creation-space.ts：这里只渲染与派发。 -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  WORKSPACE_AGENT_PROFILE_META,
  WORKSPACE_AGENT_SHORTCUT_MAX,
  WORKSPACE_DEFAULT_PLOT_STAGE_IDS,
  WORKSPACE_MATERIAL_KIND_OPTIONS,
  WORKSPACE_SKILL_KIND_OPTIONS,
  type WorkspaceAgentProfileSettings,
  type WorkspaceAgentPrompts,
  type WorkspaceAgentType,
  type WorkspaceMaterialKind,
  type WorkspacePlotStageId,
  type WorkspaceSkillKind
} from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useNotificationStore, type NotificationLevel } from "../stores/useNotificationStore";
import { useWorkspaceAgentStore } from "../stores/useWorkspaceAgentStore";
import {
  accessSelectionCount,
  accessTotals,
  activeProfile,
  buildSaveSettings,
  creationTabs,
  defaultStageIdsOf,
  hasUnsavedEdits,
  isAllAccessSelected,
  isTypeDirty,
  patchPrompt,
  patchShortcut,
  plotStageOptions,
  plotStageSummary,
  promptCountState,
  resetDraftFor,
  saveBlockReasonAll,
  setAllAccess,
  togglePlotStage,
  toggleReadAccess,
  type ProfileDrafts,
  type ReadAccessScope
} from "../utils/creation-space";

const notif = useNotificationStore();
const workspace = useWorkspaceAgentStore();
function toast(message: string, level: NotificationLevel = "info"): void {
  notif.notify({ title: "创作空间", message, level });
}

const tabs = creationTabs();
const materialOptions = WORKSPACE_MATERIAL_KIND_OPTIONS;
const skillOptions = WORKSPACE_SKILL_KIND_OPTIONS;
const totals = accessTotals();
const shortcutMax = WORKSPACE_AGENT_SHORTCUT_MAX;

const activeType = ref<WorkspaceAgentType>("short");
const settings = ref<WorkspaceAgentPrompts>();
const drafts = ref<ProfileDrafts>({});
const stageDraft = ref<WorkspacePlotStageId[]>();
const loading = ref(false);
const saving = ref(false);
const persisted = ref(false);

const profile = computed<WorkspaceAgentProfileSettings>(() =>
  activeProfile(drafts.value, settings.value, activeType.value)
);
const meta = computed(() => WORKSPACE_AGENT_PROFILE_META[activeType.value]);
const countState = computed(() => promptCountState(profile.value.systemPrompt));
const stageIds = computed<readonly WorkspacePlotStageId[]>(
  () => stageDraft.value ?? defaultStageIdsOf(settings.value)
);
const stageOptions = computed(() => plotStageOptions(stageIds.value));
const stageSummary = computed(() => plotStageSummary(stageIds.value));
const materialSelected = computed(() => accessSelectionCount(profile.value, "material"));
const skillSelected = computed(() => accessSelectionCount(profile.value, "skill"));
const materialAll = computed(() => isAllAccessSelected(profile.value, "material"));
const skillAll = computed(() => isAllAccessSelected(profile.value, "skill"));
const saveReason = computed(() =>
  saveBlockReasonAll(
    drafts.value,
    stageDraft.value,
    settings.value,
    activeType.value,
    profile.value,
    stageIds.value
  )
);
const canSave = computed(() => saveReason.value === "");
const disabled = computed(() => loading.value || saving.value);
const dirty = computed(() => hasUnsavedEdits(drafts.value, stageDraft.value, settings.value));

function typeIsDirty(type: WorkspaceAgentType): boolean {
  return isTypeDirty(drafts.value, stageDraft.value, settings.value, type);
}

function setDraft(next: WorkspaceAgentProfileSettings): void {
  drafts.value = { ...drafts.value, [activeType.value]: next };
}

function selectType(type: WorkspaceAgentType): void {
  activeType.value = type;
}

function onPromptInput(event: Event): void {
  const value = (event.target as HTMLTextAreaElement).value;
  setDraft(patchPrompt(profile.value, value));
}

function onShortcutInput(index: number, event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  setDraft(patchShortcut(profile.value, index, value));
}

function onAccessChange(
  scope: ReadAccessScope,
  id: WorkspaceMaterialKind | WorkspaceSkillKind,
  event: Event
): void {
  const checked = (event.target as HTMLInputElement).checked;
  setDraft(toggleReadAccess(profile.value, scope, id, checked));
}

function onToggleAllAccess(scope: ReadAccessScope): void {
  if (disabled.value) return;
  const allSelected = isAllAccessSelected(profile.value, scope);
  setDraft(setAllAccess(profile.value, scope, !allSelected));
}

function onStageChange(id: WorkspacePlotStageId, event: Event): void {
  const input = event.target as HTMLInputElement;
  const next = togglePlotStage(stageIds.value, id, input.checked);
  if (!next) {
    input.checked = true;
    toast("至少要保留一个剧情默认阶段。", "warning");
    return;
  }
  stageDraft.value = next;
}

function reset(): void {
  if (disabled.value) return;
  setDraft(resetDraftFor(activeType.value));
  if (activeType.value === "short") {
    stageDraft.value = [...WORKSPACE_DEFAULT_PLOT_STAGE_IDS];
  }
  toast("已恢复出厂默认，点击「保存设置」后生效。");
}

function discard(): void {
  if (disabled.value || !dirty.value) return;
  drafts.value = {};
  stageDraft.value = undefined;
  toast("已放弃未保存的修改。");
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const snapshot = await window.mochen.workspaceAgentPromptsGet();
    settings.value = snapshot.settings;
    workspace.adopt(snapshot.settings);
    persisted.value = snapshot.persisted;
    activeType.value = snapshot.settings.activeType;
    drafts.value = {};
    stageDraft.value = undefined;
  } catch {
    toast("加载主智能体设置失败。", "error");
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!canSave.value || disabled.value || !settings.value) return;
  saving.value = true;
  try {
    const next = buildSaveSettings(
      settings.value,
      activeType.value,
      profile.value,
      stageIds.value,
      drafts.value
    );
    await window.mochen.workspaceAgentPromptsSave(next);
    settings.value = next;
    workspace.adopt(next);
    persisted.value = true;
    drafts.value = {};
    stageDraft.value = undefined;
    toast("智能体设置已保存，下一轮生效。", "success");
  } catch {
    toast("保存主智能体设置失败。", "error");
  } finally {
    saving.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
  event.preventDefault();
  void save();
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  void load();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <div class="creation-space">
    <header class="creation-hero">
      <span class="creation-hero-icon" aria-hidden="true">
        <AppIcon name="pen" :size="18" />
      </span>
      <div class="creation-hero-text">
        <h2 class="creation-title">智能体设置</h2>
        <p class="creation-lead">配置主智能体提示词、欢迎快捷按钮，以及素材库和技能库读取范围。</p>
      </div>
      <span class="creation-hero-hint">Ctrl / ⌘ + S 保存</span>
    </header>

    <div class="creation-tabs" role="tablist" aria-label="作品类型">
      <button
        v-for="tab in tabs"
        :key="tab.type"
        class="creation-tab"
        :class="{ 'is-active': activeType === tab.type }"
        type="button"
        role="tab"
        :aria-selected="activeType === tab.type"
        :disabled="disabled"
        @click="selectType(tab.type)"
      >
        <span>{{ tab.label }}</span>
        <span
          v-if="typeIsDirty(tab.type)"
          class="creation-tab-dot"
          title="有未保存的修改"
          aria-label="有未保存的修改"
        />
      </button>
    </div>

    <section class="creation-profile" :aria-busy="loading">
      <header class="creation-profile-head">
        <span class="creation-profile-eyebrow">{{ meta.eyebrow }}</span>
        <h3 class="creation-profile-name">{{ meta.label }}</h3>
        <p class="creation-profile-desc">{{ meta.description }}</p>
      </header>

      <section class="settings-card creation-card">
        <div class="creation-card-head">
          <div class="creation-card-title">
            <span class="creation-card-index" aria-hidden="true">01</span>
            <div>
              <h4>系统提示词</h4>
              <p>作品、当前阶段和工具边界会在每轮运行时自动补充。</p>
            </div>
          </div>
          <span
            class="creation-count"
            :class="{
              'is-empty': countState.tone === 'empty',
              'is-over': countState.tone === 'over'
            }"
          >
            {{ countState.label }}
          </span>
        </div>
        <textarea
          class="creation-prompt-input"
          :class="{ 'is-invalid': countState.tone === 'over' }"
          :value="profile.systemPrompt"
          :disabled="disabled"
          spellcheck="false"
          aria-label="系统提示词"
          placeholder="写下这个类型的创作人设、工作方式与交付口径…"
          @input="onPromptInput"
        />
      </section>

      <section class="settings-card creation-card">
        <div class="creation-card-head">
          <div class="creation-card-title">
            <span class="creation-card-index" aria-hidden="true">02</span>
            <div>
              <h4>欢迎快捷按钮</h4>
              <p>空对话欢迎区显示的三个快捷提问。</p>
            </div>
          </div>
        </div>
        <div class="creation-shortcuts">
          <label
            v-for="(shortcut, index) in profile.welcomeShortcuts"
            :key="index"
            class="creation-shortcut-row"
          >
            <span class="creation-shortcut-index" aria-hidden="true">{{ index + 1 }}</span>
            <input
              :value="shortcut"
              type="text"
              :maxlength="shortcutMax"
              :disabled="disabled"
              :aria-label="`欢迎快捷按钮 ${index + 1}`"
              placeholder="输入一句快捷提问"
              @input="onShortcutInput(index, $event)"
            />
          </label>
        </div>
      </section>

      <section class="settings-card creation-card">
        <div class="creation-card-head">
          <div class="creation-card-title">
            <span class="creation-card-index" aria-hidden="true">03</span>
            <div>
              <h4>读取范围</h4>
              <p>未勾选的类别 AI 读不到、也不会装进上下文；素材分类在素材库里选。</p>
            </div>
          </div>
        </div>
        <fieldset class="creation-access-group" aria-label="素材库读取范围">
          <div class="creation-access-head">
            <span class="creation-access-title">素材库</span>
            <span class="creation-access-meta"
              >{{ materialSelected }}/{{ totals.material }} 已选</span
            >
            <button
              type="button"
              class="creation-access-toggle"
              :disabled="disabled"
              @click="onToggleAllAccess('material')"
            >
              {{ materialAll ? "清空" : "全选" }}
            </button>
          </div>
          <div class="creation-option-grid">
            <label v-for="option in materialOptions" :key="option.id" class="creation-option">
              <input
                type="checkbox"
                :checked="profile.readAccess.material.includes(option.id)"
                :disabled="disabled"
                @change="onAccessChange('material', option.id, $event)"
              />
              <span>
                <strong>{{ option.label }}</strong>
                <small>{{ option.description }}</small>
              </span>
            </label>
          </div>
        </fieldset>
        <fieldset class="creation-access-group" aria-label="技能库读取范围">
          <div class="creation-access-head">
            <span class="creation-access-title">技能库</span>
            <span class="creation-access-meta">{{ skillSelected }}/{{ totals.skill }} 已选</span>
            <button
              type="button"
              class="creation-access-toggle"
              :disabled="disabled"
              @click="onToggleAllAccess('skill')"
            >
              {{ skillAll ? "清空" : "全选" }}
            </button>
          </div>
          <div class="creation-option-grid">
            <label v-for="option in skillOptions" :key="option.id" class="creation-option">
              <input
                type="checkbox"
                :checked="profile.readAccess.skill.includes(option.id)"
                :disabled="disabled"
                @change="onAccessChange('skill', option.id, $event)"
              />
              <span>
                <strong>{{ option.label }}</strong>
                <small>{{ option.description }}</small>
              </span>
            </label>
          </div>
        </fieldset>
      </section>

      <section v-if="activeType === 'short'" class="settings-card creation-card">
        <div class="creation-card-head">
          <div class="creation-card-title">
            <span class="creation-card-index" aria-hidden="true">04</span>
            <div>
              <h4>剧情默认阶段配置</h4>
              <p>设置下一本新建短篇默认创建并打开的剧情阶段。</p>
            </div>
          </div>
          <span class="creation-count">{{ stageSummary }}</span>
        </div>
        <div class="creation-stage-list">
          <label v-for="stage in stageOptions" :key="stage.id" class="creation-stage-row">
            <span class="creation-stage-copy">
              <strong>{{ stage.title }}</strong>
              <small>{{ stage.description }}</small>
            </span>
            <span class="creation-switch">
              <input
                type="checkbox"
                role="switch"
                :aria-label="`${stage.title}默认创建`"
                :checked="stage.enabled"
                :disabled="disabled || stage.locked"
                @change="onStageChange(stage.id, $event)"
              />
            </span>
          </label>
        </div>
      </section>

      <footer class="creation-actions">
        <p v-if="saveReason" class="creation-status creation-error" role="alert">
          {{ saveReason }}
        </p>
        <p v-else-if="dirty" class="creation-status creation-dirty">有未保存的改动</p>
        <p v-else-if="persisted" class="creation-status creation-saved">已保存 · 下一轮生效</p>
        <p v-else class="creation-status creation-saved">当前为内置默认</p>
        <div class="creation-action-buttons">
          <button type="button" class="creation-secondary" :disabled="disabled" @click="reset">
            恢复默认
          </button>
          <button
            type="button"
            class="creation-secondary creation-discard"
            :disabled="disabled || !dirty"
            @click="discard"
          >
            放弃修改
          </button>
          <button
            type="button"
            class="creation-save"
            :disabled="!canSave || disabled"
            @click="save"
          >
            {{ saving ? "保存中…" : "保存设置" }}
          </button>
        </div>
      </footer>
    </section>
  </div>
</template>

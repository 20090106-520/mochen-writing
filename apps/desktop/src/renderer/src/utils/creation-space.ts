/**
 * 创作空间面板的判定与文案层（2026-12-17，对齐 deepwrite v1.8.6 的完整面板）。
 * 组件不进类型程序也不进单测，把字数统计 / 脏判定 / 保存可用性写进模板就等于没有覆盖。
 * 这里只做纯函数：.vue 只渲染与派发。
 */
import {
  WORKSPACE_AGENT_PROMPT_MAX,
  WORKSPACE_AGENT_SHORTCUT_MAX,
  WORKSPACE_AGENT_TYPES,
  WORKSPACE_AGENT_TYPE_LABELS,
  WORKSPACE_DEFAULT_PLOT_STAGE_IDS,
  WORKSPACE_MATERIAL_KINDS,
  WORKSPACE_PLOT_STAGES,
  WORKSPACE_PLOT_STAGE_IDS,
  WORKSPACE_SKILL_KINDS,
  createDefaultWorkspaceAgentProfile,
  workspaceProfileOf,
  type WorkspaceAgentProfileSettings,
  type WorkspaceAgentPrompts,
  type WorkspaceAgentType,
  type WorkspaceMaterialKind,
  type WorkspacePlotStageId,
  type WorkspaceSkillKind
} from "@mochen/contracts";

/** 某类型档案的草稿表：没动过的类型不落稿，切页签不会冲掉已改内容。 */
export type ProfileDrafts = Partial<Record<WorkspaceAgentType, WorkspaceAgentProfileSettings>>;

export type ReadAccessScope = "material" | "skill";

export interface CreationTab {
  type: WorkspaceAgentType;
  label: string;
}

export interface PlotStageOption {
  id: WorkspacePlotStageId;
  title: string;
  description: string;
  enabled: boolean;
  locked: boolean;
}

/** 标签顺序对齐 deepwrite 截图：短篇 / 剧本 / 长篇 / 学术写作 / 剧本杀。 */
export function creationTabs(): CreationTab[] {
  return WORKSPACE_AGENT_TYPES.map((type) => ({
    type,
    label: WORKSPACE_AGENT_TYPE_LABELS[type]
  }));
}

/** 深拷贝一份档案：草稿不许改到 settings / 出厂默认对象上。 */
export function cloneProfile(
  profile: WorkspaceAgentProfileSettings
): WorkspaceAgentProfileSettings {
  return {
    systemPrompt: profile.systemPrompt,
    welcomeShortcuts: [
      profile.welcomeShortcuts[0],
      profile.welcomeShortcuts[1],
      profile.welcomeShortcuts[2]
    ],
    readAccess: {
      material: [...profile.readAccess.material],
      skill: [...profile.readAccess.skill]
    }
  };
}

/** 当前显示的档案：草稿优先，没草稿就用落盘/内置的那份（返回新对象）。 */
export function activeProfile(
  drafts: ProfileDrafts,
  settings: WorkspaceAgentPrompts | undefined,
  type: WorkspaceAgentType
): WorkspaceAgentProfileSettings {
  return drafts[type] ?? cloneProfile(workspaceProfileOf(settings, type));
}

/** 编辑框右上角的字符数：`N 字符`（deepwrite 原版口径）。 */
export function promptCountLabel(text: string): string {
  return `${text.length} 字符`;
}

export interface PromptCountState {
  label: string;
  tone: "ok" | "empty" | "over";
}

/** 字符数的状态档：空 / 超上限 / 正常，供计数徽标着色。 */
export function promptCountState(text: string): PromptCountState {
  const label = promptCountLabel(text);
  if (text.trim().length === 0) return { label, tone: "empty" };
  if (text.length > WORKSPACE_AGENT_PROMPT_MAX) return { label, tone: "over" };
  return { label, tone: "ok" };
}

/** 至少保留一个剧情默认阶段时的当前阶段表；未落盘时退回出厂默认。 */
export function defaultStageIdsOf(
  settings: WorkspaceAgentPrompts | undefined
): readonly WorkspacePlotStageId[] {
  return settings?.defaultPlotStageIds ?? WORKSPACE_DEFAULT_PLOT_STAGE_IDS;
}

/** 默认剧情阶段的开关视图：只勾了一个时，那一个锁住不让取消。 */
export function plotStageOptions(ids: readonly WorkspacePlotStageId[]): PlotStageOption[] {
  const selected = new Set(ids);
  return WORKSPACE_PLOT_STAGES.map((stage) => {
    const enabled = selected.has(stage.id);
    return {
      ...stage,
      enabled,
      locked: enabled && selected.size === 1
    };
  });
}

/**
 * 拨一个阶段开关：返回新列表（按内置顺序归一），
 * 若这次会关掉最后一个 ⇒ 返回 null，由调用方提示「至少保留一个」。
 */
export function togglePlotStage(
  ids: readonly WorkspacePlotStageId[],
  id: WorkspacePlotStageId,
  enabled: boolean
): WorkspacePlotStageId[] | null {
  const next = new Set(ids);
  if (enabled) next.add(id);
  else next.delete(id);
  if (next.size === 0) return null;
  return WORKSPACE_PLOT_STAGE_IDS.filter((stageId) => next.has(stageId));
}

/** 改系统提示词：返回新档案。 */
export function patchPrompt(
  profile: WorkspaceAgentProfileSettings,
  value: string
): WorkspaceAgentProfileSettings {
  return { ...profile, systemPrompt: value };
}

/** 改第 index 个欢迎快捷按钮：返回新档案。 */
export function patchShortcut(
  profile: WorkspaceAgentProfileSettings,
  index: number,
  value: string
): WorkspaceAgentProfileSettings {
  if (index < 0 || index > 2) return profile;
  const shortcuts: [string, string, string] = [
    profile.welcomeShortcuts[0],
    profile.welcomeShortcuts[1],
    profile.welcomeShortcuts[2]
  ];
  shortcuts[index] = value;
  return { ...profile, welcomeShortcuts: shortcuts };
}

/** 勾/取消素材库或技能库的读取范围：返回值按内置类别顺序归一。 */
export function toggleReadAccess(
  profile: WorkspaceAgentProfileSettings,
  scope: ReadAccessScope,
  id: WorkspaceMaterialKind | WorkspaceSkillKind,
  checked: boolean
): WorkspaceAgentProfileSettings {
  const current = new Set<string>(profile.readAccess[scope]);
  if (checked) current.add(id);
  else current.delete(id);
  if (scope === "material") {
    return {
      ...profile,
      readAccess: {
        ...profile.readAccess,
        material: WORKSPACE_MATERIAL_KINDS.filter((kind) => current.has(kind))
      }
    };
  }
  return {
    ...profile,
    readAccess: {
      ...profile.readAccess,
      skill: WORKSPACE_SKILL_KINDS.filter((kind) => current.has(kind))
    }
  };
}

/**
 * 当前能不能保存：提示词非空且不超上限、三个快捷按钮都非空且不超长、
 * 剧情默认阶段至少一个。
 */
export function saveBlockReason(
  profile: WorkspaceAgentProfileSettings,
  defaultPlotStageIds: readonly WorkspacePlotStageId[]
): string {
  const prompt = profile.systemPrompt;
  if (prompt.trim().length === 0) return "系统提示词不能为空";
  if (prompt.length > WORKSPACE_AGENT_PROMPT_MAX)
    return `系统提示词不能超过 ${WORKSPACE_AGENT_PROMPT_MAX} 字符`;
  if (profile.welcomeShortcuts.length !== 3) return "欢迎快捷按钮需要三条";
  for (let index = 0; index < 3; index += 1) {
    const value = (profile.welcomeShortcuts[index] ?? "").trim();
    if (value.length === 0) return `欢迎快捷按钮 ${index + 1} 不能为空`;
    if (value.length > WORKSPACE_AGENT_SHORTCUT_MAX)
      return `欢迎快捷按钮 ${index + 1} 不能超过 ${WORKSPACE_AGENT_SHORTCUT_MAX} 字符`;
  }
  if (defaultPlotStageIds.length === 0) return "剧情默认阶段至少保留一个";
  return "";
}

export function canSaveProfile(
  profile: WorkspaceAgentProfileSettings,
  defaultPlotStageIds: readonly WorkspacePlotStageId[]
): boolean {
  return saveBlockReason(profile, defaultPlotStageIds) === "";
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameProfile(a: WorkspaceAgentProfileSettings, b: WorkspaceAgentProfileSettings): boolean {
  return (
    a.systemPrompt === b.systemPrompt &&
    sameStrings(a.welcomeShortcuts, b.welcomeShortcuts) &&
    sameStrings(a.readAccess.material, b.readAccess.material) &&
    sameStrings(a.readAccess.skill, b.readAccess.skill)
  );
}

/** 某一类自己有没有未保存的草稿（页签上的脏点；短篇把默认阶段也算进来）。 */
export function isTypeDirty(
  drafts: ProfileDrafts,
  stageDraft: readonly WorkspacePlotStageId[] | undefined,
  settings: WorkspaceAgentPrompts | undefined,
  type: WorkspaceAgentType
): boolean {
  if (!settings) return false;
  const draft = drafts[type];
  if (draft !== undefined && !sameProfile(draft, workspaceProfileOf(settings, type))) return true;
  if (type !== "short" || stageDraft === undefined) return false;
  return !sameStrings(stageDraft, settings.defaultPlotStageIds);
}

/** 有没有未保存的改动：任一类档案草稿与落盘不同，或默认阶段草稿与落盘不同。 */
export function hasUnsavedEdits(
  drafts: ProfileDrafts,
  stageDraft: readonly WorkspacePlotStageId[] | undefined,
  settings: WorkspaceAgentPrompts | undefined
): boolean {
  if (!settings) return false;
  return WORKSPACE_AGENT_TYPES.some((type) => isTypeDirty(drafts, stageDraft, settings, type));
}

/** 素材库 / 技能库各有多少个类别（模板里不做算术）。 */
export function accessTotals(): { material: number; skill: number } {
  return { material: WORKSPACE_MATERIAL_KINDS.length, skill: WORKSPACE_SKILL_KINDS.length };
}

/** 某一库当前勾了几个类别。 */
export function accessSelectionCount(
  profile: WorkspaceAgentProfileSettings,
  scope: ReadAccessScope
): number {
  return profile.readAccess[scope].length;
}

/** 某一库是否已全选。 */
export function isAllAccessSelected(
  profile: WorkspaceAgentProfileSettings,
  scope: ReadAccessScope
): boolean {
  if (scope === "material") {
    return WORKSPACE_MATERIAL_KINDS.every((kind) => profile.readAccess.material.includes(kind));
  }
  return WORKSPACE_SKILL_KINDS.every((kind) => profile.readAccess.skill.includes(kind));
}

/** 整库全选 / 清空：返回按内置类别顺序归一的新档案。 */
export function setAllAccess(
  profile: WorkspaceAgentProfileSettings,
  scope: ReadAccessScope,
  selected: boolean
): WorkspaceAgentProfileSettings {
  if (scope === "material") {
    return {
      ...profile,
      readAccess: {
        ...profile.readAccess,
        material: selected ? [...WORKSPACE_MATERIAL_KINDS] : []
      }
    };
  }
  return {
    ...profile,
    readAccess: {
      ...profile.readAccess,
      skill: selected ? [...WORKSPACE_SKILL_KINDS] : []
    }
  };
}

/** 剧情默认阶段卡的计数摘要：`已启用 N / M`。 */
export function plotStageSummary(ids: readonly WorkspacePlotStageId[]): string {
  return `已启用 ${ids.length} / ${WORKSPACE_PLOT_STAGE_IDS.length}`;
}

/** 恢复默认的那一份：当前类型退出厂档案（短篇同时把默认阶段退回出厂）。 */
export function resetDraftFor(type: WorkspaceAgentType): WorkspaceAgentProfileSettings {
  return createDefaultWorkspaceAgentProfile(type);
}

function trimProfile(profile: WorkspaceAgentProfileSettings): WorkspaceAgentProfileSettings {
  return {
    systemPrompt: profile.systemPrompt,
    welcomeShortcuts: [
      (profile.welcomeShortcuts[0] ?? "").trim(),
      (profile.welcomeShortcuts[1] ?? "").trim(),
      (profile.welcomeShortcuts[2] ?? "").trim()
    ],
    readAccess: {
      material: [...profile.readAccess.material],
      skill: [...profile.readAccess.skill]
    }
  };
}

/**
 * 保存前的整份校验：除了当前类型，其它类型的未保存草稿也一起验；
 * 有问题时把类型名带出来，免得切走页签后保存被无声挡下或把坏草稿写进去。
 */
export function saveBlockReasonAll(
  drafts: ProfileDrafts,
  stageDraft: readonly WorkspacePlotStageId[] | undefined,
  settings: WorkspaceAgentPrompts | undefined,
  activeType: WorkspaceAgentType,
  activeProfileValue: WorkspaceAgentProfileSettings,
  activeStages: readonly WorkspacePlotStageId[]
): string {
  const stageIds = stageDraft ?? defaultStageIdsOf(settings);
  const activeReason = saveBlockReason(
    activeProfileValue,
    activeType === "short" ? activeStages : stageIds
  );
  if (activeReason) return activeReason;
  for (const type of WORKSPACE_AGENT_TYPES) {
    if (type === activeType) continue;
    const draft = drafts[type];
    if (!draft) continue;
    const reason = saveBlockReason(draft, stageIds);
    if (reason) return `${WORKSPACE_AGENT_TYPE_LABELS[type]}：${reason}`;
  }
  return "";
}

/**
 * 把当前类型档案、其它类型的未保存草稿和默认阶段拼回整份配置：快捷按钮去首尾空白。
 * 有草稿的类型一并落盘，不因为只停在当前页签就把它们的修改丢掉。
 */
export function buildSaveSettings(
  settings: WorkspaceAgentPrompts,
  activeType: WorkspaceAgentType,
  profile: WorkspaceAgentProfileSettings,
  defaultPlotStageIds: readonly WorkspacePlotStageId[],
  drafts: ProfileDrafts = {}
): WorkspaceAgentPrompts {
  const trimmed = trimProfile(profile);
  // 逐类克隆成纯对象：settings 来自 Vue 响应式 ref，Proxy 直接过 IPC 会被 structured clone 拒掉
  // （「保存主智能体设置失败」的根因就是那层代理）。
  const profiles = {} as Record<WorkspaceAgentType, WorkspaceAgentProfileSettings>;
  for (const type of WORKSPACE_AGENT_TYPES) {
    if (type === activeType) profiles[type] = trimmed;
    else if (drafts[type]) profiles[type] = trimProfile(drafts[type]!);
    else profiles[type] = cloneProfile(workspaceProfileOf(settings, type));
  }
  return {
    version: settings.version,
    activeType,
    profiles,
    defaultPlotStageIds: [...defaultPlotStageIds]
  };
}

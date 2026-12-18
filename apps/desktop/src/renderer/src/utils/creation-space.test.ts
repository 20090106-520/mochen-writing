import { describe, expect, it } from "vitest";
import {
  WORKSPACE_AGENT_PROMPT_MAX,
  WORKSPACE_AGENT_SHORTCUT_MAX,
  WORKSPACE_DEFAULT_PLOT_STAGE_IDS,
  WORKSPACE_MATERIAL_KINDS,
  WORKSPACE_PLOT_STAGE_IDS,
  WORKSPACE_SKILL_KINDS,
  createDefaultWorkspaceAgentPrompts,
  type WorkspaceAgentProfileSettings
} from "@mochen/contracts";
import {
  accessSelectionCount,
  accessTotals,
  activeProfile,
  buildSaveSettings,
  canSaveProfile,
  creationTabs,
  defaultStageIdsOf,
  hasUnsavedEdits,
  isAllAccessSelected,
  isTypeDirty,
  patchPrompt,
  patchShortcut,
  plotStageOptions,
  plotStageSummary,
  promptCountLabel,
  promptCountState,
  resetDraftFor,
  saveBlockReason,
  saveBlockReasonAll,
  setAllAccess,
  togglePlotStage,
  toggleReadAccess
} from "./creation-space";

const baseSettings = () => createDefaultWorkspaceAgentPrompts();

describe("creationTabs", () => {
  it("五类齐全，顺序对齐 deepwrite（短篇/剧本/长篇/学术写作/剧本杀）", () => {
    expect(creationTabs().map((t) => t.type)).toEqual([
      "short",
      "script",
      "long",
      "academic",
      "mystery"
    ]);
    expect(creationTabs().map((t) => t.label)).toEqual([
      "短篇",
      "剧本",
      "长篇",
      "学术写作",
      "剧本杀"
    ]);
  });
});

describe("activeProfile", () => {
  it("草稿优先，没草稿按类型取落盘/内置档案", () => {
    const settings = baseSettings();
    expect(activeProfile({}, settings, "short").systemPrompt).toBe(
      settings.profiles.short.systemPrompt
    );
    const draft = { ...settings.profiles.short, systemPrompt: "草稿" };
    expect(activeProfile({ short: draft }, settings, "short").systemPrompt).toBe("草稿");
    expect(activeProfile({}, undefined, "long").systemPrompt).toContain("长篇");
  });

  it("返回的档案是独立副本：改它碰不到落盘的 settings", () => {
    const settings = baseSettings();
    const profile = activeProfile({}, settings, "short");
    profile.welcomeShortcuts[0] = "改掉";
    profile.readAccess.material.pop();
    expect(settings.profiles.short.welcomeShortcuts[0]).not.toBe("改掉");
    expect(settings.profiles.short.readAccess.material).toEqual([...WORKSPACE_MATERIAL_KINDS]);
  });
});

describe("promptCountLabel", () => {
  it("deepwrite 口径：`N 字符`", () => {
    expect(promptCountLabel("你好")).toBe("2 字符");
  });

  it("promptCountState 给出空 / 超限 / 正常三档，标签仍沿用 `N 字符`", () => {
    expect(promptCountState("   ").tone).toBe("empty");
    expect(promptCountState("   ").label).toBe("3 字符");
    expect(promptCountState("字".repeat(WORKSPACE_AGENT_PROMPT_MAX + 1)).tone).toBe("over");
    const ok = promptCountState("你好");
    expect(ok).toEqual({ label: "2 字符", tone: "ok" });
  });
});

describe("本仓化增强：类型脏点 / 读取范围整库操作 / 跨类型保存", () => {
  it("isTypeDirty 只标有草稿的类型；短篇的默认阶段改动也只算短篇脏", () => {
    const settings = baseSettings();
    const drafts = {
      short: patchPrompt(activeProfile({}, settings, "short"), "改了短篇")
    };
    expect(isTypeDirty(drafts, undefined, settings, "short")).toBe(true);
    expect(isTypeDirty(drafts, undefined, settings, "script")).toBe(false);
    expect(isTypeDirty({}, ["plot_design"], settings, "short")).toBe(true);
    expect(isTypeDirty({}, ["plot_design"], settings, "script")).toBe(false);
    expect(isTypeDirty(drafts, undefined, undefined, "short")).toBe(false);
  });

  it("读取范围计数与整库全选/清空按内置类别顺序归一", () => {
    const profile = resetDraftFor("short");
    const totals = accessTotals();
    expect(totals).toEqual({
      material: WORKSPACE_MATERIAL_KINDS.length,
      skill: WORKSPACE_SKILL_KINDS.length
    });
    expect(accessSelectionCount(profile, "material")).toBe(totals.material);
    expect(isAllAccessSelected(profile, "material")).toBe(true);
    expect(isAllAccessSelected(profile, "skill")).toBe(true);

    const cleared = setAllAccess(profile, "material", false);
    expect(cleared.readAccess.material).toEqual([]);
    expect(accessSelectionCount(cleared, "material")).toBe(0);
    expect(isAllAccessSelected(cleared, "material")).toBe(false);
    expect(cleared.readAccess.skill).toEqual(profile.readAccess.skill);

    const filled = setAllAccess(cleared, "material", true);
    expect(filled.readAccess.material).toEqual([...WORKSPACE_MATERIAL_KINDS]);

    const skillOff = setAllAccess(profile, "skill", false);
    expect(skillOff.readAccess.skill).toEqual([]);
    expect(isAllAccessSelected(skillOff, "skill")).toBe(false);
    expect(isAllAccessSelected(setAllAccess(skillOff, "skill", true), "skill")).toBe(true);
  });

  it("plotStageSummary 显示已启用数量 / 总数", () => {
    expect(plotStageSummary(WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe(
      `已启用 ${WORKSPACE_DEFAULT_PLOT_STAGE_IDS.length} / ${WORKSPACE_PLOT_STAGE_IDS.length}`
    );
    expect(plotStageSummary(["worldbuilding"])).toBe(
      `已启用 1 / ${WORKSPACE_PLOT_STAGE_IDS.length}`
    );
  });

  it("跨类型脏草稿不过关时 saveBlockReasonAll 带类型名挡下", () => {
    const settings = baseSettings();
    const active = activeProfile({}, settings, "short");
    const blankScript = patchPrompt(activeProfile({}, settings, "script"), "   ");
    const reason = saveBlockReasonAll(
      { script: blankScript },
      undefined,
      settings,
      "short",
      active,
      settings.defaultPlotStageIds
    );
    expect(reason).toBe("剧本：系统提示词不能为空");
    expect(
      saveBlockReasonAll({}, undefined, settings, "short", active, settings.defaultPlotStageIds)
    ).toBe("");
  });

  it("buildSaveSettings 把其它类型的未保存草稿一并落盘（去首尾空白），不丢修改", () => {
    const settings = baseSettings();
    const scriptDraft = patchShortcut(
      patchPrompt(activeProfile({}, settings, "script"), "剧本草稿"),
      0,
      "  去空白  "
    );
    const next = buildSaveSettings(
      settings,
      "short",
      activeProfile({}, settings, "short"),
      settings.defaultPlotStageIds,
      { script: scriptDraft }
    );
    expect(next.profiles.script.systemPrompt).toBe("剧本草稿");
    expect(next.profiles.script.welcomeShortcuts[0]).toBe("去空白");
    expect(next.profiles.long).toEqual(settings.profiles.long);
  });
});

describe("截图下方四块（欢迎快捷按钮 / 读取范围 / 默认阶段 / 操作）", () => {
  it("改提示词与快捷按钮都返回新档案，不动原件", () => {
    const profile = resetDraftFor("short");
    const nextPrompt = patchPrompt(profile, "新人设");
    const nextShortcut = patchShortcut(profile, 1, "新按钮");
    expect(nextPrompt.systemPrompt).toBe("新人设");
    expect(profile.systemPrompt).not.toBe("新人设");
    expect(nextShortcut.welcomeShortcuts[1]).toBe("新按钮");
    expect(nextShortcut.welcomeShortcuts[0]).toBe(profile.welcomeShortcuts[0]);
    expect(profile.welcomeShortcuts[1]).not.toBe("新按钮");
  });

  it("读取范围可取消/勾回，并按内置类别顺序归一", () => {
    const profile = resetDraftFor("short");
    const off = toggleReadAccess(profile, "material", "plot", false);
    expect(off.readAccess.material).not.toContain("plot");
    expect(off.readAccess.material).toEqual(
      WORKSPACE_MATERIAL_KINDS.filter((kind) => kind !== "plot")
    );
    const back = toggleReadAccess(off, "material", "plot", true);
    expect(back.readAccess.material).toEqual([...WORKSPACE_MATERIAL_KINDS]);
    const skillOff = toggleReadAccess(profile, "skill", "style", false);
    expect(skillOff.readAccess.skill).toEqual(
      WORKSPACE_SKILL_KINDS.filter((kind) => kind !== "style")
    );
  });

  it("默认阶段：只勾一个时那一个锁住；取消最后一个被拒（null）", () => {
    const options = plotStageOptions(WORKSPACE_DEFAULT_PLOT_STAGE_IDS);
    expect(options).toHaveLength(WORKSPACE_PLOT_STAGE_IDS.length);
    expect(options.filter((o) => o.enabled).map((o) => o.id)).toEqual([
      ...WORKSPACE_DEFAULT_PLOT_STAGE_IDS
    ]);
    expect(options.every((o) => o.locked)).toBe(false);

    const onlyOne = plotStageOptions(["worldbuilding"]);
    const locked = onlyOne.find((o) => o.enabled)!;
    expect(locked.locked).toBe(true);
    expect(togglePlotStage(["worldbuilding"], "worldbuilding", false)).toBeNull();
  });

  it("默认阶段拨动返回按内置顺序归一的新列表", () => {
    const next = togglePlotStage(["plot_design"], "worldbuilding", true);
    expect(next).toEqual(["worldbuilding", "plot_design"]);
    expect(togglePlotStage(["worldbuilding", "plot_design"], "worldbuilding", false)).toEqual([
      "plot_design"
    ]);
  });
});

describe("saveBlockReason / canSaveProfile", () => {
  it("默认档案可保存，原因为空", () => {
    const profile = resetDraftFor("short");
    expect(canSaveProfile(profile, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe(true);
    expect(saveBlockReason(profile, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe("");
  });

  it("空白提示词不让存，给出原因", () => {
    const profile = patchPrompt(resetDraftFor("short"), "   \n ");
    expect(canSaveProfile(profile, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe(false);
    expect(saveBlockReason(profile, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe("系统提示词不能为空");
  });

  it("超上限提示词不让存，给出原因", () => {
    const profile = patchPrompt(
      resetDraftFor("short"),
      "字".repeat(WORKSPACE_AGENT_PROMPT_MAX + 1)
    );
    expect(canSaveProfile(profile, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe(false);
    expect(saveBlockReason(profile, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toContain(
      String(WORKSPACE_AGENT_PROMPT_MAX)
    );
  });

  it("快捷按钮为空 / 超长不让存，指出第几个", () => {
    const blank = patchShortcut(resetDraftFor("short"), 2, "  ");
    expect(saveBlockReason(blank, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toBe(
      "欢迎快捷按钮 3 不能为空"
    );
    const tooLong = patchShortcut(
      resetDraftFor("short"),
      0,
      "字".repeat(WORKSPACE_AGENT_SHORTCUT_MAX + 1)
    );
    expect(saveBlockReason(tooLong, WORKSPACE_DEFAULT_PLOT_STAGE_IDS)).toContain(
      String(WORKSPACE_AGENT_SHORTCUT_MAX)
    );
  });

  it("默认阶段为空不让存", () => {
    const profile = resetDraftFor("short");
    expect(saveBlockReason(profile, [])).toBe("剧情默认阶段至少保留一个");
  });
});

describe("hasUnsavedEdits", () => {
  it("档案草稿或阶段草稿与落盘不同即为脏；全一致则不脏", () => {
    const settings = baseSettings();
    expect(hasUnsavedEdits({}, undefined, settings)).toBe(false);
    expect(
      hasUnsavedEdits({ short: activeProfile({}, settings, "short") }, undefined, settings)
    ).toBe(false);
    expect(
      hasUnsavedEdits(
        { short: patchPrompt(activeProfile({}, settings, "short"), "改过的") },
        undefined,
        settings
      )
    ).toBe(true);
    expect(hasUnsavedEdits({}, [...settings.defaultPlotStageIds], settings)).toBe(false);
    expect(hasUnsavedEdits({}, ["plot_design"], settings)).toBe(true);
  });

  it("草稿里出现未知类型也不炸（忽略）", () => {
    const settings = baseSettings();
    const drafts = { nope: settings.profiles.short } as unknown as Parameters<
      typeof hasUnsavedEdits
    >[0];
    expect(hasUnsavedEdits(drafts, undefined, settings)).toBe(false);
  });
});

describe("buildSaveSettings / resetDraftFor / defaultStageIdsOf", () => {
  it("把当前类型档案与阶段拼回整份设置，快捷按钮去首尾空白", () => {
    const settings = baseSettings();
    const profile: WorkspaceAgentProfileSettings = patchShortcut(
      patchPrompt(activeProfile({}, settings, "script"), "剧本新人设"),
      0,
      "  去空白  "
    );
    const next = buildSaveSettings(settings, "script", profile, ["plot_design"]);
    expect(next.activeType).toBe("script");
    expect(next.profiles.script.systemPrompt).toBe("剧本新人设");
    expect(next.profiles.script.welcomeShortcuts[0]).toBe("去空白");
    expect(next.profiles.short).toEqual(settings.profiles.short);
    expect(next.defaultPlotStageIds).toEqual(["plot_design"]);
  });

  it("恢复默认返回出厂档案；未落盘时默认阶段走出厂值", () => {
    const settings = baseSettings();
    const changed = patchPrompt(activeProfile({}, settings, "long"), "改过");
    expect(resetDraftFor("long").systemPrompt).not.toBe(changed.systemPrompt);
    expect(defaultStageIdsOf(undefined)).toEqual(WORKSPACE_DEFAULT_PLOT_STAGE_IDS);
    expect(defaultStageIdsOf(settings)).toEqual([...WORKSPACE_DEFAULT_PLOT_STAGE_IDS]);
  });
});

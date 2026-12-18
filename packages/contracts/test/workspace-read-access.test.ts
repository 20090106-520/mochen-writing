import { describe, expect, it } from "vitest";
import {
  composeSkillMd,
  createDefaultWorkspaceReadAccess,
  workspaceBookStages,
  workspaceDocReadable,
  workspaceMaterialKindOf,
  workspaceSkillKindOf,
  workspaceSkillReadable
} from "@mochen/contracts";

describe("创作空间读取范围判定", () => {
  it("默认全选 ⇒ 所有素材与技能都放行（含没写分类的老素材）", () => {
    const access = createDefaultWorkspaceReadAccess();
    expect(workspaceDocReadable(access, { kind: "material" })).toBe(true);
    expect(workspaceDocReadable(access, { kind: "material", category: "character" })).toBe(true);
    expect(workspaceSkillReadable(access, {})).toBe(true);
    expect(workspaceSkillReadable(access, { category: "style" })).toBe(true);
  });

  it("素材按 frontmatter 分类过滤；没写 / 未知分类归「其他素材」", () => {
    const access = { material: ["character" as const], skill: [] };
    expect(workspaceDocReadable(access, { kind: "material", category: "character" })).toBe(true);
    expect(workspaceDocReadable(access, { kind: "material", category: "plot" })).toBe(false);
    expect(workspaceDocReadable(access, { kind: "material" })).toBe(false);
    expect(workspaceDocReadable(access, { kind: "material", category: "乱写" })).toBe(false);
    expect(workspaceMaterialKindOf("乱写")).toBe("other");
  });

  it("非素材文稿（章节 / 设定卡 / 大纲）不受素材读取范围管辖", () => {
    const access = { material: [], skill: [] };
    expect(workspaceDocReadable(access, { kind: "chapter" })).toBe(true);
    expect(workspaceDocReadable(access, { kind: "character" })).toBe(true);
    expect(workspaceDocReadable(access, { kind: "outline" })).toBe(true);
  });

  it("技能按 category 过滤；没写的一律归「其他技能」", () => {
    const access = { material: [], skill: ["plot" as const] };
    expect(workspaceSkillReadable(access, { category: "plot" })).toBe(true);
    expect(workspaceSkillReadable(access, { category: "style" })).toBe(false);
    expect(workspaceSkillReadable(access, {})).toBe(false);
    expect(workspaceSkillReadable(access, { category: "x" })).toBe(false);
    expect(workspaceSkillKindOf(undefined)).toBe("other");
  });
});

describe("剧情默认阶段 → 新书阶段表", () => {
  it("按出厂流程顺序生成 BookStage（id + 中文名）", () => {
    expect(workspaceBookStages(["outline", "plot_design"])).toEqual([
      { id: "plot_design", name: "剧情设计" },
      { id: "outline", name: "大纲" }
    ]);
  });

  it("默认三个阶段：剧情设计 / 导语设计 / 剧情细化", () => {
    expect(workspaceBookStages(["plot_design", "intro_design", "plot_refine"])).toEqual([
      { id: "plot_design", name: "剧情设计" },
      { id: "intro_design", name: "导语设计" },
      { id: "plot_refine", name: "剧情细化" }
    ]);
  });

  it("空表回空数组（调用方据此回退默认阶段）", () => {
    expect(workspaceBookStages([])).toEqual([]);
  });
});

describe("技能工坊 composeSkillMd：category 可选写入", () => {
  it("给了分类就落 category 行；不给保持原输出（无 category 行）", () => {
    const base = {
      displayName: "风物",
      description: "写场景",
      stages: [],
      appliesTo: [],
      body: "正文"
    };
    expect(composeSkillMd({ ...base, category: "style" })).toContain("category: style\n---");
    expect(composeSkillMd(base)).not.toContain("category:");
  });
});

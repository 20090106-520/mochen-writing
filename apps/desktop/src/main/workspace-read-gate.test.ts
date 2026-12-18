import { describe, expect, it } from "vitest";
import type { DocRef, SkillRef, WorkspaceAgentReadAccess } from "@mochen/contracts";
import {
  docReadBlockedOf,
  docReadableOf,
  gateSkillSources,
  isWorkspaceReadBlocked,
  workspaceReadGate
} from "./workspace-read-gate.js";

function skill(dirName: string, category?: string): SkillRef {
  return {
    id: `global:${dirName}`,
    source: "global",
    dirName,
    displayName: dirName,
    description: "",
    stages: [],
    appliesTo: [],
    ...(category === undefined ? {} : { category }),
    relPath: `${dirName}/SKILL.md`
  };
}

function doc(relPath: string, kind: DocRef["kind"], category?: string): DocRef {
  return {
    relPath,
    kind,
    title: relPath,
    ...(category === undefined ? {} : { category })
  };
}

const ALL: WorkspaceAgentReadAccess = {
  material: ["character", "gimmick", "plot", "draft", "other"],
  skill: ["general", "plot", "style", "other"]
};

describe("workspaceReadGate：技能按读取范围过滤与拒读", () => {
  const sources = {
    listSkills: async () => [skill("gen", "general"), skill("sty", "style"), skill("old")],
    readSkill: async (id: string) => ({ title: id, text: `正文 ${id}` }),
    listSkillFiles: async () => ["references/a.md"],
    readSkillFile: async (_id: string, relPath: string) => ({
      text: `文件 ${relPath}`,
      truncated: false
    })
  };

  it("listSkills 只留勾选分类的技能（未分类归「其他技能」）", async () => {
    const gate = gateSkillSources(sources, () => ALL);
    expect((await gate.listSkills()).map((ref) => ref.dirName)).toEqual(["gen", "sty", "old"]);
    const narrowed = gateSkillSources(sources, () => ({
      material: [],
      skill: ["general"]
    }));
    expect((await narrowed.listSkills()).map((ref) => ref.dirName)).toEqual(["gen"]);
  });

  it("被挡的技能：正文与附属文件都抛读取范围专用错误，理由里点明分类与去处", async () => {
    const gate = gateSkillSources(sources, () => ({ material: [], skill: ["general"] }));
    const error = await gate.readSkill("global:sty").catch((caught: unknown) => caught);
    expect(isWorkspaceReadBlocked(error)).toBe(true);
    const message = (error as Error).message;
    expect(message).toMatch(/文风技能.*读取范围/s);
    expect(message).toContain("设置 → 创作空间 → 读取范围");
    await expect(gate.readSkillFile("global:sty", "references/a.md")).rejects.toThrow(/文风技能/);
    // 清单只透传文件名（不含内容）：调用方 use_skill 拿到它之前正文已经过闸，不再多扫一遍技能库。
    expect(await gate.listSkillFiles("global:sty")).toEqual(["references/a.md"]);
  });

  it("没被挡的 / 清单里没有的 id：放行给源自己处理（读不到走既有那条路）", async () => {
    const gate = gateSkillSources(sources, () => ({ material: [], skill: ["general"] }));
    expect((await gate.readSkill("global:gen")).text).toBe("正文 global:gen");
    expect((await gate.readSkill("global:不存在")).text).toBe("正文 global:不存在");
  });

  it("放行的技能照常可读正文与附属文件", async () => {
    const gate = gateSkillSources(sources, () => ALL);
    expect((await gate.readSkill("global:sty")).text).toBe("正文 global:sty");
    expect(await gate.listSkillFiles("global:sty")).toEqual(["references/a.md"]);
    expect((await gate.readSkillFile("global:sty", "references/a.md")).text).toBe(
      "文件 references/a.md"
    );
  });

  it("缺省未写分类的技能按「其他技能」——只勾通用与文风时被挡", async () => {
    const gate = gateSkillSources(sources, () => ({ material: [], skill: ["general", "style"] }));
    await expect(gate.readSkill("global:old")).rejects.toThrow(/其他技能/);
  });
});

describe("workspaceReadGate：素材按读取范围过滤与直读拒绝", () => {
  const docs = [
    doc("materials/a.md", "material", "character"),
    doc("materials/b.md", "material"),
    doc("chapters/01.md", "chapter")
  ];

  it("docReadable：未勾选分类的素材为 false，非素材不受管", () => {
    const readable = docReadableOf(() => ({ material: ["character"], skill: [] }));
    expect(docs.map(readable)).toEqual([true, false, true]);
  });

  it("docReadBlocked：被挡素材给中文理由（含分类名与去处），其余 null", () => {
    const blocked = docReadBlockedOf(
      () => ({ material: ["character"], skill: [] }),
      () => docs
    );
    expect(blocked("materials/a.md")).toBeNull();
    expect(blocked("materials/b.md")).toContain("其他素材");
    expect(blocked("materials/b.md")).toContain("设置 → 创作空间 → 读取范围");
    expect(blocked("chapters/01.md")).toBeNull();
    expect(blocked("materials/不存在.md")).toBeNull();
  });

  it("workspaceReadGate 一口装配四件套：文稿判定 + 直读拒因 + 技能过滤与拒读", async () => {
    const gate = workspaceReadGate(
      {
        listSkills: async () => [skill("gen", "general"), skill("sty", "style")],
        readSkill: async (id) => ({ title: id, text: "正文" }),
        listSkillFiles: async () => [],
        readSkillFile: async () => ({ text: "", truncated: false })
      },
      { readAccess: () => ({ material: ["character"], skill: ["general"] }) },
      { current: () => ({ docs }) }
    );
    expect(gate.docReadable(docs[0]!)).toBe(true);
    expect(gate.docReadable(docs[1]!)).toBe(false);
    expect(gate.docReadBlocked("materials/b.md")).toContain("其他素材");
    expect((await gate.listSkills()).map((ref) => ref.dirName)).toEqual(["gen"]);
    await expect(gate.readSkill("global:sty")).rejects.toThrow(/文风技能/);
  });
});

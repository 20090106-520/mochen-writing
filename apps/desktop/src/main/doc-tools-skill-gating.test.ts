import { beforeEach, describe, expect, it } from "vitest";
import type { SkillRef, WorkspaceAgentReadAccess } from "@mochen/contracts";
import { createDocToolHost, type DocToolHostDeps } from "./doc-tools-host.js";
import { gateSkillSources } from "./workspace-read-gate.js";

/**
 * 技能停用是一道硬闸（P0-4）。
 *
 * 停用开关只在技能页上，但真正要紧的是模型那一侧：被停用的技能**既不该出现在清单里**，
 * 也**不该能显式读到正文**。技能 id 会长久留在会话历史里，模型照着旧 id 调 `use_skill`
 * 是常态；只挡清单不挡正文，停用就等于没关。
 */
let skillRefs: SkillRef[] = [];
let skillDisabledIds: string[] = [];
let skillReads: string[] = [];

beforeEach(() => {
  skillRefs = [];
  skillDisabledIds = [];
  skillReads = [];
});

function ref(id: string): SkillRef {
  const [source, dirName] = id.split(":") as ["global" | "book", string];
  return {
    id,
    source,
    dirName,
    displayName: id,
    description: "",
    stages: [],
    appliesTo: [],
    relPath: `skills/${dirName}/SKILL.md`
  };
}

function host(overrides: Partial<DocToolHostDeps> = {}) {
  return createDocToolHost({
    root: () => null,
    docs: () => [],
    context: () => ({ docRelPath: null, permissionMode: "read-only", workMode: "act" }),
    onProposal: () => {},
    newId: () => "p1",
    now: () => "2026-11-08T00:00:00.000Z",
    webSearch: async () => ({
      sourceId: "test",
      sourceLabel: "测试源",
      results: [],
      attempted: 0,
      skipped: [],
      deduped: 0
    }),
    webRead: async () => ({ title: "", url: "", text: "", truncated: false }),
    listSkills: async () => skillRefs,
    readSkill: async (id) => {
      skillReads.push(id);
      // 库里没有的 id 是**抛错**（真身是 fs 读不到 SKILL.md），不是返回 null——
      // 调用方靠 `.catch(() => null)` 收成「读不到」。「id 写错」那条路要靠它才有得测。
      if (!skillRefs.some((ref) => ref.id === id)) throw new Error(`ENOENT: ${id}/SKILL.md`);
      return { title: id, text: `技能正文：${id}` };
    },
    skillDisabled: (id) => skillDisabledIds.includes(id),
    ...overrides
  });
}

describe("技能停用是一道硬闸（P0-4）", () => {
  it("无参清单里不出现已停用的技能（模型看不见它）", async () => {
    skillRefs = [ref("global:rhythm"), ref("book:foreshadow")];
    skillDisabledIds = ["book:foreshadow"];
    const out = await host().call("use_skill", {});
    expect(out.ok, out.text).toBe(true);
    expect(out.text).toContain("global:rhythm");
    expect(out.text).not.toContain("book:foreshadow");
  });

  it("**显式读取**已停用的技能也拒绝，且一次正文都不读", async () => {
    skillRefs = [ref("book:foreshadow")];
    skillDisabledIds = ["book:foreshadow"];
    const out = await host().call("use_skill", { skill: "book:foreshadow" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("已停用");
    expect(skillReads).toEqual([]);
  });

  it("没停用的照常能读（闸不是一刀切）", async () => {
    skillRefs = [ref("global:rhythm")];
    const out = await host().call("use_skill", { skill: "global:rhythm" });
    expect(out.ok, out.text).toBe(true);
    expect(out.text).toContain("技能正文：global:rhythm");
    expect(skillReads).toEqual(["global:rhythm"]);
  });
});

/**
 * 无参清单的行形（2026-11-12）。
 *
 * 这一份清单原先写成 `- id · 名称：说明`，而系统提示里的技能清单是 `- 名称（id）：说明`——
 * 同一个东西两种形状，模型得学两遍。现在两处都走 `skillBriefLine`，格式只有一种，
 * description 也共用同一把 48 字的尺（几千字说明撑不满一条回执）。
 */
describe("use_skill 无参清单与系统提示同形", () => {
  it("行形是「名称（id）：说明」，不是「id · 名称：说明」", async () => {
    skillRefs = [{ ...ref("global:rhythm"), displayName: "节奏", description: "一章一节拍。" }];
    const out = await host().call("use_skill", {});
    expect(out.text).toContain("- 节奏（global:rhythm）：一章一节拍。");
    expect(out.text).not.toContain("·");
  });

  it("description 与索引同尺：超长也截到一个能读的长度", async () => {
    skillRefs = [{ ...ref("global:long"), description: "说明".repeat(500) }];
    const out = await host().call("use_skill", {});
    expect(out.text).toContain("…");
    expect(out.text.length).toBeLessThan(200);
  });
});

/**
 * id 写错时点名要哪一份（2026-11-12）。
 *
 * 清单里同一份技能摆着三个字面量（显示名 / 目录名 / 完整 id），模型照着前两个调是常态。
 * 原先的失败回执只有一句「没有这个 id，先不带参调一次」——一次手误换一轮往返，
 * 而模型对工具报错的反应往往是回头解释一遍，那正是对话里最重的那层 AI 腔。
 */
describe("use_skill 的 id 写错时点名要哪一份", () => {
  it("只给目录名：直接给出完整 id", async () => {
    skillRefs = [{ ...ref("global:check-style"), displayName: "文风检查" }];
    const out = await host().call("use_skill", { skill: "check-style" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain('use_skill("global:check-style")');
    expect(out.text).toContain("文风检查");
  });

  it("给显示名：同上", async () => {
    skillRefs = [{ ...ref("global:check-style"), displayName: "文风检查" }];
    const out = await host().call("use_skill", { skill: "文风检查" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain('use_skill("global:check-style")');
  });

  it("认不出就说没有，不编一个近似", async () => {
    skillRefs = [{ ...ref("global:check-style"), displayName: "文风检查" }];
    const out = await host().call("use_skill", { skill: "文风" });
    expect(out.ok).toBe(false);
    expect(out.text).not.toContain("你要的是");
    expect(out.text).toContain("先不带参数调一次 use_skill");
  });

  it("认出的那份已停用：走停用那句话，不借「你是指它吧」把它递出去", async () => {
    skillRefs = [ref("book:foreshadow")];
    skillDisabledIds = ["book:foreshadow"];
    const out = await host().call("use_skill", { skill: "foreshadow" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("已停用");
    expect(out.text).not.toContain("你要的是");
  });
});

/**
 * 读取范围也是一道硬闸（2026-12-17）：素材库 / 技能库按 frontmatter `category` 归类，
 * 创作空间「读取范围」没勾上的那一类，模型列不出来、读不到。
 */
describe("读取范围：技能被挡下时回可操作的中文理由", () => {
  function gatedHost(allowed: WorkspaceAgentReadAccess["skill"]) {
    const gate = gateSkillSources(
      {
        listSkills: async () => skillRefs,
        readSkill: async (id) => {
          skillReads.push(id);
          return { title: id, text: `技能正文：${id}` };
        },
        listSkillFiles: async () => ["references/a.md"],
        readSkillFile: async (_id, relPath) => ({ text: `文件：${relPath}`, truncated: false })
      },
      () => ({ material: [], skill: allowed })
    );
    return host({
      listSkills: gate.listSkills,
      readSkill: gate.readSkill,
      listSkillFiles: gate.listSkillFiles,
      readSkillFile: gate.readSkillFile
    });
  }

  it("未勾选分类：清单里没有，显式 use_skill / read_skill_file 都被挡且一次正文都不读", async () => {
    skillRefs = [
      { ...ref("global:check-style"), displayName: "文风检查", category: "style" },
      { ...ref("global:check-plot"), displayName: "剧情检查", category: "plot" }
    ];
    const gated = gatedHost(["plot"]);

    const listed = await gated.call("use_skill", {});
    expect(listed.ok, listed.text).toBe(true);
    expect(listed.text).toContain("check-plot");
    expect(listed.text).not.toContain("check-style");

    const body = await gated.call("use_skill", { skill: "global:check-style" });
    expect(body.ok).toBe(false);
    expect(body.text).toContain("文风技能");
    expect(body.text).toContain("设置 → 创作空间 → 读取范围");
    expect(skillReads).toEqual([]);

    const file = await gated.call("read_skill_file", {
      skill_id: "global:check-style",
      path: "references/a.md"
    });
    expect(file.ok).toBe(false);
    expect(file.text).toContain("文风技能");
    // 范围拒绝就是完整一句中文，不再被包成「读不到…只收技能目录内文件」。
    expect(file.text).not.toContain("只收技能目录内");
  });

  it("勾选了分类的技能照常可读正文与附属文件", async () => {
    skillRefs = [{ ...ref("global:check-plot"), displayName: "剧情检查", category: "plot" }];
    const gated = gatedHost(["plot"]);
    const body = await gated.call("use_skill", { skill: "global:check-plot" });
    expect(body.ok, body.text).toBe(true);
    expect(body.text).toContain("技能正文：global:check-plot");
    expect(body.text).toContain("references/a.md");
    const file = await gated.call("read_skill_file", {
      skill_id: "global:check-plot",
      path: "references/a.md"
    });
    expect(file.ok, file.text).toBe(true);
    expect(file.text).toContain("文件：references/a.md");
  });
});

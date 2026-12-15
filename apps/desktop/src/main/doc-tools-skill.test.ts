import { describe, expect, it } from "vitest";
import type { SkillRef } from "@mochen/contracts";
import { runReadSkillFile, runUseSkill, type SkillToolSources } from "./doc-tools-skill.js";

/**
 * 两枚技能工具的回执（2026-12-12）。
 *
 * 验的是「模型能不能看见附属文件」这件事本身：`use_skill` 末尾点不点名、
 * `read_skill_file` 读得到读不到、停用了走不走得通、抛来的拒绝是不是中文。
 * 落点与越界判定不在这里重测（那住在 fs-store 的 readSkillFile 与它的用例里）。
 */

const REF: SkillRef = {
  id: "global:scene-smell",
  source: "global",
  dirName: "scene-smell",
  displayName: "场景里的气味",
  description: "检查场景有没有气味层",
  stages: ["正文"],
  appliesTo: ["chapter"],
  relPath: "scene-smell/SKILL.md"
};

function sources(over: Partial<SkillToolSources> = {}): SkillToolSources {
  return {
    listSkills: async () => [REF],
    readSkill: async () => ({ title: "场景里的气味", text: "先找五感缺失的段落。" }),
    skillDisabled: () => false,
    listSkillFiles: async () => [],
    readSkillFile: async () => ({ text: "清单一条。", truncated: false }),
    ...over
  };
}

describe("use_skill：正文之后点名附属文件", () => {
  it("有附属文件时附一行，写的是可以直接回填给 read_skill_file 的相对路径", async () => {
    const out = await runUseSkill(
      sources({ listSkillFiles: async () => ["references/a.md", "references/b.md"] }),
      { skill: "global:scene-smell" }
    );
    expect(out.ok).toBe(true);
    expect(out.text).toContain("先找五感缺失的段落。");
    expect(out.text).toContain("这份技能还有这些附属文件：references/a.md、references/b.md");
    expect(out.text).toContain("可用 read_skill_file 读");
  });

  it("没有附属文件时一个字都不多（单文件技能不背一句「没有附属文件」的噪音）", async () => {
    const out = await runUseSkill(sources(), { skill: "global:scene-smell" });
    expect(out.text).not.toContain("附属文件");
  });

  it("列附属文件失败时静默省略：模型要的是「有哪些可读」，不是一句「列不出来」", async () => {
    const out = await runUseSkill(
      sources({
        listSkillFiles: async () => {
          throw new Error("盘读不动");
        }
      }),
      { skill: "global:scene-smell" }
    );
    expect(out.ok).toBe(true);
    expect(out.text).toContain("先找五感缺失的段落。");
    expect(out.text).not.toContain("盘读不动");
  });

  it("停用的技能连正文都不给（附属文件不能成为绕开停用的后门）", async () => {
    const out = await runUseSkill(sources({ skillDisabled: (id) => id === REF.id }), {
      skill: "global:scene-smell"
    });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("停用");
  });
});

describe("use_skill：正文引用了、盘上却没有的文件（2026-12-12）", () => {
  it("补一行点名并让模型别去读（脚本被导入丢掉、资料没跟进来，都会走到这里）", async () => {
    const out = await runUseSkill(
      sources({
        readSkill: async () => ({
          title: "场景里的气味",
          text: "先跑 scripts/anti-ai-scan.py，再照 references/a.md 检查。"
        }),
        listSkillFiles: async () => ["references/a.md"]
      }),
      { skill: "global:scene-smell" }
    );
    expect(out.ok).toBe(true);
    expect(out.text).toContain("但盘上没有：scripts/anti-ai-scan.py");
    expect(out.text).toContain("别去 read_skill_file 读它们");
    // 盘上真有的那份不算缺失：这句话只说「别去读没有的」。
    expect(out.text).not.toContain("但盘上没有：references");
  });

  it("引用的都在盘上时一个字都不多（正常包不背一句提醒）", async () => {
    const out = await runUseSkill(
      sources({
        readSkill: async () => ({ title: "场景里的气味", text: "详见 references/a.md。" }),
        listSkillFiles: async () => ["references/a.md"]
      }),
      { skill: "global:scene-smell" }
    );
    expect(out.text).not.toContain("盘上没有");
  });

  it("缺失的超过 5 个只列 5 个，其余写「等 N 个」", async () => {
    const body = Array.from({ length: 7 }, (_, i) => `跑 scripts/s${i}.py`).join("\n");
    const out = await runUseSkill(
      sources({ readSkill: async () => ({ title: "多脚本", text: body }) }),
      { skill: "global:scene-smell" }
    );
    // 只断言那一行本身：正文里当然还写着 s5/s6，它们只是没被列出来。
    const line = out.text.slice(out.text.indexOf("但盘上没有："));
    expect(line).toContain("scripts/s0.py");
    expect(line).toContain("scripts/s4.py");
    expect(line).toContain("等 2 个");
    expect(line).not.toContain("scripts/s5.py");
  });
});

describe("read_skill_file：按 id + 路径读附属文件", () => {
  it("读得到时回执带技能 id 与路径，正文原样给模型", async () => {
    const out = await runReadSkillFile(sources(), {
      skill_id: "global:scene-smell",
      path: "references/checklist.md"
    });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("global:scene-smell");
    expect(out.text).toContain("references/checklist.md");
    expect(out.text).toContain("清单一条。");
  });

  it("超长时截断并标注，不装作给全了", async () => {
    const out = await runReadSkillFile(
      sources({ readSkillFile: async () => ({ text: "前 64 KB", truncated: true }) }),
      { skill_id: REF.id, path: "references/big.md" }
    );
    expect(out.ok).toBe(true);
    expect(out.text).toContain("64 KB");
    expect(out.text).toContain("后面没读到");
  });

  it("越界 / 形状不对时把 fs-store 的中文拒绝原样转给模型", async () => {
    const out = await runReadSkillFile(
      sources({
        readSkillFile: async () => {
          throw new Error("技能路径越界：scene-smell/../../secret.md");
        }
      }),
      { skill_id: REF.id, path: "../../secret.md" }
    );
    expect(out.ok).toBe(false);
    expect(out.text).toContain("技能路径越界");
    expect(out.text).toContain("最多三层");
  });

  it("缺参数时说清两个参数长什么样", async () => {
    const out = await runReadSkillFile(sources(), { skill_id: REF.id });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("skill_id");
    expect(out.text).toContain("references/a.md");
  });

  it("停用的技能读不到它的附属文件", async () => {
    const out = await runReadSkillFile(sources({ skillDisabled: (id) => id === REF.id }), {
      skill_id: REF.id,
      path: "references/a.md"
    });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("停用");
  });

  it("装配没接上时如实说「没接上」，不假装读过", async () => {
    const out = await runReadSkillFile(sources({ readSkillFile: undefined }), {
      skill_id: REF.id,
      path: "references/a.md"
    });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("没接上");
  });
});

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildArchiveZip } from "@mochen/fs-store";
import {
  createSkillPackImportService,
  type SkillPackDialogLike
} from "./skill-pack-import-service.js";

/**
 * 「展开详情」那一份数据的来源（2026-12-12 真机缺口）。
 *
 * 真机上单份导入只上屏「丢了 20 个非文本文件」，而详情是空的——因为它当时只在批量时才填，
 * 于是「是哪 20 个」在界面上永远查不到。这一层钉住三件事：
 * ① 单份有丢弃 / 有失败 ⇒ 详情必须带上那一份（含丢掉的**文件名**）；
 * ② 单份全都完美 ⇒ 详情不出现（界面也就没有那颗钮，不背噪音）；
 * ③ 覆盖来的那一份 ⇒ 详情带「新增 / 改写 / 删除」，不是「写进去」。
 *
 * 全部用真临时目录：详情里的数字就是写盘那一步算出来的，mock 掉就验不到它。
 */
let root = "";
let globalSkills = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-skill-pack-detail-"));
  globalSkills = path.join(root, "skills");
  await mkdir(globalSkills, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 选文件框的替身：给几个路径就「选中」它们。 */
function service(...picked: string[]) {
  return createSkillPackImportService({
    globalSkillsDir: () => globalSkills,
    dialog: {
      showOpenDialog: async (): Promise<{ canceled: boolean; filePaths: string[] }> => ({
        canceled: picked.length === 0,
        filePaths: picked
      })
    } satisfies SkillPackDialogLike
  });
}

async function writeZip(name: string, entries: { name: string; text: string }[]): Promise<string> {
  const file = path.join(root, name);
  await writeFile(
    file,
    buildArchiveZip(
      entries.map((entry) => ({ name: entry.name, data: new Uint8Array(Buffer.from(entry.text)) }))
    )
  );
  return file;
}

function skillMd(name: string, description = "一句说明", body = "正文"): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;
}

describe("单份也要能查「哪几个被丢了」（2026-12-12）", () => {
  it("丢了 3 个非文本：详情 1 条，且带着那 3 个名字", async () => {
    const zip = await writeZip("one-lost.zip", [
      {
        name: "one-lost/SKILL.md",
        text: skillMd("one-lost", "一句话", "跑 scripts/a.py 与 scripts/b.py")
      },
      { name: "one-lost/scripts/a.py", text: "print(1)" },
      { name: "one-lost/scripts/b.py", text: "print(2)" },
      { name: "one-lost/scripts/c.py", text: "print(3)" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    // 以前这里永远是空的（详情只在批量时填），于是「丢了 20 个」无从查起。
    expect(result.details).toHaveLength(1);
    expect(result.details?.[0]).toMatchObject({ label: "one-lost", ok: true, dropped: 3 });
    // 名字直接来自导入时攒下的那份清单：不猜、也不为详情再扫一遍目录。
    expect(result.details?.[0]?.droppedNames).toEqual([
      "scripts/a.py",
      "scripts/b.py",
      "scripts/c.py"
    ]);
  });

  it("一个都没丢：详情不出现（不背噪音，界面也就没有那颗钮）", async () => {
    const zip = await writeZip("one-clean.zip", [
      { name: "one-clean/SKILL.md", text: skillMd("one-clean") },
      { name: "one-clean/references/a.md", text: "资料" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.details).toBeUndefined();
  });

  it("失败也带详情（失败原因 + 包内条目数），单份照样能点开", async () => {
    const zip = await writeZip("one-bad.zip", [
      { name: "one-bad/SKILL.md", text: "无 frontmatter" }
    ]);
    const result = await service(zip).fromZip();
    expect(result.details).toHaveLength(1);
    expect(result.details?.[0]).toMatchObject({ label: "one-bad", ok: false, entries: 1 });
  });
});

describe("详情那一行写的是技能本名，不是压缩包名（2026-12-12 真机）", () => {
  it("zip 叫 pack.zip、技能叫 my-helper ⇒ 详情写 my-helper", async () => {
    // 真机那一下：用户手里是 pack.zip，装进来的技能叫 novel-assistant-pro，
    // 而详情第一行写「《pack》 · 新增 0 个…」——两行并排，像在说两个东西。
    const zip = await writeZip("pack.zip", [
      { name: "my-helper/SKILL.md", text: skillMd("my-helper") },
      { name: "my-helper/scripts/a.py", text: "print(1)" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.dirName).toBe("my-helper");
    expect(result.details?.[0]).toMatchObject({ label: "my-helper" });
  });

  it("没装成的那份仍用压缩包名：那时没有技能名可写", async () => {
    const zip = await writeZip("broken-pack.zip", [
      { name: "broken/SKILL.md", text: "无 frontmatter" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.details?.[0]).toMatchObject({ label: "broken-pack", ok: false });
  });

  it("同名失败时详情写的是技能名（novel-assistant-pro），不是压缩包名（2026-12-13 真机）", async () => {
    // 真机那一下：装 zip 叫 pack.zip，里面是 novel-assistant-pro；第二次导入撞名，
    // 回执说「已经有一份同名的技能（novel-assistant-pro）」，而详情那一行写「《pack》」——
    // 两个名字并排，用户以为冲突的是另一样东西。同名是唯一「失败也知道落点叫什么」的一档。
    const zip = await writeZip("pack.zip", [
      { name: "novel-assistant-pro/SKILL.md", text: skillMd("novel-assistant-pro") }
    ]);
    expect((await service(zip).fromZip()).ok).toBe(true);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("已有一份同名技能");
    // 契约里带上冲突的那个目录名：详情才有东西可写，界面也不必回头去解析回执里的中文。
    expect(result.dirName).toBe("novel-assistant-pro");
    expect(result.details?.[0]).toMatchObject({
      label: "novel-assistant-pro",
      ok: false,
      reason: "已有一份同名技能"
    });
  });
});

describe("「说明里点到但没写进来」的全量也进详情（2026-12-13）", () => {
  it("正文点到 10 个被丢脚本 ⇒ missingNames 10 条全在；正文没提到的被丢文件不在里面", async () => {
    // 真机缺口：回执写「（等 9 个）」，而界面上只能看到 `droppedNames`（全部 20 个被丢的），
    // 用户得自己回 SKILL.md 正文里核对哪 9 个是「说明点到的」——那一步是替用户做不了的。
    const mentioned = Array.from({ length: 10 }, (_, i) => `scripts/run${i}.py`);
    const silent = Array.from({ length: 5 }, (_, i) => `tools/dev${i}.py`);
    const material = `依次跑 ${mentioned.join("、")}`;
    const zip = await writeZip("mentions.zip", [
      { name: "mentions/SKILL.md", text: skillMd("mentions", "一句话", material) },
      ...mentioned.map((one) => ({ name: `mentions/${one}`, text: "print(1)" })),
      ...silent.map((one) => ({ name: `mentions/${one}`, text: "print(2)" }))
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.details?.[0]?.dropped).toBe(15);
    // 契约里 10 条一条不少，顺序就是导入时的原序（截断是界面的事）。
    expect(result.details?.[0]?.missingNames).toEqual(mentioned);
    // 作者自用的工具脚本正文一个字没提：别把它们也说成「说明点到却没写进来」。
    const missing = result.details?.[0]?.missingNames ?? [];
    for (const one of silent) expect(missing).not.toContain(one);
    // 回执那句仍是「3 个 + 等 7 个」（原有的截断口径不动），全量只在详情里。
    expect(result.notice).toContain("（等 7 个）");
  });
});

describe("丢 10 个时的名单（截断在界面，契约照实给）", () => {
  it("10 个名字全都在契约里，界面截到 8 个 + 「等 2 个」", async () => {
    const names = Array.from({ length: 10 }, (_, i) => `scripts/s${i}.py`);
    const zip = await writeZip("ten-lost.zip", [
      { name: "ten-lost/SKILL.md", text: skillMd("ten-lost") },
      ...names.map((one) => ({ name: `ten-lost/${one}`, text: "print(1)" }))
    ]);

    const result = await service(zip).fromZip();
    expect(result.details?.[0]?.dropped).toBe(10);
    // 契约里一条不少（截断是显示层的决定，搬进主进程就再也查不回来了）。
    expect(result.details?.[0]?.droppedNames).toEqual(names);
  });
});

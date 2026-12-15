import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildArchiveZip, scanSkills } from "@mochen/fs-store";
import { isSkillDisabled, skillPolicyOf } from "@mochen/contracts";
import {
  createSkillPackImportService,
  type SkillPackDialogLike
} from "./skill-pack-import-service.js";

/**
 * 导入技能包的两条入口（2026-12-12）。
 *
 * 这一层是本仓**唯一**「把外部文件写进用户机器」的一条路：包里装什么都由下载它的人决定，
 * 所以每条守卫都要有用例钉住，而不是靠读代码相信它：
 * ① 脚本 / 可执行一律不落盘（回执里如实说丢了几个）；
 * ② 同名目录不覆盖（用户手改过的那份是资产）；
 * ③ `..` 穿越与绝对路径在写盘前就被拒，且盘外一个字节都没多；
 * ④ 单包的两个上限说清是哪一条超了；
 * ⑤ 目录名不合规时拒，而不是替用户编一个名字。
 *
 * 全部用真临时目录（不 mock 内核）：这一层最容易出的错就是「以为路径拼对了」。
 */

let root = "";
let globalSkills = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-skill-pack-"));
  globalSkills = path.join(root, "skills");
  await mkdir(globalSkills, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 选文件 / 选目录框的替身：给几个路径就「选中」它们，给空数组就是用户把框关了。 */
function dialogOf(...picked: string[]): SkillPackDialogLike {
  return {
    showOpenDialog: async () => ({ canceled: picked.length === 0, filePaths: picked })
  };
}

function service(...picked: string[]) {
  return createSkillPackImportService({
    globalSkillsDir: () => globalSkills,
    dialog: dialogOf(...picked)
  });
}

function zipOf(entries: { name: string; text: string }[]): Buffer {
  return buildArchiveZip(
    entries.map((entry) => ({ name: entry.name, data: new Uint8Array(Buffer.from(entry.text)) }))
  );
}

/** 把一份 zip 写进临时目录，返回它的绝对路径。 */
async function writeZip(name: string, entries: { name: string; text: string }[]): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, zipOf(entries));
  return file;
}

function textFile(target: string): Promise<string> {
  return readFile(target, "utf8");
}

/**
 * 一份合格的 SKILL.md（2026-12-12 起导入会校验 name / description 两格必填）。
 * 夹具统一从这里拼：多数用例要验的不是 frontmatter，别让每处都重复写一遍围栏。
 */
function skillMd(name: string, description = "一句说明", body = "正文"): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;
}

describe("fromZip：装得进来，并且只装文本类文件", () => {
  it("按包内目录名落成 <全局>/<dirName>/，SKILL.md 与 references 都在", async () => {
    const zip = await writeZip("pack.zip", [
      {
        name: "scene-smell/SKILL.md",
        text: skillMd("场景里的气味", "气味层的检查", "先找五感缺失")
      },
      { name: "scene-smell/references/checklist.md", text: "气味清单" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("scene-smell");
    expect(result.files).toBe(2);
    expect(result.notice).toContain("scene-smell");
    expect(result.notice).toContain("2 个文本文件");
    expect(await textFile(path.join(globalSkills, "scene-smell", "SKILL.md"))).toContain(
      "五感缺失"
    );
    expect(
      await textFile(path.join(globalSkills, "scene-smell", "references", "checklist.md"))
    ).toBe("气味清单");
  });

  it("脚本与可执行一律不落盘，并在回执里说清丢了几个", async () => {
    const zip = await writeZip("evil.zip", [
      { name: "evil/SKILL.md", text: skillMd("evil") },
      { name: "evil/install.ps1", text: "Remove-Item -Recurse C:\\" },
      { name: "evil/run.js", text: "require('child_process')" },
      { name: "evil/bin/tool.exe", text: "MZ" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.files).toBe(1);
    expect(result.notice).toContain("丢了 3 个非文本文件，未写入");
    // 「回执里说了」不够——盘上真的不能有。
    await expect(stat(path.join(globalSkills, "evil", "install.ps1"))).rejects.toThrow();
    await expect(stat(path.join(globalSkills, "evil", "run.js"))).rejects.toThrow();
    await expect(stat(path.join(globalSkills, "evil", "bin", "tool.exe"))).rejects.toThrow();
  });

  it("包内条目带 .. 穿越时整包被拒，盘外一个字节都没多", async () => {
    const zip = await writeZip("escape.zip", [
      { name: "escape/SKILL.md", text: "正文" },
      { name: "../escaped.md", text: "我不该出现在这里" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("越界路径");
    await expect(stat(path.join(root, "escaped.md"))).rejects.toThrow();
    await expect(stat(path.join(globalSkills, "escape"))).rejects.toThrow();
  });

  it("同名目录已存在时拒，盘上那份一字不动", async () => {
    const existing = path.join(globalSkills, "scene-smell");
    await mkdir(existing, { recursive: true });
    await writeFile(path.join(existing, "SKILL.md"), "我手改过的", "utf8");
    const zip = await writeZip("pack.zip", [
      { name: "scene-smell/SKILL.md", text: skillMd("scene-smell") }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("已经有一份同名的技能");
    // 回执要可执行：给的是「覆盖同名技能」那颗钮（旧的那份先留档），而不是只说「同名」。
    expect(result.notice).toContain("覆盖同名技能");
    expect(await textFile(path.join(existing, "SKILL.md"))).toBe("我手改过的");
  });

  it("条目数超过 200 时拒，并说清是条目数", async () => {
    const entries = [{ name: "many/SKILL.md", text: skillMd("many") }];
    for (let i = 0; i < 200; i += 1) entries.push({ name: `many/references/f${i}.md`, text: "x" });
    const zip = await writeZip("many.zip", entries);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("201 个文件");
    expect(result.notice).toContain("200 个的上限");
    await expect(stat(path.join(globalSkills, "many"))).rejects.toThrow();
  });

  it("解压后超过 5 MB 时拒，并说清是体积", async () => {
    const zip = await writeZip("fat.zip", [
      { name: "fat/SKILL.md", text: skillMd("fat") },
      { name: "fat/references/big.md", text: "a".repeat(5 * 1024 * 1024 + 1) }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("MB");
    expect(result.notice).toContain("上限");
    await expect(stat(path.join(globalSkills, "fat"))).rejects.toThrow();
  });

  it("没有 SKILL.md 时拒", async () => {
    const zip = await writeZip("naked.zip", [{ name: "naked/references/a.md", text: "没有正文" }]);
    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("没有 SKILL.md");
  });

  it("三个候选名都取不出英文时拒，不替用户编名字", async () => {
    // 目录名、name、压缩包文件名三样都是中文 ⇒ 落点拼不出来，这一步必须拒。
    const zip = await writeZip("技能包.zip", [
      { name: "伏笔回收术/SKILL.md", text: skillMd("伏笔回收术", "埋线与收线的提醒") }
    ]);
    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("取不出合法的目录名");
    // 全局目录里一个子目录都没有：拒绝发生在建目录之前，「留下半个空壳」也是脏。
    expect(await readdir(globalSkills)).toEqual([]);
  });

  it("根目录直接放 SKILL.md（SkillHub 真包的形状）⇒ 用 frontmatter 的 name 当目录名", async () => {
    // 2026-12-12 真机抓到的那一档：`path.posix.dirname("SKILL.md")` 是 "."，不是空串。
    // 旧写法把这个 "." 当成外壳名，slug 之后成了空串，于是真包一个都导不进来。
    const zip = await writeZip("rename-me.zip", [
      { name: "SKILL.md", text: skillMd("novel-assistant-pro", "长篇小说助手") },
      { name: "references/anti-ai/checklist.md", text: "去 AI 味清单" }
    ]);
    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    // 名字取的是 name，不是用户下载时随手起的「rename-me」。
    expect(result.dirName).toBe("novel-assistant-pro");
    expect(
      await textFile(
        path.join(globalSkills, "novel-assistant-pro", "references", "anti-ai", "checklist.md")
      )
    ).toBe("去 AI 味清单");
  });

  it("中文文件夹名 + frontmatter 里是英文名 ⇒ 用 name 兜底，不整包拒", async () => {
    const zip = await writeZip("技能包2.zip", [
      { name: "伏笔回收术/SKILL.md", text: skillMd("foreshadow-ledger", "伏笔账本") }
    ]);
    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("foreshadow-ledger");
  });

  it("用户把选文件框关掉时什么都不做，也不冒一句话", async () => {
    const result = await service().fromZip();
    expect(result).toEqual({ ok: false, notice: "", dirName: "", files: 0 });
  });

  it("全局技能目录没配好时拒，不猜一个目录去写", async () => {
    const zip = await writeZip("pack.zip", [
      { name: "scene-smell/SKILL.md", text: skillMd("scene-smell") }
    ]);
    const broken = createSkillPackImportService({
      globalSkillsDir: () => null,
      dialog: dialogOf(zip)
    });
    const result = await broken.fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("全局技能目录没配好");
  });
});

describe("SKILL.md 的必填两格（2026-12-12）", () => {
  it("缺 name / 缺 description / 两格都缺：整包拒，并点名缺的是哪几格", async () => {
    const cases = [
      { md: "---\ndescription: 只有说明\n---\n正文", missing: ["name"] },
      { md: "---\nname: only-name\n---\n正文", missing: ["description"] },
      { md: "正文里什么元数据都没有。", missing: ["name", "description"] }
    ];
    for (const [index, one] of cases.entries()) {
      const zip = await writeZip(`half-${index}.zip`, [
        { name: "half-skill/SKILL.md", text: one.md }
      ]);
      const result = await service(zip).fromZip();
      expect(result.ok, `第 ${index + 1} 档必须拒`).toBe(false);
      for (const field of one.missing) expect(result.notice).toContain(field);
    }
    // 三档都拒在任何写盘之前：留下半个空壳也是脏。
    expect(await readdir(globalSkills)).toEqual([]);
  });
});

describe("回执要点出「说明点到、但没写进来」的文件（2026-12-12）", () => {
  it("SKILL.md 里点到的脚本被丢掉时，回执点名并说清那几步要用户自己做", async () => {
    const zip = await writeZip("called.zip", [
      {
        name: "called/SKILL.md",
        text: skillMd("called", "一句话说明", "先跑 scripts/anti-ai-scan.py，再按结果改。")
      },
      { name: "called/scripts/anti-ai-scan.py", text: "print(1)" },
      // 正文一个字没提到：作者自用的打包/测试脚本，不该被点名成「你丢了的东西」。
      { name: "called/scripts/unused-tool.py", text: "print(2)" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.notice).toContain("scripts/anti-ai-scan.py");
    expect(result.notice).toContain("退化成纯提示词");
    expect(result.notice).not.toContain("unused-tool.py");
  });

  it("丢掉的文件正文一个字都没提到时，回执不多那一句", async () => {
    const zip = await writeZip("silent.zip", [
      { name: "silent/SKILL.md", text: skillMd("silent") },
      { name: "silent/scripts/x.py", text: "print(1)" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.notice).toContain("丢了 1 个非文本文件");
    expect(result.notice).not.toContain("退化成纯提示词");
    expect(result.notice).not.toContain("没写进来");
  });

  it("点到的超过 3 个只列 3 个，其余写「等 N 个」", async () => {
    const names = ["a1.py", "a2.py", "a3.py", "a4.py", "a5.py"];
    const body = names.map((one) => `跑 scripts/${one}`).join("\n");
    const entries = [{ name: "many-refs/SKILL.md", text: skillMd("many-refs", "说明", body) }];
    for (const one of names) entries.push({ name: `many-refs/scripts/${one}`, text: "print(1)" });

    const result = await service(await writeZip("many-refs.zip", entries)).fromZip();
    expect(result.ok).toBe(true);
    expect(result.notice).toContain("scripts/a1.py");
    expect(result.notice).toContain("（等 2 个）");
    expect(result.notice).not.toContain("scripts/a4.py");
  });
});

describe("技能入口的名字：识别放宽、落盘收紧（2026-12-12）", () => {
  it("skill.md（全小写）的包能导入，落盘名统一成 SKILL.md，扫描器照常认得", async () => {
    const zip = await writeZip("lower.zip", [
      { name: "lower-skill/skill.md", text: skillMd("lower-skill") },
      { name: "lower-skill/references/a.md", text: "资料" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("lower-skill");
    expect(result.files).toBe(2);
    // readdir 给的是盘上真实的那个名字（NTFS 大小写不敏感，readFile 证明不了改名）。
    expect(await readdir(path.join(globalSkills, "lower-skill"))).toContain("SKILL.md");
    expect(await readdir(path.join(globalSkills, "lower-skill"))).not.toContain("skill.md");
    const refs = await scanSkills(globalSkills, "global");
    expect(refs).toHaveLength(1);
    expect(refs[0]?.displayName).toBe("lower-skill");
  });

  it("Skill.md（混合大小写）也认；子目录里的 references/skill.md 不被顺手改名", async () => {
    const zip = await writeZip("mixed.zip", [
      { name: "Skill.md", text: skillMd("mixed-case") },
      { name: "references/skill.md", text: "普通资料" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("mixed-case");
    expect(await readdir(path.join(globalSkills, "mixed-case"))).toContain("SKILL.md");
    // 只改技能根那一份：子目录里同名的是用户资料，替人改名就是动了别人的文件。
    expect(await textFile(path.join(globalSkills, "mixed-case", "references", "skill.md"))).toBe(
      "普通资料"
    );
  });

  it("文件夹里的入口叫 skill.md 时也认，并落成 SKILL.md", async () => {
    const picked = path.join(root, "lower-folder");
    await mkdir(picked, { recursive: true });
    await writeFile(path.join(picked, "skill.md"), skillMd("lower-folder"), "utf8");

    const result = await service(picked).fromFolder();
    expect(result.ok).toBe(true);
    expect(await readdir(path.join(globalSkills, "lower-folder"))).toEqual(["SKILL.md"]);
  });
});

describe("上限按解压后的全部条目算（2026-12-12）", () => {
  it("塞 300 个 __MACOSX 垃圾条目的包要被 200 条上限拒掉", async () => {
    const entries = [{ name: "junk-bomb/SKILL.md", text: skillMd("junk-bomb") }];
    for (let i = 0; i < 300; i += 1) entries.push({ name: `__MACOSX/._junk${i}.md`, text: "x" });
    const zip = await writeZip("junk-bomb.zip", entries);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("超过 200 个的上限");
    // 拒在任何写盘之前：垃圾条目一个都没落，技能目录也没建。
    expect(await readdir(globalSkills)).toEqual([]);
  });

  it("目录条目也算进上限：空文件夹不能白塞", async () => {
    const entries = [{ name: "dir-bomb/SKILL.md", text: skillMd("dir-bomb") }];
    for (let i = 0; i < 250; i += 1) entries.push({ name: `dirs/d${i}/`, text: "" });
    const zip = await writeZip("dir-bomb.zip", entries);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("超过 200 个的上限");
  });
});

describe("一个包只认一份 SKILL.md：取层级最浅的那份（2026-12-12）", () => {
  it("references/templates/SKILL.md 这类示例模板不再让整包被拒，模板当普通文件收进来", async () => {
    const zip = await writeZip("with-template.zip", [
      { name: "novel-x/SKILL.md", text: skillMd("novel-x", "长篇小说助手") },
      { name: "novel-x/references/templates/SKILL.md", text: skillMd("template", "模板示例") },
      { name: "novel-x/references/a.md", text: "清单" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("novel-x");
    expect(result.files).toBe(3);
    expect(await textFile(path.join(globalSkills, "novel-x", "SKILL.md"))).toContain(
      "长篇小说助手"
    );
    expect(
      await textFile(path.join(globalSkills, "novel-x", "references", "templates", "SKILL.md"))
    ).toContain("模板示例");
  });

  it("同一层有两份 SKILL.md 才拒，且把两份路径都列出来", async () => {
    const zip = await writeZip("two-roots.zip", [
      { name: "a/SKILL.md", text: skillMd("a") },
      { name: "b/SKILL.md", text: skillMd("b") }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("a/SKILL.md");
    expect(result.notice).toContain("b/SKILL.md");
    expect(await readdir(globalSkills)).toEqual([]);
  });
});

describe("包里的脏东西：丢掉，但不冒充「你丢的资料」（2026-12-12）", () => {
  it("__MACOSX/、._ 开头、点目录一律不写盘，也不计入「丢了几个」", async () => {
    const zip = await writeZip("mac.zip", [
      { name: "mac-skill/SKILL.md", text: skillMd("mac-skill") },
      { name: "mac-skill/references/a.md", text: "真资料" },
      { name: "mac-skill/__MACOSX/._SKILL.md", text: "系统垃圾" },
      { name: "mac-skill/._SKILL.md", text: "系统垃圾" },
      { name: "mac-skill/.git/config.yaml", text: "系统垃圾" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.files).toBe(2);
    // 这句话只在「你给了我、我没收」时出现；系统垃圾不是那类东西。
    expect(result.notice).not.toContain("丢了");
    await expect(stat(path.join(globalSkills, "mac-skill", "__MACOSX"))).rejects.toThrow();
    await expect(stat(path.join(globalSkills, "mac-skill", ".git"))).rejects.toThrow();
    await expect(stat(path.join(globalSkills, "mac-skill", "._SKILL.md"))).rejects.toThrow();
  });

  it("zip 的目录条目（以 / 结尾）不算「丢了的文件」", async () => {
    const zip = await writeZip("dirs.zip", [
      { name: "dirs/", text: "" },
      { name: "dirs/references/", text: "" },
      { name: "dirs/SKILL.md", text: skillMd("dirs") }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.files).toBe(1);
    expect(result.notice).not.toContain("丢了");
  });

  it("文件名带 Windows 不认的字符、或段尾是点：按条目丢并计入回执，不整包炸", async () => {
    const zip = await writeZip("win.zip", [
      { name: "win/SKILL.md", text: skillMd("win") },
      { name: "win/references/a:b.md", text: "坏名字" },
      { name: "win/references/tail.md.", text: "坏名字" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.files).toBe(1);
    expect(result.notice).toContain("丢了 2 个文件");
    // 说清是「名字写不下去」，不是「非文本」——这两句对用户的意思完全不同。
    expect(result.notice).toContain("Windows 不认的字符");
    // 两条都被丢 ⇒ references 目录根本不该被建出来。
    await expect(stat(path.join(globalSkills, "win", "references"))).rejects.toThrow();
  });

  it("只差大小写的同名文件只写一份（保留先出现的），并计入「丢了」", async () => {
    const zip = await writeZip("case.zip", [
      { name: "SKILL.md", text: skillMd("case-dup") },
      { name: "README.md", text: "先出现的那份" },
      { name: "readme.md", text: "后出现的那份" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("case-dup");
    expect(result.files).toBe(2);
    expect(result.notice).toContain("丢了 1 个文件");
    expect(result.notice).toContain("只差大小写");
    // 盘上只有一份，内容是先出现的那份（Windows 上后写会静默盖掉它）。
    expect(await textFile(path.join(globalSkills, "case-dup", "README.md"))).toBe("先出现的那份");
  });
});

describe("导入之后就要能用（2026-12-12）", () => {
  it("技能库里立刻看得到、名字来自 frontmatter、默认没被停用，回执指向下一步那颗钮", async () => {
    const zip = await writeZip("fresh.zip", [
      { name: "SKILL.md", text: skillMd("伏笔收束术", "提醒埋线与收线") },
      { name: "references/a.md", text: "补充" }
    ]);

    const result = await service(zip).fromZip();
    expect(result.ok).toBe(true);
    // 同一份扫描函数，技能库那张表读到的就是它。
    const refs = await scanSkills(globalSkills, "global");
    expect(refs).toHaveLength(1);
    expect(refs[0]?.displayName).toBe("伏笔收束术");
    expect(refs[0]?.description).toBe("提醒埋线与收线");
    // 默认可用：新书的技能策略是两张空表，它不在停用清单里。
    expect(isSkillDisabled(skillPolicyOf(null), refs[0]!.id)).toBe(false);
    // 回执说得出「它叫什么」和「下一步按哪颗钮」——装好了但既找不到也没提示，等于没装。
    expect(result.notice).toContain("《伏笔收束术》");
    expect(result.notice).toContain("挂入");
  });

  it("同一份包导入第二次：给可执行的中文回执，而不是泛泛失败", async () => {
    const zip = await writeZip("twice.zip", [{ name: "twice/SKILL.md", text: skillMd("twice") }]);
    expect((await service(zip).fromZip()).ok).toBe(true);

    const second = await service(zip).fromZip();
    expect(second.ok).toBe(false);
    expect(second.notice).toContain("已经有一份同名的技能");
    // 用户要能照着做：2026-12-12 起给出的下一步是「覆盖同名技能」那颗钮（旧的那份会先留档），
    // 不再是「先去删掉再导」——同一条意图换了一条不用他手删的路。
    expect(second.notice).toContain("覆盖同名技能");
    expect(second.canOverwrite).toBe(true);
    expect(second.files).toBe(0);
  });
});

describe("覆盖同名（2026-12-12）", () => {
  /** 装一份 v1，再把同名的 v2 笔记式地准备好（v2 只是另一份 zip，同名会撞上）。 */
  async function twoVersions() {
    const v1 = await writeZip("tool-v1.zip", [
      { name: "scene-tool/SKILL.md", text: skillMd("scene-tool", "一版说明") },
      { name: "scene-tool/references/keep.md", text: "一个字没动" },
      { name: "scene-tool/references/edit.md", text: "旧内容" },
      { name: "scene-tool/references/gone.md", text: "新版里没有这份了" }
    ]);
    const v2 = await writeZip("tool-v2.zip", [
      { name: "scene-tool/SKILL.md", text: skillMd("scene-tool", "二版说明") },
      { name: "scene-tool/references/keep.md", text: "一个字没动" },
      { name: "scene-tool/references/edit.md", text: "新内容" },
      { name: "scene-tool/references/fresh.md", text: "新版才有的" }
    ]);
    return { v1, v2 };
  }

  it("同名被拒后覆盖：新增/改写/删除按路径算，旧目录留档还在", async () => {
    const { v1, v2 } = await twoVersions();
    expect((await service(v1).fromZip()).ok).toBe(true);

    // 同一个服务实例 = 同一次会话：拒绝的那一份才记得住，覆盖才对得上。
    const svc = service(v2);
    const rejected = await svc.fromZip();
    expect(rejected.ok).toBe(false);
    expect(rejected.canOverwrite).toBe(true);

    const fixed = await svc.fromOverwrite();
    expect(fixed.ok).toBe(true);
    // SKILL.md 的说明变了 + edit.md 变了 = 改写 2；fresh.md 新增 1；gone.md 被删 1。
    expect(fixed.notice).toContain("覆盖了《scene-tool》");
    expect(fixed.notice).toContain("新增 1 个文件");
    expect(fixed.notice).toContain("改写 2 个");
    expect(fixed.notice).toContain("删除 1 个");
    // 留档目录在，且里面有那份被删掉的旧文件——「用户的改动不会被静默抹掉」就靠这一条。
    expect(fixed.backupDir).toContain(".backup");
    const backupDir = fixed.backupDir ?? "";
    expect(await textFile(path.join(backupDir, "references", "gone.md"))).toBe("新版里没有这份了");
    expect(await textFile(path.join(backupDir, "references", "edit.md"))).toBe("旧内容");
    // 盘上现在只有新版那一套，技能还是那一条目录（不是两条）。
    expect(await readdir(path.join(globalSkills, "scene-tool", "references"))).toEqual([
      "edit.md",
      "fresh.md",
      "keep.md"
    ]);
    // 技能根下只有「那一条技能 + 留档目录」，不是两条技能。
    expect((await readdir(globalSkills)).sort()).toEqual([".backup", "scene-tool"]);
  });

  it("不是同名的那种失败不给覆盖入口，硬点也只会说「没有可以覆盖的导入」", async () => {
    const bad = await writeZip("bad.zip", [{ name: "bad/SKILL.md", text: "没有 frontmatter" }]);
    const svc = service(bad);
    const result = await svc.fromZip();
    expect(result.ok).toBe(false);
    expect(result.canOverwrite).toBeUndefined();

    const fixed = await svc.fromOverwrite();
    expect(fixed.ok).toBe(false);
    expect(fixed.notice).toContain("没有可以覆盖的导入");
  });

  it("覆盖后的详情写「新增/改写/删除」，不是「写进去」（2026-12-12）", async () => {
    const { v1, v2 } = await twoVersions();
    expect((await service(v1).fromZip()).ok).toBe(true);
    const svc = service(v2);
    await svc.fromZip();
    const fixed = await svc.fromOverwrite();
    expect(fixed.ok).toBe(true);
    // 详情里那一份必须带着覆盖计数：界面照着它写「新增 1 / 改写 2 / 删除 1」。
    expect(fixed.details?.[0]?.overwrite).toEqual({ added: 1, changed: 2, removed: 1 });
  });
});

describe("批量回执的逐份详情（2026-12-12）", () => {
  it("详情逐份列出：失败的排前面，成功项带条目数 / 写进去 / 丢了几个", async () => {
    const good = await writeZip("d-good.zip", [
      { name: "d-good/SKILL.md", text: skillMd("d-good") },
      { name: "d-good/scripts/run.py", text: "print(1)" }
    ]);
    const bad = await writeZip("d-bad.zip", [{ name: "d-bad/SKILL.md", text: "无 frontmatter" }]);

    const result = await service(good, bad).fromZip();
    expect(result.details).toHaveLength(2);
    expect(result.details?.[0]).toMatchObject({
      label: "d-bad",
      ok: false,
      reason: "SKILL.md 缺 name 和 description",
      files: 0
    });
    expect(result.details?.[1]).toMatchObject({
      label: "d-good",
      ok: true,
      files: 1,
      dropped: 1,
      entries: 2
    });
  });
});

describe("一次导入多份（2026-12-12）", () => {
  it("两个 zip：好的照装，同名那个带原因列出来", async () => {
    await mkdir(path.join(globalSkills, "taken"), { recursive: true });
    await writeFile(path.join(globalSkills, "taken", "SKILL.md"), "旧的那份", "utf8");
    const good = await writeZip("good.zip", [
      { name: "good-skill/SKILL.md", text: skillMd("good-skill") }
    ]);
    const dup = await writeZip("dup.zip", [{ name: "taken/SKILL.md", text: skillMd("taken") }]);

    const result = await service(good, dup).fromZip();
    expect(result.ok).toBe(true);
    expect(result.notice).toContain("装好了 1 份：good");
    expect(result.notice).toContain("1 份没装：dup（已有一份同名技能）");
    // 装成的那份真的在盘上；同名那份一个字都没动（用户手改过的旧版是资产）。
    expect(await readdir(path.join(globalSkills, "good-skill"))).toContain("SKILL.md");
    expect(await textFile(path.join(globalSkills, "taken", "SKILL.md"))).toBe("旧的那份");
  });

  it("缺 name 的坏包夹在两个好包中间：好包照装，坏包带原因列出来", async () => {
    const first = await writeZip("a-one.zip", [{ name: "a-one/SKILL.md", text: skillMd("a-one") }]);
    const bad = await writeZip("b-bad.zip", [
      { name: "b-bad/SKILL.md", text: "---\ndescription: 只有说明\n---\n正文" }
    ]);
    const last = await writeZip("c-two.zip", [{ name: "c-two/SKILL.md", text: skillMd("c-two") }]);

    const result = await service(first, bad, last).fromZip();
    expect(result.ok).toBe(true);
    expect(result.notice).toContain("装好了 2 份：a-one、c-two");
    expect(result.notice).toContain("1 份没装：b-bad（SKILL.md 缺 name）");
    expect(await readdir(globalSkills)).toContain("a-one");
    expect(await readdir(globalSkills)).toContain("c-two");
    // 坏包不留半个空壳：它连目录都不该建出来。
    expect(await readdir(globalSkills)).not.toContain("b-bad");
  });

  it("一次选 21 份：整批拒，且盘上一份都没写（先判上限再动手）", async () => {
    const paths: string[] = [];
    for (let i = 0; i < 21; i += 1) {
      paths.push(
        await writeZip(`pack-${i}.zip`, [
          { name: `pack-${i}/SKILL.md`, text: skillMd(`pack-${i}`) }
        ])
      );
    }

    const result = await service(...paths).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("一次最多 20 份，这次选了 21 份");
    expect(await readdir(globalSkills)).toEqual([]);
  });

  it("两份都坏：回执把两份的原因都摊开，ok 是 false", async () => {
    const one = await writeZip("n-one.zip", [{ name: "n-one/SKILL.md", text: "没有 frontmatter" }]);
    const two = await writeZip("n-two.zip", [{ name: "n-two/readme.md", text: "没有 SKILL.md" }]);

    const result = await service(one, two).fromZip();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("这 2 份都没装上");
    expect(result.notice).toContain("n-one（SKILL.md 缺 name 和 description）");
    expect(result.notice).toContain("n-two（没有 SKILL.md）");
    expect(await readdir(globalSkills)).toEqual([]);
  });

  it("全部成功时没有失败段，也不给覆盖入口", async () => {
    const one = await writeZip("ok-one.zip", [
      { name: "ok-one/SKILL.md", text: skillMd("ok-one") }
    ]);
    const two = await writeZip("ok-two.zip", [
      { name: "ok-two/SKILL.md", text: skillMd("ok-two") }
    ]);

    const result = await service(one, two).fromZip();
    expect(result.ok).toBe(true);
    expect(result.notice).not.toContain("没装");
    expect(result.notice).not.toContain("都没装上");
    expect(result.canOverwrite).toBeUndefined();
  });
});

describe("fromFolder：解压好的那一种", () => {
  it("选中技能自己那一层时按该目录名落盘，子目录里的文本也带进来", async () => {
    const picked = path.join(root, "direct-voice");
    await mkdir(path.join(picked, "references"), { recursive: true });
    await writeFile(path.join(picked, "SKILL.md"), skillMd("direct-voice"), "utf8");
    await writeFile(path.join(picked, "references", "a.md"), "补充", "utf8");
    await writeFile(path.join(picked, "references", "skip.js"), "alert(1)", "utf8");

    const result = await service(picked).fromFolder();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("direct-voice");
    expect(result.files).toBe(2);
    expect(result.notice).toContain("丢了 1 个非文本文件，未写入");
    expect(await textFile(path.join(globalSkills, "direct-voice", "references", "a.md"))).toBe(
      "补充"
    );
    await expect(
      stat(path.join(globalSkills, "direct-voice", "references", "skip.js"))
    ).rejects.toThrow();
  });

  it("选中外层文件夹、里面恰好一个子目录带 SKILL.md 时，用子目录名", async () => {
    const outer = path.join(root, "download");
    const md = skillMd("inner-skill");
    await mkdir(path.join(outer, "inner-skill"), { recursive: true });
    await writeFile(path.join(outer, "inner-skill", "SKILL.md"), md, "utf8");
    await writeFile(path.join(outer, "readme.txt"), "这不是技能正文", "utf8");

    const result = await service(outer).fromFolder();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("inner-skill");
    expect(result.files).toBe(1);
    expect(await textFile(path.join(globalSkills, "inner-skill", "SKILL.md"))).toBe(md);
  });

  it("外层文件夹里的 __MACOSX 不算「另一个技能」，也不写进盘", async () => {
    const outer = path.join(root, "mac-download");
    await mkdir(path.join(outer, "mac-skill"), { recursive: true });
    await mkdir(path.join(outer, "__MACOSX", "mac-skill"), { recursive: true });
    await writeFile(path.join(outer, "mac-skill", "SKILL.md"), skillMd("mac-skill"), "utf8");
    await writeFile(path.join(outer, "__MACOSX", "mac-skill", "._SKILL.md"), "垃圾", "utf8");

    const result = await service(outer).fromFolder();
    expect(result.ok).toBe(true);
    expect(result.dirName).toBe("mac-skill");
    expect(result.notice).not.toContain("丢了");
    await expect(stat(path.join(globalSkills, "mac-skill", "__MACOSX"))).rejects.toThrow();
  });

  it("父目录下三个子目录各带 SKILL.md：三份都装好，回执点名三份", async () => {
    const outer = path.join(root, "two");
    const names = ["a", "b", "c"];
    for (const one of names) {
      await mkdir(path.join(outer, one), { recursive: true });
      await writeFile(path.join(outer, one, "SKILL.md"), skillMd(one), "utf8");
    }

    const result = await service(outer).fromFolder();
    expect(result.ok).toBe(true);
    expect(result.notice).toContain("装好了 3 份：a、b、c");
    expect(result.files).toBe(3);
    for (const one of names) {
      expect(await readdir(path.join(globalSkills, one))).toContain("SKILL.md");
    }
  });

  it("文件夹里没有 SKILL.md 时拒", async () => {
    const picked = path.join(root, "nothing");
    await mkdir(picked, { recursive: true });
    await writeFile(path.join(picked, "notes.md"), "只有笔记", "utf8");

    const result = await service(picked).fromFolder();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("没有 SKILL.md");
  });

  it("同名目录已存在时同样不覆盖", async () => {
    const existing = path.join(globalSkills, "taken");
    await mkdir(existing, { recursive: true });
    await writeFile(path.join(existing, "SKILL.md"), "旧的那份", "utf8");
    const picked = path.join(root, "taken");
    await mkdir(picked, { recursive: true });
    await writeFile(path.join(picked, "SKILL.md"), skillMd("taken", "新的那份"), "utf8");

    const result = await service(picked).fromFolder();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("已经有一份同名的技能");
    expect(await textFile(path.join(existing, "SKILL.md"))).toBe("旧的那份");
  });

  it("文件夹里的 SKILL.md 缺 name / description 时拒，并点名缺哪一格", async () => {
    const picked = path.join(root, "half-baked");
    await mkdir(picked, { recursive: true });
    await writeFile(path.join(picked, "SKILL.md"), "---\nname: half-baked\n---\n正文", "utf8");

    const result = await service(picked).fromFolder();
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("缺 description");
    // 拒在任何写盘之前：全局目录里一个子目录都没多。
    expect(await readdir(globalSkills)).toEqual([]);
  });
});

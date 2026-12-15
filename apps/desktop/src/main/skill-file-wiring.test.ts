import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildArchiveZip, readSkillFile } from "@mochen/fs-store";
import { IPC_CHANNELS, frontmatterField, splitFrontmatter, type SkillRef } from "@mochen/contracts";
import { wireSkillFiles } from "./skill-file-wiring.js";
import { createSkillPackImportService } from "./skill-pack-import-service.js";
import { BUILTIN_SKILLS, seedBuiltinSkills } from "./builtin-skills.js";

/**
 * 技能读取三条通路与导入两条通道的接线（2026-12-12）。
 *
 * 这一份模块是从 `index.ts` 搬出来的（行数预算），搬的过程中最容易出的错不是逻辑，
 * 而是**口径**：清单要摘掉目录名、停用要连正文一起挡、附属文件的形状与越界仍归 fs-store。
 * 所以这里用真临时目录、真 `readSkillFile`，只把 Electron 那两层换成注册表与桩。
 */

let root = "";
let skillsRoot = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-skill-wiring-"));
  skillsRoot = path.join(root, "skills");
  const dir = path.join(skillsRoot, "scene-smell");
  await mkdir(path.join(dir, "references"), { recursive: true });
  await writeFile(
    path.join(dir, "SKILL.md"),
    "---\nname: 场景里的气味\ndescription: 检查气味层\n---\n\n先找五感缺失的段落。\n",
    "utf8"
  );
  await writeFile(path.join(dir, "references", "a.md"), "清单一条。", "utf8");
  await writeFile(path.join(dir, "run.js"), "alert(1)", "utf8");
  await writeFile(path.join(root, "secret.md"), "不该被读到", "utf8");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const REF: SkillRef = {
  id: "global:scene-smell",
  source: "global",
  dirName: "scene-smell",
  displayName: "场景里的气味",
  description: "检查气味层",
  stages: [],
  appliesTo: [],
  relPath: "scene-smell/SKILL.md"
};

function build(disabled: string[] = []) {
  const channels: string[] = [];
  const opened: string[] = [];
  const wiring = wireSkillFiles({
    list: async () => [REF],
    // 真身的形状：读盘走 skill-service.read，这里直接用 fs-store 那一份。
    readBody: (source, relPath) => readSkillFile(source === "global" ? skillsRoot : root, relPath),
    dirOf: (source) => (source === "global" ? skillsRoot : null),
    disabledIds: () => disabled,
    handle: (channel) => {
      channels.push(channel);
    },
    pick: async () => ({ canceled: true, filePaths: [] }),
    // 打开留档目录（2026-12-12）：真身是 Electron 的 shell.openPath，这里只记下被打开的路径。
    openPath: async (target) => {
      opened.push(target);
      return "";
    }
  });
  return { wiring, channels, opened };
}

describe("wireSkillFiles：三条读取", () => {
  it("清单滤掉停用的技能（P0-4）", async () => {
    expect((await build().wiring.listSkills()).map((ref) => ref.id)).toEqual([REF.id]);
    expect(await build([REF.id]).wiring.listSkills()).toEqual([]);
  });

  it("正文取 frontmatter 里的名字，且只递正文（不递元数据那几行）", async () => {
    const one = await build().wiring.readSkill(REF.id);
    expect(one.title).toBe("场景里的气味");
    expect(one.text).toContain("先找五感缺失的段落。");
    expect(one.text).not.toContain("name:");
    expect(one.text).not.toContain("description:");
  });

  it("认不出的 id 抛中文，不去猜来源", async () => {
    await expect(build().wiring.readSkill("scene-smell")).rejects.toThrow(/认不出这份技能/);
  });

  it("附属文件清单摘掉目录名、不含 SKILL.md 与脚本", async () => {
    expect(await build().wiring.listSkillFiles(REF.id)).toEqual(["references/a.md"]);
  });

  it("附属文件读得到；越界、脚本、深层路径都读不到（判据仍归 fs-store）", async () => {
    const { wiring } = build();
    await expect(wiring.readSkillFile(REF.id, "references/a.md")).resolves.toMatchObject({
      text: "清单一条。",
      truncated: false
    });
    await expect(wiring.readSkillFile(REF.id, "../secret.md")).rejects.toThrow(/技能路径/);
    await expect(wiring.readSkillFile(REF.id, "../../secret.md")).rejects.toThrow(/技能路径/);
    await expect(wiring.readSkillFile(REF.id, "run.js")).rejects.toThrow(/技能路径/);
  });

  it("停用是硬闸：正文与附属文件都不读（只挡清单等于没关）", async () => {
    const { wiring } = build([REF.id]);
    await expect(wiring.readSkill(REF.id)).rejects.toThrow(/停用/);
    await expect(wiring.readSkillFile(REF.id, "references/a.md")).rejects.toThrow(/停用/);
  });
});

describe("wireSkillFiles：导入与留档共七条通道", () => {
  it("注册的就是那七条（多一条少一条都算违约）", () => {
    // 第三条是「覆盖重导」（2026-12-12）：无参、只能重试主进程记着的那个源；
    // 第四条是「打开留档目录」（2026-12-12）：无参、目录由主进程拼；
    // 第五条是「恢复上一版」（2026-12-13）：无参、恢复谁与从哪份恢复都在主进程记忆里；
    // 第六、七条是「列留档 / 按版本恢复」（2026-12-13）：前者无参，后者只收两个名字。
    expect(build().channels).toEqual([
      IPC_CHANNELS.skillsImportPack,
      IPC_CHANNELS.skillsImportFolder,
      IPC_CHANNELS.skillsImportOverwrite,
      IPC_CHANNELS.skillsOpenBackup,
      IPC_CHANNELS.skillsRestoreBackup,
      IPC_CHANNELS.skillsListBackups,
      IPC_CHANNELS.skillsRestoreBackupAt
    ]);
  });
});

describe("read_skill_file 的两类技能都要读得到（2026-12-12）", () => {
  it("导入到全局目录的技能：三层资料读得到，第四层拒", async () => {
    const packPath = path.join(root, "imported.zip");
    await writeFile(
      packPath,
      buildArchiveZip([
        {
          name: "imported-skill/SKILL.md",
          data: new Uint8Array(
            Buffer.from("---\nname: imported-skill\ndescription: 导入进来的\n---\n正文\n")
          )
        },
        {
          name: "imported-skill/references/anti-ai/checklist.md",
          data: new Uint8Array(Buffer.from("三层可读"))
        },
        {
          name: "imported-skill/references/anti-ai/deep/x.md",
          data: new Uint8Array(Buffer.from("太深了"))
        }
      ])
    );
    const imported = await createSkillPackImportService({
      globalSkillsDir: () => skillsRoot,
      dialog: {
        showOpenDialog: async () => ({ canceled: false, filePaths: [packPath] })
      }
    }).fromZip();
    expect(imported.ok).toBe(true);

    const { wiring } = build();
    const id = `global:${imported.dirName}`;
    expect((await wiring.readSkillFile(id, "SKILL.md")).text).toContain("正文");
    // 三层（references/anti-ai/checklist.md）可读；四层在导入时就被丢掉了，读也更该拒。
    await expect(
      wiring.readSkillFile(id, "references/anti-ai/checklist.md")
    ).resolves.toMatchObject({ text: "三层可读" });
    await expect(wiring.readSkillFile(id, "references/anti-ai/deep/x.md")).rejects.toThrow(
      /技能路径/
    );
  });

  it("内置技能（出厂落盘在全局技能目录里）的 SKILL.md 读得到", async () => {
    await seedBuiltinSkills(skillsRoot);
    const builtin = BUILTIN_SKILLS[0]!;
    const name = frontmatterField(splitFrontmatter(builtin.skillMd).block, "name");
    expect(name).not.toBe("");
    const { wiring } = build();
    const got = await wiring.readSkillFile(`global:${builtin.dirName}`, "SKILL.md");
    // 出厂技能与用户技能同一套读取：全文原样读回，没有被哪条特例拦掉。
    expect(got.text).toContain(name);
    expect(got.truncated).toBe(false);
  });
});

import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildArchiveZip } from "@mochen/fs-store";
import { IPC_CHANNELS } from "@mochen/contracts";
import { IPC_NO_ARG_CHANNELS } from "./ipc-guard.js";
import {
  createSkillPackImportService,
  type SkillPackDialogLike
} from "./skill-pack-import-service.js";
import { openSkillBackup, registerSkillBackupOpenIpc } from "./skill-backup-open.js";
import { SKILL_BACKUP_DIR_NAME, SKILL_BACKUP_KEEP } from "./skill-pack-write.js";

/**
 * 留档目录的两条边界（2026-12-12）。
 *
 * ① **留档不无限堆**：覆盖一次留一份，覆盖 N 次就攒 N 份完整旧技能。同一个技能只留最近
 *    `SKILL_BACKUP_KEEP` 份，多的按时间从旧到新删——但**只删这个技能自己的**：
 *    技能名里可以带短横线（`a-b`），按 `startsWith` 清 `a` 的旧档会把 `a-b` 的退路删掉。
 * ② **打开留档目录**：无参通道，`<全局技能根>/.backup` 由主进程拼；目录不在就先建一个空的
 *    再打开（`openPath` 对不存在的路径只回一个错误串，界面上毫无动静，那颗钮看起来就是坏的）。
 *
 * 全部用真临时目录：这两件事一件是「盘上还剩几个目录」，一件是「喂给系统的路径是什么」，
 * mock 掉任何一头都验不到。
 */
let root = "";
let globalSkills = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-skill-backup-"));
  globalSkills = path.join(root, "skills");
  await mkdir(globalSkills, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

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

function skillMd(name: string): string {
  return `---\nname: ${name}\ndescription: 一句说明\n---\n正文`;
}

/** 造一份「以前的」留档目录（只造名字，内容是空的——上限那条只看名字与时间）。 */
async function seedBackup(dirName: string): Promise<void> {
  const dir = path.join(globalSkills, SKILL_BACKUP_DIR_NAME, dirName);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), "旧的正文", "utf8");
}

/** `.backup` 下此刻有哪些目录（不存在就回空表）。 */
async function backupNames(): Promise<string[]> {
  const entries = await readdir(path.join(globalSkills, SKILL_BACKUP_DIR_NAME), {
    withFileTypes: true
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** 装一次 → 被同名拒 → 覆盖：走的是与用户点那两颗钮完全相同的那条链。 */
async function installThenOverwrite(zip: string): Promise<{ notice: string }> {
  const svc = service(zip);
  const first = await svc.fromZip();
  expect(first.ok, "第一次必须装得进来").toBe(true);
  const second = await svc.fromZip();
  expect(second.canOverwrite, "第二次必须因为同名被拒、并给出覆盖入口").toBe(true);
  const covered = await svc.fromOverwrite();
  expect(covered.ok, "覆盖必须成功").toBe(true);
  expect(covered.backedUp, "覆盖过就必须带上 backedUp（那颗钮的依据）").toBe(true);
  return { notice: covered.notice };
}

describe("留档不无限堆：同一个技能只留最近 3 份（2026-12-12）", () => {
  it("已经有 4 份旧档时再覆盖一次 ⇒ 只剩 3 份，最旧的两份被删，回执说清清掉了几份", async () => {
    // 4 份「以前的」+ 这回新生成的一份 = 5 份，超出的两份按时间从旧到新删。
    for (const stamp of ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"])
      await seedBackup(`keep-me-${stamp}T00-00-00-000Z`);
    const zip = await writeZip("keep-me.zip", [
      { name: "keep-me/SKILL.md", text: skillMd("keep-me") }
    ]);

    const { notice } = await installThenOverwrite(zip);
    const names = await backupNames();
    expect(names).toHaveLength(SKILL_BACKUP_KEEP);
    // 最旧的两份没了，最近的两份还在，新生成的那份也在。
    const joined = names.join("\n");
    expect(joined).not.toContain("2026-01-01");
    expect(joined).not.toContain("2026-01-02");
    expect(joined).toContain("2026-01-03");
    expect(joined).toContain("2026-01-04");
    // 回执必须说清「清掉了 2 份」：盘上少了两个目录，用户有权知道是这套机制干的。
    expect(notice).toContain("已清掉更早的 2 份留档");
    expect(notice).toContain(`最多留 ${SKILL_BACKUP_KEEP} 份`);
  });

  it("`a` 的清理不碰 `a-b` 的留档：名字里带短横线的技能各留各的", async () => {
    // 这一条钉的是前缀判据的精确度：`a-b-2026-…` 逐字满足 `startsWith("a-")`，
    // 但它属于**另一个技能**，删掉就是替用户销毁了别人的唯一退路。
    for (const stamp of ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"])
      await seedBackup(`a-${stamp}T00-00-00-000Z`);
    await seedBackup("a-b-2026-01-01T00-00-00-000Z");
    // 少了时间戳那一段的目录也不是留档（正常不会出现，但判据必须咬住形状）。
    await seedBackup("a-notes");
    const zip = await writeZip("a.zip", [{ name: "a/SKILL.md", text: skillMd("a") }]);

    await installThenOverwrite(zip);
    const names = await backupNames();
    expect(names.filter((one) => one.startsWith("a-b-"))).toEqual(["a-b-2026-01-01T00-00-00-000Z"]);
    expect(names).toContain("a-notes");
    // `a` 自己的留档只剩 3 份（新生成的那份 + 01-03 + 01-04）。
    expect(names.filter((one) => /^a-\d{4}-\d{2}-\d{2}T/.test(one))).toHaveLength(
      SKILL_BACKUP_KEEP
    );
  });

  it("还没有超过上限时，回执里不出现「已清掉」那句（没做的事不报）", async () => {
    const zip = await writeZip("fresh.zip", [{ name: "fresh/SKILL.md", text: skillMd("fresh") }]);
    const { notice } = await installThenOverwrite(zip);
    expect(notice).not.toContain("已清掉");
    // 但留档本身照旧要给：那是「旧的那份在哪」的唯一入口。
    expect(notice).toContain("留档在");
  });
});

describe("打开留档目录：无参通道，路径由主进程拼（2026-12-12）", () => {
  it("打开的正是 `<技能根>/.backup`；目录不存在时先建一个空的再打开", async () => {
    const opened: string[] = [];
    const result = await openSkillBackup({
      globalSkillsDir: () => globalSkills,
      openPath: async (target) => {
        opened.push(target);
        return "";
      }
    });
    const expected = path.join(globalSkills, SKILL_BACKUP_DIR_NAME);
    expect(opened).toEqual([expected]);
    expect(result.ok).toBe(true);
    expect(result.notice).toContain(expected);
    // 建出来是空目录（不是文件），于是系统窗口打开后有东西可看。
    expect(await readdir(expected)).toEqual([]);
  });

  it("系统给的原因原样转达（不吞成一句「打不开」把人引回猜）", async () => {
    const result = await openSkillBackup({
      globalSkillsDir: () => globalSkills,
      openPath: async () => "Failed to open path"
    });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("Failed to open path");
    expect(result.notice).toContain("打不开留档目录");
  });

  it("全局技能目录没配好：拒，不猜一个目录去开", async () => {
    const opened: string[] = [];
    const result = await openSkillBackup({
      globalSkillsDir: () => null,
      openPath: async (target) => {
        opened.push(target);
        return "";
      }
    });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("全局技能目录没配好");
    expect(opened).toEqual([]);
  });

  it("这条通道是无参的，且登记在「没有参数」那份清单里", () => {
    // 无参是它的全部安全性：渲染层递不进路径，就没有「让系统去打开任意目录」这条路。
    expect(IPC_NO_ARG_CHANNELS).toContain(IPC_CHANNELS.skillsOpenBackup);
    const channels: string[] = [];
    registerSkillBackupOpenIpc((channel) => channels.push(channel), {
      globalSkillsDir: () => globalSkills,
      openPath: async () => ""
    });
    expect(channels).toEqual([IPC_CHANNELS.skillsOpenBackup]);
  });
});

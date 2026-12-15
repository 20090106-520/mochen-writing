import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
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
import { registerSkillRestoreBackupIpc, restoreSkillBackup } from "./skill-restore-backup.js";
import { rememberRestoreTargets, takeRestoreTargets } from "./skill-restore-memory.js";
import { SKILL_BACKUP_DIR_NAME } from "./skill-pack-write.js";

/**
 * 「恢复上一版」这一条（2026-12-13）。
 *
 * 它补的是「留档存在却不可用」：覆盖把旧目录挪进 `.backup/<名字>-<时间戳>/`，而用户没有任何
 * 入口把它拿回来（目录名带时间戳，手拷回去还得改名）。这一层钉住四件事：
 * ① 恢复之后 SKILL.md 真的是旧那一版，且覆盖后的那份进了**新的**留档目录、路径写进回执；
 * ② 再点一次拒绝（记忆取走即清空，这条通道只能回到刚才那一次覆盖）；
 * ③ 从没覆盖过时拒绝，不猜路径、不弹框；
 * ④ 越界的 backupDir（不在 `.backup` 之下）必须拒，且**盘上两处都没动**。
 *
 * 全部用真临时目录：这条通道做的就是 rename，mock 掉 fs 就等于把被测的那一步删了。
 */
let root = "";
let globalSkills = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-skill-restore-"));
  globalSkills = path.join(root, "skills");
  await mkdir(globalSkills, { recursive: true });
  // 记忆是模块级的：上一条用例留下的记录必须在这里清掉，否则「从没覆盖过」那条永远绿不了。
  takeRestoreTargets();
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

function skillMd(name: string, body: string): string {
  return `---\nname: ${name}\ndescription: 一句说明\n---\n${body}`;
}

/** 装旧版 → 装新版被同名拒 → 覆盖：走的是与用户点那几颗钮完全相同的那条链。 */
async function coverWithNewBody(dirName: string, oldBody: string, newBody: string): Promise<void> {
  const oldZip = await writeZip(`${dirName}-old.zip`, [
    { name: `${dirName}/SKILL.md`, text: skillMd(dirName, oldBody) }
  ]);
  expect((await service(oldZip).fromZip()).ok).toBe(true);
  const newZip = await writeZip(`${dirName}-new.zip`, [
    { name: `${dirName}/SKILL.md`, text: skillMd(dirName, newBody) }
  ]);
  const svc = service(newZip);
  const rejected = await svc.fromZip();
  expect(rejected.canOverwrite).toBe(true);
  const covered = await svc.fromOverwrite();
  expect(covered.ok).toBe(true);
  expect(covered.backedUp).toBe(true);
}

/** `.backup` 下此刻有哪些目录。 */
async function backupNames(): Promise<string[]> {
  const entries = await readdir(path.join(globalSkills, SKILL_BACKUP_DIR_NAME), {
    withFileTypes: true
  }).catch(() => []);
  return entries.map((entry) => entry.name).sort();
}

describe("恢复上一版：回到覆盖前那一份（2026-12-13）", () => {
  it("覆盖 → 恢复：SKILL.md 回到旧版，覆盖后的那份进了新留档且路径写在回执里", async () => {
    await coverWithNewBody("restore-me", "旧正文：只在这一版里有", "新正文：刚刚覆盖进去的");
    const before = await backupNames();

    const result = await restoreSkillBackup({ globalSkillsDir: () => globalSkills });
    expect(result.ok).toBe(true);

    // ① 正文回到旧的那一版：这一条是「恢复」这两个字的全部含义。
    const now = await readFile(path.join(globalSkills, "restore-me", "SKILL.md"), "utf8");
    expect(now).toContain("旧正文：只在这一版里有");
    expect(now).not.toContain("新正文：刚刚覆盖进去的");

    // ② 覆盖后的那份没有凭空消失，而是进了**新的**留档目录（想再换回去时它在那儿）。
    //    旧的那份已经被换回原位、离开 `.backup`，所以总数不变，名字换了一个。
    const after = await backupNames();
    expect(after).not.toEqual(before);
    const fresh = after.filter((one) => /^restore-me-\d{4}-/.test(one) && !before.includes(one));
    expect(fresh).toHaveLength(1);
    const freshBody = await readFile(
      path.join(globalSkills, SKILL_BACKUP_DIR_NAME, fresh[0]!, "SKILL.md"),
      "utf8"
    );
    expect(freshBody).toContain("新正文：刚刚覆盖进去的");

    // ③ 回执说清三件事：恢复了谁、回到哪个时间点、覆盖后的那份在哪。
    expect(result.notice).toContain("恢复了 1 个技能");
    expect(result.notice).toContain("restore-me");
    expect(result.notice).toContain("回到 ");
    expect(result.notice).toContain(fresh[0]!);
  });

  it("再点一次：拒绝（记忆取走即清空，这条通道只能回到刚才那一次覆盖）", async () => {
    await coverWithNewBody("once-only", "旧", "新");
    const first = await restoreSkillBackup({ globalSkillsDir: () => globalSkills });
    expect(first.ok).toBe(true);

    const second = await restoreSkillBackup({ globalSkillsDir: () => globalSkills });
    expect(second.ok).toBe(false);
    expect(second.notice).toContain("还没有覆盖过");
    // 第二次拒绝时不能再动盘：正文还是刚刚恢复回来的旧那一版。
    const now = await readFile(path.join(globalSkills, "once-only", "SKILL.md"), "utf8");
    expect(now).toContain("旧");
  });

  it("这一次会话从没覆盖过：拒绝，且不猜任何路径", async () => {
    const result = await restoreSkillBackup({ globalSkillsDir: () => globalSkills });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("还没有覆盖过");
    expect(result.notice).not.toContain(globalSkills);
  });

  it("越界：backupDir 不在 `.backup` 之下时拒绝，且盘上两处内容都没动", async () => {
    // 造一份「记忆」指向 `.backup` 之外：渲染层递不进路径，但记忆本身也是不可信输入
    // （比如以后有人从别处恢复一条记录），所以恢复那一步必须再判一次。
    const outside = path.join(root, "outside-backup");
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(outside, "SKILL.md"), "越界的那一份", "utf8");
    await mkdir(path.join(globalSkills, "victim"), { recursive: true });
    await writeFile(path.join(globalSkills, "victim", "SKILL.md"), "现在盘上的那一份", "utf8");
    rememberRestoreTargets([{ dirName: "victim", backupDir: outside }]);

    const result = await restoreSkillBackup({ globalSkillsDir: () => globalSkills });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("不在");
    expect(result.notice).toContain(SKILL_BACKUP_DIR_NAME);
    // 两处都原封不动：越界被拒时绝不能是「先挪了一半才发现不对」。
    expect(await readFile(path.join(outside, "SKILL.md"), "utf8")).toBe("越界的那一份");
    expect(await readFile(path.join(globalSkills, "victim", "SKILL.md"), "utf8")).toBe(
      "现在盘上的那一份"
    );
    expect(await backupNames()).toEqual([]);
  });
});

describe("恢复上一版是一条无参通道（2026-12-13）", () => {
  it("登记在「没有参数」那份清单里，注册的名字就是 skills:restore-backup", () => {
    expect(IPC_NO_ARG_CHANNELS).toContain(IPC_CHANNELS.skillsRestoreBackup);
    const channels: string[] = [];
    registerSkillRestoreBackupIpc((channel) => channels.push(channel), {
      globalSkillsDir: () => globalSkills
    });
    expect(channels).toEqual([IPC_CHANNELS.skillsRestoreBackup]);
  });
});

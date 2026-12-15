import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IPC_CHANNELS } from "@mochen/contracts";
import { argRulesFor, IPC_NO_ARG_CHANNELS } from "./ipc-guard.js";
import {
  listSkillBackups,
  registerSkillBackupListIpc,
  restoreSkillBackupAt
} from "./skill-backup-list.js";
import { SKILL_BACKUP_DIR_NAME } from "./skill-pack-write.js";

/**
 * 「按版本挑留档恢复」（2026-12-13）。
 *
 * 「恢复上一版」只认本次会话最近一次覆盖（主进程内存记忆）；进程重启之后、或者用户想回到
 * 更早的一版，就只有这一条路。全部用真临时目录：这条通路做的就是 rename，mock 掉 fs
 * 等于把被测的那一步删了。
 *
 * 这里同时钉住那条「别再犯前缀误伤」的规矩：技能 `a` 与 `a-b` 的留档必须各归各的,
 * 拆名字只能靠「从尾部抓时间戳」，不能靠 `startsWith`。
 */
let root = "";
let skills = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-backup-list-"));
  skills = path.join(root, "skills");
  await mkdir(skills, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 在 `.backup` 下造一份留档：`files` 里每一条都写成文本文件（第一条通常是 SKILL.md）。 */
async function backup(name: string, files: string[]): Promise<void> {
  const dir = path.join(skills, SKILL_BACKUP_DIR_NAME, name);
  for (const rel of files) {
    await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await writeFile(path.join(dir, rel), `${name} 的 ${rel}`, "utf8");
  }
}

const deps = () => ({ globalSkillsDir: () => skills });

describe("留档清单：分组、排序、文件数（2026-12-13）", () => {
  it("两个技能各 2 份：按技能名分组、组内时间新→旧，文件数含 SKILL.md", async () => {
    await backup("a-2026-12-13T01-10-16-000Z", ["SKILL.md", "references/x.md"]);
    await backup("a-2026-12-14T02-00-00-000Z", ["SKILL.md"]);
    await backup("a-b-2026-12-13T03-00-00-000Z", ["SKILL.md", "notes/y.md"]);
    await backup("a-b-2026-12-12T03-00-00-000Z", ["SKILL.md"]);

    const result = await listSkillBackups(deps());
    expect(result.ok).toBe(true);
    expect(result.notice).toBe("");
    // 名字里的短横线全归技能名：`a` 的两份不会被算到 `a-b` 头上，反之亦然。
    expect(result.entries.map((one) => [one.dirName, one.stamp, one.files])).toEqual([
      ["a", "2026-12-14 02:00:00", 1],
      ["a", "2026-12-13 01:10:16", 2],
      ["a-b", "2026-12-13 03:00:00", 2],
      ["a-b", "2026-12-12 03:00:00", 1]
    ]);
    // 留档目录名原样给出来：恢复时就是靠它挑中这一份。
    expect(result.entries[0]?.backupName).toBe("a-2026-12-14T02-00-00-000Z");
  });

  it("`.backup` 还不存在：ok + 空表 + 一句「还没有任何留档」", async () => {
    const result = await listSkillBackups(deps());
    expect(result.ok).toBe(true);
    expect(result.entries).toEqual([]);
    expect(result.notice).toContain("还没有任何留档");
  });
});

describe("按版本恢复：只认清单里真实存在的那一条（2026-12-13）", () => {
  it("清单里没有那个 backupName：拒，且盘上什么都没动", async () => {
    await backup("a-2026-12-13T01-10-16-000Z", ["SKILL.md"]);
    await mkdir(path.join(skills, "a"), { recursive: true });
    await writeFile(path.join(skills, "a", "SKILL.md"), "现在盘上的那一份", "utf8");

    const result = await restoreSkillBackupAt(
      { dirName: "a", backupName: "a-2026-13-99T99-99-99-999Z" },
      deps()
    );
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("清单里没有这一份");
    // 拒的时候两边都不能动：技能目录还在原处，留档也还在 `.backup` 里。
    expect(await readFile(path.join(skills, "a", "SKILL.md"), "utf8")).toBe("现在盘上的那一份");
    expect(await readdir(path.join(skills, SKILL_BACKUP_DIR_NAME))).toEqual([
      "a-2026-12-13T01-10-16-000Z"
    ]);
  });

  it("递一个越界路径（backupName 里带 ../）：枚举里找不到，拒，盘上不动", async () => {
    await backup("a-2026-12-13T01-10-16-000Z", ["SKILL.md"]);
    await writeFile(path.join(root, "outside-SKILL.md"), "越界", "utf8");

    const result = await restoreSkillBackupAt(
      { dirName: "a", backupName: `../${"a-2026-12-13T01-10-16-000Z"}` },
      deps()
    );
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("清单里没有这一份");
    expect(await readdir(path.join(skills, SKILL_BACKUP_DIR_NAME))).toEqual([
      "a-2026-12-13T01-10-16-000Z"
    ]);
    expect(await readFile(path.join(root, "outside-SKILL.md"), "utf8")).toBe("越界");
  });

  it("恢复某一版：内容回到那一版，换下来的那份进了新留档，回执照实说清", async () => {
    await backup("a-2026-12-13T01-10-16-000Z", ["SKILL.md", "references/x.md"]);
    await mkdir(path.join(skills, "a"), { recursive: true });
    await writeFile(path.join(skills, "a", "SKILL.md"), "新那一版", "utf8");

    const result = await restoreSkillBackupAt(
      { dirName: "a", backupName: "a-2026-12-13T01-10-16-000Z" },
      deps()
    );
    expect(result.ok).toBe(true);
    expect(await readFile(path.join(skills, "a", "SKILL.md"), "utf8")).toBe(
      "a-2026-12-13T01-10-16-000Z 的 SKILL.md"
    );
    // 换下来的那一版没有凭空消失：它成了新的一份留档，路径写在回执里。
    const left = await readdir(path.join(skills, SKILL_BACKUP_DIR_NAME));
    expect(left).toHaveLength(1);
    const fresh = left[0]!;
    expect(fresh).toMatch(/^a-\d{4}-\d{2}-\d{2}T/);
    expect(
      await readFile(path.join(skills, SKILL_BACKUP_DIR_NAME, fresh, "SKILL.md"), "utf8")
    ).toBe("新那一版");
    expect(result.notice).toContain("回到 2026-12-13 01:10:16 那一版");
    expect(result.notice).toContain(fresh);
  });
});

describe("两条通道的形状（2026-12-13）", () => {
  it("清单那条无参、按版本恢复那条有两个字符串形状的规则，且注册的就是这两条", () => {
    expect(IPC_NO_ARG_CHANNELS).toContain(IPC_CHANNELS.skillsListBackups);
    // 有参那条**不能**进无参清单：它确实要两个名字，进那份清单等于说它不收参数。
    expect(IPC_NO_ARG_CHANNELS).not.toContain(IPC_CHANNELS.skillsRestoreBackupAt);
    const rules = argRulesFor(IPC_CHANNELS.skillsRestoreBackupAt);
    expect(rules).toHaveLength(2);
    expect(rules[0]!(123, 0)).not.toBeNull();
    expect(rules[0]!("a", 0)).toBeNull();
    const channels: string[] = [];
    registerSkillBackupListIpc((channel) => channels.push(channel), deps());
    expect(channels).toEqual([IPC_CHANNELS.skillsListBackups, IPC_CHANNELS.skillsRestoreBackupAt]);
  });
});

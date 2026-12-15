/**
 * 「按版本挑留档恢复」这一条（2026-12-13）：先列，再挑一份换回来。
 *
 * 【要补的是哪个洞】`skill-restore-backup.ts` 那条只认**本次会话最近一次覆盖**（主进程内存记忆）。
 * 进程重启之后，或用户想回到更早的一版，那条路就断了；而 `.backup` 里的目录名带时间戳，
 * 手动拷回去还得改名（改错了扫描器就认不出它）。留档存在却不可用，等于没留。
 *
 * 【两条通道的分工与安全边界】
 * - `skills:list-backups` **无参**：枚举 `<技能根>/.backup` 这一层，返回「技能名 + 留档目录名 +
 *   人话时间 + 文件数」。渲染层拿到的是名字，不是一堆可以拼的路径。
 * - `skills:restore-backup-at` **有参但只有两个名字**：主进程收到之后**重新枚举一遍**，
 *   只接受枚举里真实存在的那一条；再各过一道 `marketTargetDir`（目录名）与
 *   `isPathUnderRoot`（留档必须落在 `.backup` 之下）。所以这两个字符串说不出一个盘上
 *   不存在的目标，更说不出一个 `.backup` 外的路径——渲染层永远不决定动哪儿。
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  marketTargetDir,
  type RestoreSkillBackupResult,
  type SkillBackupEntry,
  type SkillBackupListResult
} from "@mochen/contracts";
import { isPathUnderRoot, listSkillFiles } from "@mochen/fs-store";
import { handleTrusted } from "./ipc-guard.js";
import { restoreReceipt, stampText, swapBack } from "./skill-backup-swap.js";
import { findSkillFile } from "./skill-pack-names.js";
import { SKILL_BACKUP_DIR_NAME } from "./skill-pack-write.js";

/** 与其它 registerXxxIpc 同款的窄句柄（装配层传 ipcMain.handle，测试传注册表）。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

export interface SkillBackupListDeps {
  /** 全局技能根；没配好返回 null（与导入/恢复同一条判据，不猜一个目录去读）。 */
  globalSkillsDir: () => string | null;
}

/** 渲染层能说的全部：两个名字（技能目录名 + 留档目录名），别的一概不递。 */
export interface SkillBackupTarget {
  dirName: string;
  backupName: string;
}

/**
 * 从留档目录名里拆出「技能名 + 时间戳」，拆不出就回 `null`。
 *
 * 【为什么用正则从尾部抓时间戳，而不是 `startsWith(skill + "-")`】技能名本身可能带短横线
 * （`a` 与 `a-b` 同时存在时，按前缀判会把 `a-b-<stamp>` 也算成 `a` 的留档）——
 * 2026-12-12 那次清理就踩过这个坑。时间戳形状固定，`.*` 取**最长**前缀正好把
 * 名字里的短横线全部留给技能名，两边互不误伤。
 */
function parseBackupName(name: string): { dirName: string; stamp: string } | null {
  const hit = /^(.*)-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)$/.exec(name);
  if (hit === null || hit[1] === "") return null;
  return { dirName: hit[1]!, stamp: hit[2]! };
}

/** 一份留档里有几个文件：文本文件逐个算，SKILL.md 单独补（`listSkillFiles` 不收入口文件）。 */
async function countFiles(backupRoot: string, backupName: string): Promise<number> {
  const texts = await listSkillFiles(backupRoot, backupName);
  const entry = await findSkillFile(path.join(backupRoot, backupName));
  return texts.length + (entry === null ? 0 : 1);
}

/**
 * 枚举留档。
 *
 * 排序就是界面的分组：先按技能名，再按时间**新 → 旧**。时间戳是定宽字符串
 * （`2026-12-13T01-10-16-123Z`），字典序与时间序一致——所以不解析成日期再比，
 * 少一处「解析失败该排哪儿」的岔路。
 */
export async function listSkillBackups(deps: SkillBackupListDeps): Promise<SkillBackupListResult> {
  const root = deps.globalSkillsDir();
  if (root === null || root.trim() === "")
    return { ok: false, notice: "列不出留档：全局技能目录没配好。", entries: [] };
  const backupRoot = path.join(root, SKILL_BACKUP_DIR_NAME);
  const dirs = await readdir(backupRoot, { withFileTypes: true }).catch(() => null);
  if (dirs === null) return { ok: true, notice: "这个技能库还没有任何留档。", entries: [] };
  const entries: SkillBackupEntry[] = [];
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    const parsed = parseBackupName(dir.name);
    // 不像我们起的名字（用户手放的目录、别的工具写的）：不列。列进去就意味着「恢复」会给它动 rename。
    if (parsed === null) continue;
    entries.push({
      dirName: parsed.dirName,
      backupName: dir.name,
      stamp: stampText(parsed.stamp),
      files: await countFiles(backupRoot, dir.name)
    });
  }
  entries.sort((one, other) => {
    if (one.dirName !== other.dirName) return one.dirName < other.dirName ? -1 : 1;
    return one.backupName < other.backupName ? 1 : -1;
  });
  return {
    ok: true,
    notice: entries.length === 0 ? "这个技能库还没有任何留档。" : "",
    entries
  };
}

/**
 * 把**指定的**那一份换回来（2026-12-13）。
 *
 * 顺序即安全边界：先重新枚举（「盘上真有这一条」是唯一可信的来源），再校验名字与落点，
 * 最后才动盘。任何一步不过都回一句中文、**盘上什么都没动**——半批恢复的盘面最难收拾。
 */
export async function restoreSkillBackupAt(
  target: SkillBackupTarget,
  deps: SkillBackupListDeps
): Promise<RestoreSkillBackupResult> {
  const root = deps.globalSkillsDir();
  if (root === null || root.trim() === "")
    return { ok: false, notice: "恢复不了：全局技能目录没配好。" };
  const listed = await listSkillBackups(deps);
  if (!listed.ok) return { ok: false, notice: listed.notice };
  const chosen = listed.entries.find(
    (one) => one.dirName === target.dirName && one.backupName === target.backupName
  );
  if (chosen === undefined)
    return {
      ok: false,
      notice: "恢复不了：留档清单里没有这一份（可能刚被别处删掉或换回去了）。盘上什么都没动。"
    };
  const dir = marketTargetDir(root, chosen.dirName);
  if (dir === null)
    return {
      ok: false,
      notice: `恢复不了：「${chosen.dirName}」不是合法的技能目录名。盘上什么都没动。`
    };
  const backupRoot = path.join(root, SKILL_BACKUP_DIR_NAME);
  const backupDir = path.join(backupRoot, chosen.backupName);
  // 枚举已经保证了「这一条就在 .backup 这一层」，这里仍再判一次：这条通路唯一的写盘依据
  // 就是它，而 `isPathUnderRoot` 是 realpath 级的（看得穿软链），比字符串前缀可信。
  if (!(await isPathUnderRoot(backupDir, backupRoot)))
    return {
      ok: false,
      notice: `恢复不了：留档不在 ${backupRoot} 之下（${chosen.backupName}）。盘上什么都没动。`
    };
  const restored = await swapBack(root, backupRoot, {
    dir,
    dirName: chosen.dirName,
    backupDir
  });
  return { ok: true, notice: restoreReceipt([restored]) };
}

/** 注册这两条：清单无参；按版本恢复只收两个名字（形状表在 ipc-guard 的 `id()` 两道）。 */
export function registerSkillBackupListIpc(handle: Handler, deps: SkillBackupListDeps): void {
  const deny = (info: { message: string }): SkillBackupListResult => ({
    ok: false,
    notice: info.message,
    entries: []
  });
  handleTrusted(handle, IPC_CHANNELS.skillsListBackups, () => listSkillBackups(deps), { deny });
  handleTrusted(
    handle,
    IPC_CHANNELS.skillsRestoreBackupAt,
    (_event: unknown, dirName: string, backupName: string) =>
      restoreSkillBackupAt({ dirName, backupName }, deps),
    {
      deny: (info): RestoreSkillBackupResult => ({ ok: false, notice: info.message })
    }
  );
}

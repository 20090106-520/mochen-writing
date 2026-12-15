/**
 * 「恢复上一版」这一条（2026-12-13）：把覆盖前那一版从 `.backup` 里换回来。
 *
 * 【要解决的到底是哪一步】覆盖时旧目录被挪进 `<技能根>/.backup/<名字>-<时间戳>/`，
 * 但用户没有任何入口把它拿回来：目录名带时间戳，手动拷回去还得改名，而改名这一步
 * 一旦错了（少个后缀、多个后缀）扫描器就认不出它。留档存在却不可用，等于没留。
 *
 * 【为什么渲染层递不进任何东西】恢复谁、从哪一份恢复，全在主进程本次会话的记忆里
 * （见 `skill-restore-memory.ts`）。通道无参之后，渲染层连「从 D 盘那个目录恢复」都说不出来
 * ——否则这颗钮就是一条「把任意目录搬进技能库」的旁路。
 *
 * 【为什么恢复前还要把当前这一版也留档】恢复也是一次「换版本」：用户按错了、或者
 * 看了一眼旧版又想要新版，手里得有新版那一份。所以顺序是——当前目录先挪成一份新留档
 * （同样受「最多留 3 份」约束），再把旧留档 rename 回原位。回执把新留档路径写出来，
 * 就是为了「再换回去」这一步有据可依。
 */
import path from "node:path";
import { IPC_CHANNELS, marketTargetDir, type RestoreSkillBackupResult } from "@mochen/contracts";
import { isPathUnderRoot } from "@mochen/fs-store";
import { handleTrusted } from "./ipc-guard.js";
import { restoreReceipt, swapBack, type Restored } from "./skill-backup-swap.js";
// 「路径在不在」与导入那边是同一份判据（2026-12-13 合并）：两处各写一份三行 `stat`，
// 改一处忘一处就会出现「一边说在、一边说不在」——而这条通路正是靠它决定动不动的。
import { exists } from "./skill-pack-names.js";
import { takeRestoreTargets } from "./skill-restore-memory.js";
import { SKILL_BACKUP_DIR_NAME } from "./skill-pack-write.js";

/** 与其它 registerXxxIpc 同款的窄句柄（装配层传 ipcMain.handle，测试传注册表）。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

export interface SkillRestoreBackupDeps {
  /** 全局技能根；没配好返回 null（与导入同一条判据，不猜一个目录去动）。 */
  globalSkillsDir: () => string | null;
}

export async function restoreSkillBackup(
  deps: SkillRestoreBackupDeps
): Promise<RestoreSkillBackupResult> {
  // 先取走记忆（取走即清空）：这条通道只能回到「刚才那一次覆盖」。
  // 放在最前面是刻意的——哪怕下面因为盘面不对而失败，也不该让用户以为「还能再点一次试试」。
  const targets = takeRestoreTargets();
  if (targets.length === 0)
    return {
      ok: false,
      notice: "这一次会话里还没有覆盖过技能，没有可以恢复的上一版。"
    };
  const root = deps.globalSkillsDir();
  if (root === null || root.trim() === "")
    return { ok: false, notice: "恢复不了：全局技能目录没配好。" };
  const backupRoot = path.join(root, SKILL_BACKUP_DIR_NAME);
  // 先全判、再动手：只要有一份不合格就整批不动。
  // 半批恢复成功的盘面最难收拾（一半旧一半新），而用户没法从这里看出混了哪几份。
  // 两条判据都不是新写的：目录名过 `marketTargetDir`，留档路径过 `isPathUnderRoot`
  // （realpath 级，看得穿软链）——记忆里的字符串同样是不可信输入，照样要判。
  const checked: { dir: string; dirName: string; backupDir: string }[] = [];
  for (const one of targets) {
    const dir = marketTargetDir(root, one.dirName);
    if (dir === null)
      return {
        ok: false,
        notice: `恢复不了：「${one.dirName}」不是合法的技能目录名。盘上什么都没动。`
      };
    if (!(await isPathUnderRoot(one.backupDir, backupRoot)))
      return {
        ok: false,
        notice: `恢复不了：留档不在 ${backupRoot} 之下（${one.backupDir}）。盘上什么都没动。`
      };
    if (!(await exists(one.backupDir)))
      return {
        ok: false,
        notice: `恢复不了：那份留档已经不在那儿了（${one.backupDir}）。盘上什么都没动。`
      };
    checked.push({ dir, dirName: one.dirName, backupDir: one.backupDir });
  }
  const done: Restored[] = [];
  for (const one of checked) done.push(await swapBack(root, backupRoot, one));
  return { ok: true, notice: restoreReceipt(done) };
}

/** 注册这一条无参通道。被闸挡下时照契约回一句中文（那颗钮也是 await 后按 ok 分支的）。 */
export function registerSkillRestoreBackupIpc(handle: Handler, deps: SkillRestoreBackupDeps): void {
  handleTrusted(handle, IPC_CHANNELS.skillsRestoreBackup, () => restoreSkillBackup(deps), {
    deny: (info): RestoreSkillBackupResult => ({ ok: false, notice: info.message })
  });
}

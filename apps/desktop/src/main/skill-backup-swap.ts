/**
 * 留档的「版本对换」那一段（2026-12-13 从「恢复上一版」里抽出来）。
 *
 * 【为什么抽】现在有两条恢复通路：本次会话的「恢复上一版」（记忆里那几份）与
 * 「按版本恢复」（用户从清单里挑一份）。两者要做的事一字不差：当前这一版先挪成新留档
 * （同样受「最多 3 份」约束），再把选中的那份 rename 回原位；回执也要说同样的三件事。
 * 复制一份就会有两套「先挪谁、后挪谁、什么时候清理」的判断——而这里的顺序每一步都踩过坑。
 *
 * 【为什么在这里、不在 skill-pack-import-service.ts】那份已经贴死 800 行预算；
 * 而且这段与「按包写盘」无关，它只认两个目录。
 */
import { mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { exists } from "./skill-pack-names.js";
import { pruneBackups } from "./skill-pack-write.js";

/** 恢复成功的一份：回执要说的三件事（回到哪一版、新版留在哪）都在这里。 */
export interface Restored {
  dirName: string;
  /** 被换回来的那份留档的原路径（已挪回原位，这里只剩「哪一段时间戳」有用）。 */
  backupDir: string;
  /** 恢复前那一版（也就是被换下来的那份）现在留在哪；`null`＝它本来就不在盘上，没得留。 */
  newBackup: string | null;
}

/**
 * 一次版本对换：当前目录 → 新留档，选中的留档 → 原位。
 *
 * 顺序不能反：先把当前这一版挪走，`rename` 回原位才不会撞上一个还占着名字的目录。
 * `pruneBackups` 放在 rename 回原位之前调用，是因为它清的只是**更早**的那几份，
 * 刚挪出来的这一份不受影响（与覆盖那条路的次序一致）。
 */
export async function swapBack(
  root: string,
  backupRoot: string,
  one: { dir: string; dirName: string; backupDir: string }
): Promise<Restored> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const newBackup = path.join(backupRoot, `${one.dirName}-${stamp}`);
  // 当前目录不在（用户自己删过、或恢复的是一份早就没了的技能）：没有可留的，直接换回来。
  const hasCurrent = await exists(one.dir);
  if (hasCurrent) {
    await mkdir(backupRoot, { recursive: true });
    await rename(one.dir, newBackup);
    await pruneBackups(root, one.dirName);
  }
  await rename(one.backupDir, one.dir);
  return {
    dirName: one.dirName,
    backupDir: one.backupDir,
    newBackup: hasCurrent ? newBackup : null
  };
}

/**
 * 恢复回执那一句话（2026-12-13）。
 *
 * 三件事一件都不能省：**恢复了谁**（可能一次好几份）、**回到哪个时间点**（留档名带时间戳，
 * 用户心里要有个「这是哪一版」）、**换下来的那份现在在哪**（他很可能只是想看一眼旧版，
 * 然后换回去——没有这个路径，那颗钮就只是一次单向的后悔）。
 */
export function restoreReceipt(done: readonly Restored[]): string {
  const lines = done.map((one) => {
    const back = `${one.dirName}：回到 ${stampText(one.backupDir)} 那一版`;
    return one.newBackup === null
      ? `· ${back}（换下来的那份当时已经不在盘上，没有留档）`
      : `· ${back}；换下来的那份留着：${one.newBackup}`;
  });
  return (
    `恢复了 ${done.length} 个技能：\n${lines.join("\n")}\n` +
    "想再换回去：把上面那个目录的名字改回原名，或者把那个包再导一次。"
  );
}

/**
 * 把目录名里那段时间戳说成人话（`a-2026-12-13T08-20-31-123Z` → `2026-12-13 08:20:31`）。
 *
 * 认不出这个形状就原样回传入的字符串：宁可多给一串路径，也不要替用户编一个时间出来。
 * 传整个路径也行——它是在字符串里找时间戳，不要求开头对齐（清单那份就只传时间戳本身）。
 */
export function stampText(value: string): string {
  const hit = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(value);
  return hit === null ? value : `${hit[1]} ${hit[2]}:${hit[3]}:${hit[4]}`;
}

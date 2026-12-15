/**
 * 「上一次覆盖之前那一版在哪儿」——本次会话的记忆（2026-12-13）。
 *
 * 【为什么不落盘】它只对「刚刚那一次覆盖」有意义。进程重启之后，用户要的已经不是
 * 「撤销刚才那一下」，而是自己去 `.backup` 里挑一版（那颗「打开留档目录」就是为此）。
 * 落盘只会留下一份没人清理、也没人说得清是什么时候写的状态。
 *
 * 【为什么单独一份文件，而不是塞进旁边那两份】「记」由 `skill-pack-result.ts` 的 `summarize`
 * 做（只有它看得到**整批**结果），「用」由 `skill-restore-backup.ts` 做（它要动盘）。
 * 直接放进任何一边都会和那份互相 import 成环（`skill-pack-result` → `skill-pack-write`
 * → `skill-pack-result` 这条链已经在了）。这份文件只认一个结构体，什么都不 import。
 */

/** 一次覆盖里的一份：恢复要用的全部信息（都不进 IPC 参数）。 */
export interface RestoreTarget {
  /** 技能目录名。恢复时还要过一遍 `marketTargetDir` 才拼路径（不信任记忆里的字符串）。 */
  dirName: string;
  /** 覆盖前那一版现在躺在哪（`<技能根>/.backup/<名字>-<时间戳>`）；恢复时要判它真在 `.backup` 之下。 */
  backupDir: string;
}

/** 会话里的那一份记忆；空表＝这一次会话还没有可恢复的覆盖。 */
let lastTargets: RestoreTarget[] = [];

/**
 * 记下「这一批覆盖涉及了谁、旧版各自在哪」（整批替换，不是追加）。
 *
 * 【为什么整批替换】恢复要回到的是**这一批**覆盖之前。连着覆盖两次时，把上一次的记录留着，
 * 会让「恢复上一版」变成「恢复到不知道哪一次」——用户点一下，回来的是两个版本混在一起的盘面。
 */
export function rememberRestoreTargets(targets: readonly RestoreTarget[]): void {
  lastTargets = [...targets];
}

/**
 * 取走记忆（**取走即清空**）。空表＝没有可恢复的对象。
 *
 * 【为什么取走就清空】它只能回答「回到刚才那一次覆盖之前」，不是一台时光机：
 * 留着记忆，用户连点两次就会得到第二次「恢复」（那时留档已经换过一次，回来的是错的那一份）。
 */
export function takeRestoreTargets(): RestoreTarget[] {
  const taken = lastTargets;
  lastTargets = [];
  return taken;
}

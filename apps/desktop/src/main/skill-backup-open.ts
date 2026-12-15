/**
 * 「打开留档目录」这一条（2026-12-12）。
 *
 * 【为什么单独一份文件】导入服务那一份已经贴着 800 行预算（`tools/check-source-line-budget.mjs`），
 * 而这件事与「怎么解包、怎么写盘」一点关系都没有：它只做两步——拼出 `<全局技能根>/.backup`，
 * 交给系统去打开。
 *
 * 【为什么渲染层递不进一个路径】要打开的是**留档目录**，而它在哪儿只有主进程知道
 * （`<appData>/…/skills` 这一处全仓只许拼一次，借只读那套的 `dirOf("global")`）。
 * 通道无参之后，渲染层连「打开 D 盘那个目录」都说不出来——否则这颗钮就是一条
 * 「让系统去打开任意目录」的旁路。
 *
 * 【目录不存在时：建一个空的再打开（二选一里的这一支）】`shell.openPath` 在目标不存在时
 * 只回一个错误串，界面上什么都不会发生——用户点的是「打开留档目录」，点了却毫无动静，
 * 看起来就像这颗钮坏了。建一个空目录再打开，他至少看得见「这里现在是空的」。
 * `.backup` 是点开头的目录，扫描器（`scanSkills`）本来就跳过它，不会凭空多出一份技能。
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { IPC_CHANNELS, type SkillBackupOpenResult } from "@mochen/contracts";
import { handleTrusted } from "./ipc-guard.js";
import { SKILL_BACKUP_DIR_NAME } from "./skill-pack-write.js";

/** 与其它 registerXxxIpc 同款的窄句柄（装配层传 ipcMain.handle，测试传注册表）。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

export interface SkillBackupOpenDeps {
  /** 全局技能根；没配好返回 null（与导入服务同一条判据，不猜一个目录去开）。 */
  globalSkillsDir: () => string | null;
  /**
   * 打开一个目录（Electron 的 `shell.openPath`）。**由装配层注进来**：这一份文件在用例里
   * 被直接 import，顶层 `import { shell } from "electron"` 会让每条用例先撞上
   * 「electron 在 node 里不存在」。返回空串＝打开成功（Electron 自己的约定）。
   */
  openPath: (target: string) => Promise<string>;
}

export async function openSkillBackup(deps: SkillBackupOpenDeps): Promise<SkillBackupOpenResult> {
  const root = deps.globalSkillsDir();
  if (root === null || root.trim() === "")
    return { ok: false, notice: "打不开留档目录：全局技能目录没配好。" };
  const dir = path.join(root, SKILL_BACKUP_DIR_NAME);
  // 建不出来（权限、只读盘）不算致命：照样让 openPath 去试，它会给出自己那句话。
  await mkdir(dir, { recursive: true }).catch(() => undefined);
  const problem = await deps
    .openPath(dir)
    .catch((err: unknown) => (err instanceof Error ? err.message : String(err)));
  // 非空串是系统给的原因：原样转达，不翻译成一句「打不开」把人引回猜。
  if (problem === "") return { ok: true, notice: `已打开留档目录：${dir}` };
  return { ok: false, notice: `打不开留档目录（${dir}）：${problem}` };
}

/** 注册这一条无参通道。被闸挡下时照契约回一句中文（那颗钮也是 await 后按 ok 分支的）。 */
export function registerSkillBackupOpenIpc(handle: Handler, deps: SkillBackupOpenDeps): void {
  handleTrusted(handle, IPC_CHANNELS.skillsOpenBackup, () => openSkillBackup(deps), {
    deny: (info): SkillBackupOpenResult => ({ ok: false, notice: info.message })
  });
}

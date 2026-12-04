import { IPC_CHANNELS } from "@mochen/contracts";
import type { DenyInfo } from "./ipc-guard.js";

/**
 * 回收站三条（2026-10-10；彻底删除 2026-12-01）被挡时照各自契约的失败档回话：
 * 调用点都按 `result.ok` 分支，抛错会让回收站那一行悬在 await 上。
 *
 * 单独住一份而不是塞回 ipc-guard.ts：那张总表已经贴着 800 行硬预算，
 * 而这三条的回话形状只与回收站契约有关，与别的通道不共享任何判定。
 */
const trashDeny =
  (reason: "no-book" | "not-found") =>
  (info: DenyInfo): unknown => ({
    ok: false,
    reason,
    message: info.message
  });

export const TRASH_DENY_REPLIES: Record<string, (info: DenyInfo) => unknown> = {
  [IPC_CHANNELS.trashList]: trashDeny("no-book"),
  [IPC_CHANNELS.trashRestore]: trashDeny("not-found"),
  [IPC_CHANNELS.trashPurge]: trashDeny("not-found")
};

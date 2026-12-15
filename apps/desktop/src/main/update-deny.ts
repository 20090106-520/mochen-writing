import { IPC_CHANNELS } from "@mochen/contracts";
import type { DenyInfo } from "./ipc-guard.js";

/**
 * 更新两条（检查 2026-10-10 / 下载安装 2026-12-12）被挡时的回话。
 * 两条都没有参数，所以只会因形状闸而挡；挡下时必须照各自契约的 error 档回一句，
 * 否则「关于」页那颗按钮就悬死在 await 上。
 *
 * 单独住一份而不是塞回 ipc-guard.ts：那张总表贴着 800 行硬预算，
 * 而这两条的回话形状只与更新契约有关，与别的通道不共享任何判定（同 `trash-deny.ts`）。
 */
const updateDeny = (info: DenyInfo): unknown => ({
  status: "error",
  version: "",
  latestVersion: null,
  note: info.message
});

export const UPDATE_DENY_REPLIES: Record<string, (info: DenyInfo) => unknown> = {
  [IPC_CHANNELS.updateCheck]: updateDeny,
  [IPC_CHANNELS.updateInstall]: updateDeny
};

import type { RendererApi } from "@mochen/contracts";

/**
 * 设置备份两条通道的「不许被调到」桩（2026-12-03）。
 *
 * 各 store 用例的假 `window.mochen` 必须逐条实现 RendererApi；这两条与它们要测的路径无关，
 * 所以抽一份共享桩：谁真在用例里导出/导入设置，就当场喊出来，而不是静默回一个假结果。
 */
export const settingsBackupApiStub = {
  settingsBackupExport: async () => {
    throw new Error("这条用例不该导出设置备份");
  },
  settingsBackupImportProvider: async () => {
    throw new Error("这条用例不该导入设置备份");
  }
} satisfies Pick<RendererApi, "settingsBackupExport" | "settingsBackupImportProvider">;

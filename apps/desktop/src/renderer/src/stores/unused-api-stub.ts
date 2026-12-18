import { createDefaultWorkspaceAgentPrompts, type RendererApi } from "@mochen/contracts";

/**
 * 「这条用例不该走到」的几条通道的共享桩（2026-12-14 由 settings-backup-api-stub 扩成）。
 *
 * 各 store 用例的假 `window.mochen` 必须逐条实现 RendererApi，而这些通道与它们要测的路径无关。
 * 抽一份共享桩的理由是**一处判据**：谁真在用例里导出/导入设置、贴/读/删壁纸，就该当场看见，
 * 而不是每个用例各写一份、各写一个假结果。
 *
 * 【为什么设置备份两条是抛错、壁纸三条是回「没有」】两类通道的"正常被调到"概率不同：
 * 设置备份在 store 用例里**根本无从触发**，被调到就是用例写错了；而壁纸的读回是根组件挂载的
 * 第一件事（`useWallpaperStore.hydrate`），凡是渲染过 App 的用例都会碰到它一次，
 * 抛错只会给每条用例先弹一句错。「盘上没有那张图」正是这些用例的真实处境。
 */
export const unusedApiStub = {
  settingsBackupExport: async () => {
    throw new Error("这条用例不该导出设置备份");
  },
  settingsBackupImportProvider: async () => {
    throw new Error("这条用例不该导入设置备份");
  },
  appearancePickWallpaper: async () => ({ status: "canceled" as const }),
  appearanceLoadWallpaper: async () => ({ status: "none" as const }),
  appearanceClearWallpaper: async () => ({ status: "no-file" as const }),
  // 参考图 OCR（2026-12-15）：这些用例里不会去选图；被调到就是用例写错了。
  pickImageOcr: async () => ({ status: "canceled" as const }),
  // 免费模型两枚（2026-12-16）：这些用例不碰开关；被调到就是用例走错了路。
  freeModelStatus: async () => {
    throw new Error("这条用例不该读免费模型状态");
  },
  switchFreeModel: async () => {
    throw new Error("这条用例不该拨免费模型开关");
  },
  // 免费模型原生页数据（2026-12-16）：这些用例不打开设置页；被调到就是用例走错了路。
  freeModelApi: async () => {
    throw new Error("这条用例不该读写免费模型页数据");
  },
  // 创作空间提示词（2026-12-17）：这些用例不碰创作空间；get 给一份安全默认，写/复位被调到就是用例走错了路。
  workspaceAgentPromptsGet: async () => ({
    persisted: false,
    settings: createDefaultWorkspaceAgentPrompts()
  }),
  workspaceAgentPromptsSave: async () => {
    throw new Error("这条用例不该保存主智能体提示词");
  },
  workspaceAgentPromptsReset: async () => {
    throw new Error("这条用例不该复位主智能体提示词");
  }
} satisfies Pick<
  RendererApi,
  | "settingsBackupExport"
  | "settingsBackupImportProvider"
  | "appearancePickWallpaper"
  | "appearanceLoadWallpaper"
  | "appearanceClearWallpaper"
  | "pickImageOcr"
  | "freeModelStatus"
  | "switchFreeModel"
  | "freeModelApi"
  | "workspaceAgentPromptsGet"
  | "workspaceAgentPromptsSave"
  | "workspaceAgentPromptsReset"
>;

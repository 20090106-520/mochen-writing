/**
 * 设置备份的两条 IPC（2026-12-03）：导出时把模型配置与加密密钥写进包，导入时还原它们。
 *
 * 为什么单开模块：`index.ts` 已贴着 800 行预算，而这里要弹保存框、拼包、转交主进程服务。
 * 装配层只留一行 `installSettingsBackupIpc(...)`。
 */
import { dialog, ipcMain, type BrowserWindow } from "electron";
import path from "node:path";
import type {
  SettingsBackupProviderImportResult,
  SettingsBackupProviderSection
} from "@mochen/contracts";
import { IPC_CHANNELS } from "@mochen/contracts";
import type { Cipher, CredentialStore } from "./credential-store.js";
import { trustedHandler } from "./ipc-guard.js";
import { exportProviderBackup, restoreProviderBackup } from "./provider-backup.js";

export interface SettingsBackupIpcDeps {
  win: BrowserWindow;
  dir: string;
  credentials: CredentialStore;
  cipher: Cipher;
  /** 导入后清 provider-settings 缓存。 */
  reload: () => Promise<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function installSettingsBackupIpc(deps: SettingsBackupIpcDeps): void {
  ipcMain.handle(
    IPC_CHANNELS.settingsBackupExport,
    trustedHandler(
      IPC_CHANNELS.settingsBackupExport,
      async (_event, bundleJson: string, filename: string) => {
        let bundle: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(bundleJson);
          if (!isRecord(parsed)) return { saved: false, connections: 0, keys: 0, encrypted: false };
          bundle = parsed;
        } catch {
          return { saved: false, connections: 0, keys: 0, encrypted: false };
        }

        const provider = await exportProviderBackup({
          dir: deps.dir,
          credentials: deps.credentials,
          cipher: deps.cipher
        });
        const safeName = path.basename(filename).trim() || "魔渊写作-设置.json";
        const result = await dialog.showSaveDialog(deps.win, {
          title: "导出设置",
          defaultPath: safeName,
          filters: [{ name: "设置备份", extensions: ["json"] }]
        });
        if (result.canceled || !result.filePath) {
          return { saved: false, connections: 0, keys: 0, encrypted: false };
        }
        const content = JSON.stringify({ ...bundle, provider: provider.section }, null, 2);
        const fs = await import("node:fs/promises");
        await fs.writeFile(result.filePath, content, "utf-8");
        return {
          saved: true,
          connections: provider.connections,
          keys: provider.keys,
          encrypted: provider.encrypted
        };
      }
    )
  );

  ipcMain.handle(
    IPC_CHANNELS.settingsBackupImportProvider,
    trustedHandler(
      IPC_CHANNELS.settingsBackupImportProvider,
      async (_event, sectionJson: string): Promise<SettingsBackupProviderImportResult> => {
        let section: unknown;
        try {
          section = JSON.parse(sectionJson);
        } catch {
          return {
            ok: false,
            connections: 0,
            keys: 0,
            keysFailed: 0,
            message: "模型配置段不是有效 JSON。"
          };
        }
        return restoreProviderBackup(
          {
            dir: deps.dir,
            credentials: deps.credentials,
            cipher: deps.cipher,
            reload: deps.reload
          },
          section as SettingsBackupProviderSection
        );
      }
    )
  );
}

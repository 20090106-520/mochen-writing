import type { ProviderStoreFile } from "./provider.js";

/**
 * 设置备份里的模型配置段（2026-12-03）。
 *
 * 【为什么单独一段、且由主进程产出】
 * API Key 只住 credential-store，`providerView()` 给渲染层的只有掩码——密钥从不过 IPC。
 * 所以这一段由主进程读盘、用 `safeStorage` 把每条连接的密钥加密成 base64 密文再放进包；
 * 渲染层全程只见密文。导入时也由主进程解密、写回 credential-store，明文不进渲染层。
 *
 * 【跨机限制】safeStorage 的密钥绑当前操作系统用户：同一台机器重装可解，换机器一般解不开。
 * 解不开的连接不会挡整份导入——配置照常恢复，只把「几条密钥没恢复」如实回给界面。
 */
export interface SettingsBackupProviderSection {
  /** 原样的 provider config.json 结构；null = 导出时本机根本没有模型配置。 */
  store: ProviderStoreFile | null;
  /** 连接 id → safeStorage 密文（base64）。加密不可用时为空表。 */
  keys: Record<string, string>;
}

export interface SettingsBackupExportResult {
  /** false = 用户在保存框里取消了。 */
  saved: boolean;
  /** 包里带了几条连接。 */
  connections: number;
  /** 成功加密带走的密钥条数。 */
  keys: number;
  /** 本机 safeStorage 是否可用；false 时包能导出但不含密钥。 */
  encrypted: boolean;
}

export interface SettingsBackupProviderImportResult {
  ok: boolean;
  connections: number;
  keys: number;
  /** 解不开（多为换机器）或写不进去的密钥条数。 */
  keysFailed: number;
  message?: string;
}

/** 渲染层这两条通道只递 JSON 文本：形状闸只按「文本 + 长度」判，反序列化在主进程里做。 */
export interface SettingsBackupApi {
  settingsBackupExport(bundleJson: string, filename: string): Promise<SettingsBackupExportResult>;
  settingsBackupImportProvider(sectionJson: string): Promise<SettingsBackupProviderImportResult>;
}

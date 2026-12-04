import type {
  AppearanceSettings,
  ChangeRetention,
  SettingsBackupProviderSection
} from "@mochen/contracts";
import { AUTO_CLEAR_COMPOSER_KEY, AUTO_COMMIT_APPROVED_KEY } from "./auto-behavior-preference";
import { AUTOSAVE_PREFERENCE_KEY } from "./autosave-preference";
import { EDITOR_LEADING_PREFERENCE_KEY } from "./editor-leading-preference";
import { EDITOR_MEASURE_PREFERENCE_KEY } from "./editor-measure-preference";
import { EDITOR_SIZE_STORAGE_KEY, EDITOR_SPELLCHECK_STORAGE_KEY } from "./editor-text-preference";
import { HOTKEY_BINDINGS_PREFERENCE_KEY } from "./hotkey-bindings";
import {
  EDITOR_INDENT_PREFERENCE_KEY,
  EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY
} from "./editor-typography-preference";
import { MOTION_PREFERENCE_KEY } from "./motion-preference";
import { NEW_BOOK_PERMISSION_PREFERENCE_KEY } from "./new-book-permission-preference";
import { PANE_LAYOUT_PREFERENCES_STORAGE_KEY } from "./pane-layout-preferences";
import { RIGHT_PANE_PREFERENCES_STORAGE_KEY } from "./rightPanePreferences";
import { SUBMIT_KEY_PREFERENCE_KEY } from "./send-key-preference";
import { THINKING_LEVEL_STORAGE_KEY, THINKING_PREFERENCE_KEY } from "./thinking-preference";
import { WEB_SEARCH_PREFERENCE_KEY } from "./web-search-preference";

/**
 * 设置备份包（2026-12-03）。
 *
 * 【病灶】设置散在两层：appData 的 appearance / change-retention / webdav 配置，与 localStorage
 * 的十几格本机偏好。重装、换机器、甚至清一次浏览器存储，偏好就整片没了；WebDAV 的整书备份
 * 只带书稿，带不走它们。设置页里也没有任何「把我这套装回去」的入口。
 *
 * 【判据】
 * ① 一个 JSON，只装**设置**：不含正文/书稿/改稿历史，也不含 WebDAV 密码。API Key 例外：
 *   它只以主进程 `safeStorage` 密文进包（`provider` 段，渲染层填不了），明文永远不过 IPC。
 *   包会被随手放进网盘、发给别人，所以「密文 + 本机才解得开」是这一段的上限。
 * ② 只认白名单里的 localStorage 键（下面的 `LOCAL_SETTINGS_KEYS`）：不把通知队列、最近读稿
 *   记忆这些「运行态」混进设置包。分栏布局与右栏偏好算设置（2026-12-03 用户裁定）：
 *   换机器最想带走的正是「哪几栏开着、多宽」，所以它们进白名单。
 * ③ 解析只做结构校验、坏值一律拒（回中文说清哪一段不对），不静默半导入：
 *   导入是覆盖动作，只导一半比不导更难排查。
 * ④ 应用时**先清后写**：白名单里导出包没带的键要删掉（回默认），否则「恢复成另一台机器那套」
 *   会被本机残留的旧值污染。
 *
 * 为什么不像 `useAppearanceStore` 那样住 store：它不需要响应式状态，只是一组纯函数；
 * 面板负责「读当前值 → 打包」与「解析 → 逐项写回」，判定都在这里，用例可直接钉。
 */
export const SETTINGS_TRANSFER_FORMAT = "mochen-settings";
export const SETTINGS_TRANSFER_VERSION = 1;

/** 进入设置包的本机偏好键（白名单；顺序即导出顺序，便于 diff）。 */
export const LOCAL_SETTINGS_KEYS = [
  AUTOSAVE_PREFERENCE_KEY,
  AUTO_CLEAR_COMPOSER_KEY,
  AUTO_COMMIT_APPROVED_KEY,
  EDITOR_LEADING_PREFERENCE_KEY,
  EDITOR_SIZE_STORAGE_KEY,
  EDITOR_MEASURE_PREFERENCE_KEY,
  EDITOR_INDENT_PREFERENCE_KEY,
  EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY,
  EDITOR_SPELLCHECK_STORAGE_KEY,
  MOTION_PREFERENCE_KEY,
  SUBMIT_KEY_PREFERENCE_KEY,
  WEB_SEARCH_PREFERENCE_KEY,
  THINKING_PREFERENCE_KEY,
  THINKING_LEVEL_STORAGE_KEY,
  NEW_BOOK_PERMISSION_PREFERENCE_KEY,
  // 可自定义的 13 枚全局键位（2026-12-04）：换机器最想带走的正是「我改顺手的快捷键」。
  HOTKEY_BINDINGS_PREFERENCE_KEY,
  // 界面布局（2026-12-03 用户裁定算设置）：哪几栏开着、右栏默认视图、各自宽度。
  PANE_LAYOUT_PREFERENCES_STORAGE_KEY,
  RIGHT_PANE_PREFERENCES_STORAGE_KEY
] as const;

export interface SettingsTransferStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SettingsTransferBundle {
  format: typeof SETTINGS_TRANSFER_FORMAT;
  version: typeof SETTINGS_TRANSFER_VERSION;
  exportedAt: string;
  appearance: AppearanceSettings | null;
  changeRetention: ChangeRetention | null;
  /** 只带地址与用户名；密码留在 credential-store，永远不进这个包。 */
  webdav: { url: string; username: string } | null;
  /**
   * 模型配置段（2026-12-03）：由主进程在导出时注入，连接照旧、密钥是 safeStorage 密文。
   * 渲染层只原样搬运，不读也不改里面的内容。
   */
  provider: SettingsBackupProviderSection | null;
  local: Record<string, string>;
}

export interface SettingsTransferSource {
  appearance: AppearanceSettings | null;
  changeRetention: ChangeRetention | null;
  webdav: { url: string; username: string } | null;
}

/** 读当前 localStorage 里的白名单偏好；没设过的键不写进包（导入时按「清掉」处理）。 */
export function collectLocalSettings(
  storage: SettingsTransferStorage | null
): Record<string, string> {
  if (storage === null) return {};
  const local: Record<string, string> = {};
  for (const key of LOCAL_SETTINGS_KEYS) {
    const value = storage.getItem(key);
    if (value !== null) local[key] = value;
  }
  return local;
}

export function buildSettingsTransferBundle(
  source: SettingsTransferSource,
  local: Record<string, string>,
  exportedAt: Date
): SettingsTransferBundle {
  return {
    format: SETTINGS_TRANSFER_FORMAT,
    version: SETTINGS_TRANSFER_VERSION,
    exportedAt: exportedAt.toISOString(),
    appearance: source.appearance,
    changeRetention: source.changeRetention,
    webdav: source.webdav,
    // 渲染层填不了这一段：导出通道由主进程把连接与密钥密文塞进来（settingsBackupExport）。
    provider: null,
    local
  };
}

/** 文件名：`魔渊写作-设置-20261203-2130.json`。时间只用于区分，不承担任何真身。 */
export function settingsTransferFileName(at: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `魔渊写作-设置-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(
    at.getHours()
  )}${pad(at.getMinutes())}.json`;
}

export type SettingsTransferParseResult =
  | { ok: true; bundle: SettingsTransferBundle; droppedKeys: number }
  | { ok: false; message: string };

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

/**
 * 解析导入文件。**只做结构校验**：字段是不是对象、local 是不是一张「字符串 → 字符串」的表。
 * 值本身合不合法不由这里判——外观/改稿上限最终要过主进程的 schema，本机偏好也是各消费方
 * 读时校验；这里若再抄一份档位表，就是第二份判据。
 */
export function parseSettingsTransfer(text: string): SettingsTransferParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: "这个文件不是有效的 JSON，读不出设置。" };
  }
  if (!isPlainObject(raw)) return { ok: false, message: "设置文件的顶层不是一张对象。" };
  if (raw.format !== SETTINGS_TRANSFER_FORMAT) {
    return { ok: false, message: "这不是「魔渊写作」的设置包（format 字段对不上）。" };
  }
  if (raw.version !== SETTINGS_TRANSFER_VERSION) {
    return {
      ok: false,
      message: `设置包的版本是 ${String(raw.version)}，当前只认 ${SETTINGS_TRANSFER_VERSION}。`
    };
  }
  if (raw.appearance !== null && !isPlainObject(raw.appearance)) {
    return { ok: false, message: "外观设置那一段形状不对。" };
  }
  if (raw.changeRetention !== null && !isPlainObject(raw.changeRetention)) {
    return { ok: false, message: "改稿历史上限那一段形状不对。" };
  }
  if (raw.webdav !== null) {
    if (!isPlainObject(raw.webdav)) return { ok: false, message: "WebDAV 那一段形状不对。" };
    if (typeof raw.webdav.url !== "string" || typeof raw.webdav.username !== "string") {
      return { ok: false, message: "WebDAV 那一段缺地址或用户名。" };
    }
  }
  if (!isPlainObject(raw.local)) return { ok: false, message: "本机偏好那一段不是一张表。" };

  let provider: SettingsBackupProviderSection | null = null;
  if (raw.provider !== undefined && raw.provider !== null) {
    if (!isPlainObject(raw.provider) || !isPlainObject(raw.provider.keys)) {
      return { ok: false, message: "模型配置那一段形状不对。" };
    }
    const keys: Record<string, string> = {};
    for (const [connectionId, blob] of Object.entries(raw.provider.keys)) {
      if (typeof blob !== "string") return { ok: false, message: "模型配置段里有密钥不是文本。" };
      keys[connectionId] = blob;
    }
    provider = {
      // store 的具体形状由主进程的 schema 兜底：这里只判「对象或 null」。
      store: isPlainObject(raw.provider.store)
        ? (raw.provider.store as unknown as SettingsBackupProviderSection["store"])
        : null,
      keys
    };
    if (
      raw.provider.store !== null &&
      raw.provider.store !== undefined &&
      provider.store === null
    ) {
      return { ok: false, message: "模型配置段里的连接清单形状不对。" };
    }
  }

  const local: Record<string, string> = {};
  let droppedKeys = 0;
  for (const key of LOCAL_SETTINGS_KEYS) {
    const value = raw.local[key];
    if (value === undefined) continue;
    if (typeof value === "string") local[key] = value;
    else droppedKeys += 1;
  }

  const appearance = (raw.appearance as AppearanceSettings | null) ?? null;
  const changeRetention = (raw.changeRetention as ChangeRetention | null) ?? null;
  const webdav =
    raw.webdav === null
      ? null
      : {
          url: (raw.webdav.url as string).trim(),
          username: (raw.webdav.username as string).trim()
        };

  if (
    appearance === null &&
    changeRetention === null &&
    webdav === null &&
    provider === null &&
    Object.keys(local).length === 0
  ) {
    return { ok: false, message: "这个设置包里没有任何能导入的内容。" };
  }
  return {
    ok: true,
    bundle: {
      format: SETTINGS_TRANSFER_FORMAT,
      version: SETTINGS_TRANSFER_VERSION,
      exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "",
      appearance,
      changeRetention,
      webdav,
      provider,
      local
    },
    droppedKeys
  };
}

/**
 * 把本机偏好写回：白名单里包没带的键删掉（回默认），包带的键整格覆盖。
 * 返回计数，让面板能说清「写了几项、清了几项」，而不是只回一句「已导入」。
 */
export function applyLocalSettings(
  storage: SettingsTransferStorage,
  local: Record<string, string>
): { applied: number; cleared: number } {
  let applied = 0;
  let cleared = 0;
  for (const key of LOCAL_SETTINGS_KEYS) {
    const value = local[key];
    if (value === undefined) {
      storage.removeItem(key);
      cleared += 1;
    } else {
      storage.setItem(key, value);
      applied += 1;
    }
  }
  return { applied, cleared };
}

/** 浏览器侧取存储：没有 window / localStorage 时返回 null（调用方明说「本机存储不可用」）。 */
export function settingsTransferStorage(): SettingsTransferStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

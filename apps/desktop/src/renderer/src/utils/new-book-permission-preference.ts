import {
  DEFAULT_PERMISSION_MODE,
  normalizePermissionMode,
  type PermissionMode
} from "@mochen/contracts";

/**
 * 「新书默认权限档」偏好（2026-12-03）。
 *
 * 【病灶】新书一律由主进程按 contracts 的 DEFAULT_PERMISSION_MODE 建（出厂全开），
 * 想「以后建的每本都先只读」的人只能每建一本再回去收紧一次；设置页里也没有任何入口。
 *
 * 【判据】偏好只影响**之后新建的书**，不动任何已存在的 book.json：
 * 建书时由 NewBookDialog 读这一格、经 BookCreateInput.permissionMode 递进主进程，
 * 主进程仍用 contracts 的 normalizePermissionMode 兜底（跨进程来的形状不可信）。
 * 默认档 = contracts 的 DEFAULT_PERMISSION_MODE——没这份偏好时行为与改动前逐字一致。
 *
 * 与其它本机偏好同一层：localStorage，零新 IPC、零 appData 新文件。
 */
export const NEW_BOOK_PERMISSION_PREFERENCE_KEY = "mochen.newBookPermissionMode";

export interface NewBookPermissionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadNewBookPermission(storage: NewBookPermissionStorage | null): PermissionMode {
  if (storage === null) return DEFAULT_PERMISSION_MODE;
  const raw = storage.getItem(NEW_BOOK_PERMISSION_PREFERENCE_KEY);
  // 空串与坏值一样退默认档：这一格没有「不设」的语义，坏值不能悄悄变成某个更紧的档。
  if (raw === null || raw.trim() === "") return DEFAULT_PERMISSION_MODE;
  return normalizePermissionMode(raw);
}

export function saveNewBookPermission(
  storage: NewBookPermissionStorage,
  mode: PermissionMode
): void {
  storage.setItem(NEW_BOOK_PERMISSION_PREFERENCE_KEY, mode);
}

/** 浏览器侧取存储：没有 window / localStorage 时返回 null（调用方退回默认档，不抛错）。 */
export function newBookPermissionStorage(): NewBookPermissionStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

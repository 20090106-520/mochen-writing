/**
 * 「新书默认权限档」偏好（2026-12-03）。
 *
 * 判据只有三条：没设过 ⇒ contracts 的默认档（与旧流程同值）；认识的值原样读回；
 * 坏值（空串 / 拼错 / 脏 JSON）一律回默认档，绝不抛——这一格坏在启动路上不值得堵死建书。
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_PERMISSION_MODE } from "@mochen/contracts";
import {
  NEW_BOOK_PERMISSION_PREFERENCE_KEY,
  loadNewBookPermission,
  saveNewBookPermission,
  type NewBookPermissionStorage
} from "./new-book-permission-preference";

function memoryStorage(seed?: string): NewBookPermissionStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  if (seed !== undefined) values.set(NEW_BOOK_PERMISSION_PREFERENCE_KEY, seed);
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
}

describe("新书默认权限档 · 读写", () => {
  it("没设过 / 存储缺席 ⇒ contracts 的默认档（旧行为逐字不变）", () => {
    expect(loadNewBookPermission(null)).toBe(DEFAULT_PERMISSION_MODE);
    expect(loadNewBookPermission(memoryStorage())).toBe(DEFAULT_PERMISSION_MODE);
  });

  it("认识的三档原样读回；保存的值就是下一次读到的值", () => {
    const storage = memoryStorage();
    saveNewBookPermission(storage, "read-only");
    expect(storage.values.get(NEW_BOOK_PERMISSION_PREFERENCE_KEY)).toBe("read-only");
    expect(loadNewBookPermission(storage)).toBe("read-only");
  });

  it("空串与拼错的档位回默认档，不抛错", () => {
    expect(loadNewBookPermission(memoryStorage(""))).toBe(DEFAULT_PERMISSION_MODE);
    expect(loadNewBookPermission(memoryStorage("   "))).toBe(DEFAULT_PERMISSION_MODE);
    expect(loadNewBookPermission(memoryStorage("readonly"))).toBe(DEFAULT_PERMISSION_MODE);
    expect(loadNewBookPermission(memoryStorage("FULL-ACCESS"))).toBe(DEFAULT_PERMISSION_MODE);
  });
});

/**
 * 设置备份包（2026-12-03）。
 *
 * 钉三类判据：
 * ① 导出只装设置：白名单键、包内不含密钥字段（外观/上限/WebDAV 地址都带，密码结构上就没位置）；
 * ② 解析坏包一律拒，且未知键被丢掉（白名单是「只恢复设置」的最后一道闸）；
 * ③ 应用是「先清后写」：包没带的键被删除、包带的整格覆盖。
 */
import { describe, expect, it } from "vitest";
import { createDefaultAppearanceSettings, DEFAULT_CHANGE_RETENTION } from "@mochen/contracts";
import { AUTOSAVE_PREFERENCE_KEY } from "./autosave-preference";
import { PANE_LAYOUT_PREFERENCES_STORAGE_KEY } from "./pane-layout-preferences";
import { RIGHT_PANE_PREFERENCES_STORAGE_KEY } from "./rightPanePreferences";
import { SUBMIT_KEY_PREFERENCE_KEY } from "./send-key-preference";
import {
  LOCAL_SETTINGS_KEYS,
  applyLocalSettings,
  buildSettingsTransferBundle,
  collectLocalSettings,
  parseSettingsTransfer,
  settingsTransferFileName,
  type SettingsTransferStorage
} from "./settings-transfer";

function memoryStorage(seed: Record<string, string> = {}): SettingsTransferStorage & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(seed));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key)
  };
}

const SOURCE = {
  appearance: null,
  changeRetention: DEFAULT_CHANGE_RETENTION,
  webdav: { url: "https://nas.example/dav/", username: "潇" }
};

describe("设置备份 · 打包", () => {
  it("只收集白名单里的键；没设过的键不进包（导入时按清掉处理）", () => {
    const storage = memoryStorage({
      [AUTOSAVE_PREFERENCE_KEY]: "600",
      "mochen.notification-queue": "不该进包"
    });
    expect(collectLocalSettings(storage)).toEqual({ [AUTOSAVE_PREFERENCE_KEY]: "600" });
  });

  it("分栏布局与右栏宽度算设置：换机器也带得走", () => {
    const storage = memoryStorage({
      [PANE_LAYOUT_PREFERENCES_STORAGE_KEY]: '{"left":true}',
      [RIGHT_PANE_PREFERENCES_STORAGE_KEY]: '{"preferred":"outline"}'
    });
    expect(collectLocalSettings(storage)).toEqual({
      [PANE_LAYOUT_PREFERENCES_STORAGE_KEY]: '{"left":true}',
      [RIGHT_PANE_PREFERENCES_STORAGE_KEY]: '{"preferred":"outline"}'
    });
  });

  it("包里有格式/版本/导出时间，且没有放密钥的字段", () => {
    const bundle = buildSettingsTransferBundle(
      SOURCE,
      { [SUBMIT_KEY_PREFERENCE_KEY]: "ctrl-enter" },
      new Date("2026-12-03T21:30:00+08:00")
    );
    expect(bundle.format).toBe("mochen-settings");
    expect(bundle.version).toBe(1);
    expect(bundle.exportedAt).toBe("2026-12-03T13:30:00.000Z");
    expect(bundle.local).toEqual({ [SUBMIT_KEY_PREFERENCE_KEY]: "ctrl-enter" });
    // 结构上就没有 password / apiKey 的位置：导出包会被随手放网盘。
    const text = JSON.stringify(bundle);
    expect(text).not.toContain("password");
    expect(text).not.toContain("apiKey");
  });

  it("文件名带日期与时分，便于区分多份导出", () => {
    expect(settingsTransferFileName(new Date(2026, 11, 3, 21, 30))).toBe(
      "魔渊写作-设置-20261203-2130.json"
    );
  });
});

describe("设置备份 · 解析", () => {
  const valid = buildSettingsTransferBundle(
    { ...SOURCE, appearance: createDefaultAppearanceSettings() },
    { [AUTOSAVE_PREFERENCE_KEY]: "900", "mochen.pane-layout": "x" },
    new Date()
  );

  it("好包读得回来；白名单外的键与非法值被丢掉并计数", () => {
    const text = JSON.stringify({
      ...valid,
      local: { ...valid.local, "mochen.pane-layout": "x", [SUBMIT_KEY_PREFERENCE_KEY]: 3 }
    });
    const parsed = parseSettingsTransfer(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("不该走到这里");
    expect(Object.keys(parsed.bundle.local)).toEqual([AUTOSAVE_PREFERENCE_KEY]);
    expect(parsed.droppedKeys).toBe(1);
  });

  it("坏 JSON / 错格式 / 错版本 / 空包 都回中文理由，不半导入", () => {
    const cases: string[] = [
      "{ not json",
      "[]",
      JSON.stringify({ ...valid, format: "other" }),
      JSON.stringify({ ...valid, version: 9 }),
      JSON.stringify({ ...valid, appearance: null, changeRetention: null, webdav: null, local: {} })
    ];
    for (const text of cases) {
      const parsed = parseSettingsTransfer(text);
      expect(parsed.ok, text).toBe(false);
      if (parsed.ok) continue;
      expect(parsed.message.length).toBeGreaterThan(4);
    }
  });

  it("WebDAV 那一段缺地址或用户名 ⇒ 整份拒收", () => {
    const parsed = parseSettingsTransfer(
      JSON.stringify({ ...valid, webdav: { url: "", username: "a" } })
    );
    expect(parsed.ok).toBe(true);
    // 空串是结构合法的（上游导出时可能没配置），但形状缺字段必须拒。
    const broken = parseSettingsTransfer(JSON.stringify({ ...valid, webdav: { url: "" } }));
    expect(broken.ok).toBe(false);
  });

  it("模型配置段只搬运：store 与密文原样带进解析结果，非文本密钥整份拒", () => {
    const provider = {
      store: { connections: [{ id: "conn-1" }], profiles: [] },
      keys: { "conn-1": "Y2lwaGVy" }
    };
    const parsed = parseSettingsTransfer(JSON.stringify({ ...valid, provider }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("不该走到这里");
    expect(parsed.bundle.provider).toEqual(provider);

    const broken = parseSettingsTransfer(
      JSON.stringify({ ...valid, provider: { store: null, keys: { "conn-1": 3 } } })
    );
    expect(broken.ok).toBe(false);
  });
});

describe("设置备份 · 应用（先清后写）", () => {
  it("包带的键覆盖，包没带的旧键删除；返回的计数能对得上", () => {
    const storage = memoryStorage({
      [AUTOSAVE_PREFERENCE_KEY]: "300",
      [SUBMIT_KEY_PREFERENCE_KEY]: "enter"
    });
    const counts = applyLocalSettings(storage, { [AUTOSAVE_PREFERENCE_KEY]: "900" });
    expect(counts).toEqual({ applied: 1, cleared: LOCAL_SETTINGS_KEYS.length - 1 });
    expect(storage.getItem(AUTOSAVE_PREFERENCE_KEY)).toBe("900");
    // 旧值不许残留：否则「恢复成另一台那套」会被本机旧偏好污染。
    expect(storage.getItem(SUBMIT_KEY_PREFERENCE_KEY)).toBeNull();
  });
});

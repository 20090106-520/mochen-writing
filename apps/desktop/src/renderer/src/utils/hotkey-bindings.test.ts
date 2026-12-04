import { describe, expect, it, vi } from "vitest";
import {
  BINDABLE_HOTKEY_ACTIONS,
  DEFAULT_HOTKEY_BINDINGS,
  HOTKEY_BINDINGS_CHANGED_EVENT,
  HOTKEY_BINDINGS_PREFERENCE_KEY,
  comboTextOf,
  formatHotkeyCombo,
  hotkeyBindingAriaShortcut,
  hotkeyBindingConflict,
  hotkeyBindingFromEvent,
  hotkeyBindingsPreferenceStorage,
  loadHotkeyBindings,
  matchHotkeyBinding,
  parseHotkeyCombo,
  saveHotkeyBindings,
  type HotkeyBindingStorage
} from "./hotkey-bindings";

function memoryStorage(initial: Record<string, string> = {}): HotkeyBindingStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    }
  };
}

function keyEvent(
  key: string,
  mods: Partial<Record<"ctrlKey" | "shiftKey" | "altKey" | "metaKey", true>> = {}
) {
  return {
    key,
    ctrlKey: mods.ctrlKey ?? false,
    shiftKey: mods.shiftKey ?? false,
    altKey: mods.altKey ?? false,
    metaKey: mods.metaKey ?? false
  };
}

describe("hotkey-bindings · 默认表与解析", () => {
  it("13 枚动作都有默认键位，且默认表内部不撞、也不占固定键", () => {
    expect(BINDABLE_HOTKEY_ACTIONS).toHaveLength(13);
    for (const action of BINDABLE_HOTKEY_ACTIONS) {
      expect(DEFAULT_HOTKEY_BINDINGS[action]).toBeDefined();
      expect(
        hotkeyBindingConflict(DEFAULT_HOTKEY_BINDINGS, action, DEFAULT_HOTKEY_BINDINGS[action])
      ).toBeNull();
    }
  });

  it("parseHotkeyCombo 只认 ctrl (+shift) + 单字母/逗号；写坏的串回 null", () => {
    expect(parseHotkeyCombo("ctrl+f")).toEqual({ key: "f", shift: false });
    expect(parseHotkeyCombo("Ctrl+Shift+F")).toEqual({ key: "f", shift: true });
    expect(parseHotkeyCombo("ctrl+,")).toEqual({ key: ",", shift: false });
    expect(parseHotkeyCombo("f")).toBeNull();
    expect(parseHotkeyCombo("ctrl+alt+f")).toBeNull();
    expect(parseHotkeyCombo("ctrl+enter")).toBeNull(); // 固定键不是合法绑定
    expect(parseHotkeyCombo("ctrl+ab")).toBeNull();
  });

  it("format 与 comboTextOf 是同一份键位的两种写法（一个大写给人看，一个小写进存储）", () => {
    expect(formatHotkeyCombo({ key: "f", shift: false })).toBe("Ctrl F");
    expect(formatHotkeyCombo({ key: ",", shift: false })).toBe("Ctrl ,");
    expect(comboTextOf({ key: "f", shift: true })).toBe("ctrl+shift+f");
  });

  it("aria-keyshortcuts 用 Control / Shift 的规范写法，且与显示文案共用同一份绑定", () => {
    expect(hotkeyBindingAriaShortcut({ key: "s", shift: false })).toBe("Control+S");
    expect(hotkeyBindingAriaShortcut({ key: "f", shift: true })).toBe("Control+Shift+F");
    expect(hotkeyBindingAriaShortcut({ key: ",", shift: false })).toBe("Control+,");
  });
});

describe("hotkey-bindings · 冲突与保留键", () => {
  it("撞到另一枚可改键位 ⇒ 中文理由；自己改自己不算冲突", () => {
    const current = { ...DEFAULT_HOTKEY_BINDINGS, "open-find-replace": { key: "g", shift: false } };
    expect(hotkeyBindingConflict(current, "save-doc", { key: "g", shift: false })).toContain(
      "已经分给了另一个动作"
    );
    expect(
      hotkeyBindingConflict(current, "open-find-replace", { key: "g", shift: false })
    ).toBeNull();
  });

  it("固定键位（缩放 / 翻页 / 编辑器系统键）一枚都不许占", () => {
    for (const combo of [
      "ctrl+j",
      "ctrl+enter",
      "ctrl+=",
      "ctrl+-",
      "ctrl+0",
      "ctrl+1",
      "ctrl+pagedown",
      "ctrl+a",
      "ctrl+c",
      "ctrl+v",
      "ctrl+x",
      "ctrl+z",
      "ctrl+y",
      "ctrl+shift+z"
    ]) {
      const parsed = parseHotkeyCombo(combo);
      // ctrl+enter / ctrl+= 这类本来就不是合法绑定（多字符），能解析的必须被保留表拦下。
      if (parsed !== null) {
        expect(hotkeyBindingConflict(DEFAULT_HOTKEY_BINDINGS, "save-doc", parsed)).toContain(
          "固定键位"
        );
      }
    }
  });
});

describe("hotkey-bindings · 捕获与匹配", () => {
  it("只收 Ctrl + 单字母/逗号；Alt / Meta / 裸键 / 多字符一律 null", () => {
    expect(hotkeyBindingFromEvent(keyEvent("S", { ctrlKey: true }))).toEqual({
      key: "s",
      shift: false
    });
    expect(hotkeyBindingFromEvent(keyEvent("F", { ctrlKey: true, shiftKey: true }))).toEqual({
      key: "f",
      shift: true
    });
    expect(hotkeyBindingFromEvent(keyEvent(",", { ctrlKey: true }))).toEqual({
      key: ",",
      shift: false
    });
    expect(hotkeyBindingFromEvent(keyEvent("s", {}))).toBeNull();
    expect(hotkeyBindingFromEvent(keyEvent("s", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(hotkeyBindingFromEvent(keyEvent("s", { ctrlKey: true, metaKey: true }))).toBeNull();
    expect(hotkeyBindingFromEvent(keyEvent("Enter", { ctrlKey: true }))).toBeNull();
  });

  it("matchHotkeyBinding 严格区分 shift，且不额外截 Alt/Meta", () => {
    expect(
      matchHotkeyBinding(DEFAULT_HOTKEY_BINDINGS, "f", {
        ctrl: true,
        shift: true,
        alt: false,
        meta: false
      })
    ).toBe("panel:search");
    expect(
      matchHotkeyBinding(DEFAULT_HOTKEY_BINDINGS, "f", {
        ctrl: true,
        shift: false,
        alt: false,
        meta: false
      })
    ).toBe("open-find-replace");
    expect(
      matchHotkeyBinding(DEFAULT_HOTKEY_BINDINGS, "f", {
        ctrl: true,
        shift: false,
        alt: true,
        meta: false
      })
    ).toBeNull();
    expect(
      matchHotkeyBinding(DEFAULT_HOTKEY_BINDINGS, "q", {
        ctrl: true,
        shift: false,
        alt: false,
        meta: false
      })
    ).toBeNull();
  });
});

describe("hotkey-bindings · 存取", () => {
  it("保存后能读回同一套；只写一部分动作时缺项按默认补齐", () => {
    const storage = memoryStorage();
    const custom = { ...DEFAULT_HOTKEY_BINDINGS, "open-find-replace": { key: "g", shift: false } };
    saveHotkeyBindings(storage, custom);
    expect(loadHotkeyBindings(storage)).toEqual(custom);
    storage.setItem(
      HOTKEY_BINDINGS_PREFERENCE_KEY,
      JSON.stringify({ "open-find-replace": "ctrl+g" })
    );
    expect(loadHotkeyBindings(storage)["open-find-replace"]).toEqual({ key: "g", shift: false });
    expect(loadHotkeyBindings(storage)["save-doc"]).toEqual(DEFAULT_HOTKEY_BINDINGS["save-doc"]);
  });

  it("保存成功广播一次；localStorage 写失败返回 false 且不广播", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    let hits = 0;
    target.addEventListener(HOTKEY_BINDINGS_CHANGED_EVENT, () => {
      hits += 1;
    });
    try {
      expect(saveHotkeyBindings(memoryStorage(), DEFAULT_HOTKEY_BINDINGS)).toBe(true);
      expect(hits).toBe(1);
      const throwing: HotkeyBindingStorage = {
        getItem: () => null,
        setItem: () => {
          throw new Error("QuotaExceededError");
        }
      };
      expect(saveHotkeyBindings(throwing, DEFAULT_HOTKEY_BINDINGS)).toBe(false);
      expect(hits).toBe(1); // 没存住就不许广播「已生效」
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("坏 JSON / 坏组合 / 撞键 / 占固定键 ⇒ 整份回默认（不做半份生效）", () => {
    const broken = [
      "{not json",
      JSON.stringify({ "save-doc": "ctrl+alt+s" }),
      JSON.stringify({ "save-doc": 42 }),
      JSON.stringify({ "save-doc": "ctrl+g", "open-find-replace": "ctrl+g" }),
      JSON.stringify({ "save-doc": "ctrl+j" }),
      JSON.stringify({ "save-doc": "ctrl+1" }),
      // 未知动作不是「忽略就好」：多出来的键说明包被改过或版本错位，整份不认。
      JSON.stringify({ "save-doc": "ctrl+g", "open-everything": "ctrl+shift+e" })
    ];
    for (const raw of broken) {
      const storage = memoryStorage({ [HOTKEY_BINDINGS_PREFERENCE_KEY]: raw });
      expect(loadHotkeyBindings(storage)).toEqual(DEFAULT_HOTKEY_BINDINGS);
    }
    expect(loadHotkeyBindings(null)).toEqual(DEFAULT_HOTKEY_BINDINGS);
  });

  it("没有 localStorage 时退回默认，不抛错（主进程 / 测试环境都可能没有 window）", () => {
    expect(hotkeyBindingsPreferenceStorage()).toBeNull();
  });
});

/**
 * 开机主题的单测（2026-12-15）。
 *
 * 主题这一族最容易出的错是「少了一套」：下拉里列着三套，取定义却回落默认档，
 * 用户选了「550C」看到的还是原版。所以每一套都要钉：定义找得到、六步写满、
 * 三套六步彼此不同、存盘读回不丢。
 */
import { describe, expect, it } from "vitest";
import { BOOT_STEPS, type BootStep } from "./boot-splash";
import {
  BOOT_THEME_DEFAULT,
  BOOT_THEME_KEY,
  BOOT_THEMES,
  bootTheme,
  bootThemeChoices,
  bootThemeDef,
  bootThemeOfValue,
  saveBootTheme,
  type BootTheme
} from "./boot-themes";

function memoryStorage(initial: Record<string, string> = {}): Pick<Storage, "getItem" | "setItem"> {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    }
  };
}

function stepSignature(steps: readonly BootStep[]): string {
  return steps.map((step) => `${step.title}|${step.latin}|${step.holdMs}`).join("\n");
}

describe("三套主题的定义", () => {
  it("恰好三套：dossier / terminal / manuscript，中文名与说明都不空", () => {
    expect(BOOT_THEMES.map((theme) => theme.id)).toEqual(["dossier", "terminal", "manuscript"]);
    for (const theme of BOOT_THEMES) {
      expect(theme.label.trim(), theme.id).not.toBe("");
      expect(theme.hint.trim(), theme.id).not.toBe("");
      expect(theme.steps, theme.id).toHaveLength(BOOT_STEPS.length);
    }
  });

  it("每一套的六步都写满了四栏，停留时长是正数，最后一步都留了退出提示", () => {
    for (const theme of BOOT_THEMES) {
      for (const [index, step] of theme.steps.entries()) {
        const where = `${theme.id} 第 ${index + 1} 步`;
        expect(step.title.trim(), where).not.toBe("");
        expect(step.latin.trim(), where).not.toBe("");
        expect(step.status.trim(), where).not.toBe("");
        expect(step.note.trim(), where).not.toBe("");
        expect(step.holdMs, where).toBeGreaterThan(0);
      }
      const last = theme.steps[theme.steps.length - 1]!;
      expect(last.note, `${theme.id} 最后一步没写怎么退出/继续`).toMatch(/ESC|ENTER|点击/);
    }
  });

  it("默认档沿用 boot-splash 原版六步（同一份引用，不另抄一份）", () => {
    expect(bootThemeDef("dossier").steps).toBe(BOOT_STEPS);
    expect(BOOT_THEME_DEFAULT).toBe("dossier");
  });

  it("三套主题六步文案互不相同（换了主题必须看得出来）", () => {
    const signatures = BOOT_THEMES.map((theme) => stepSignature(theme.steps));
    expect(new Set(signatures).size).toBe(BOOT_THEMES.length);
    expect(stepSignature(bootThemeDef("terminal").steps)).not.toBe(stepSignature(BOOT_STEPS));
    expect(stepSignature(bootThemeDef("manuscript").steps)).not.toBe(stepSignature(BOOT_STEPS));
  });

  it("三套提示音各有低/高两档，最后一步用高音；频率都是正数", () => {
    const tones = BOOT_THEMES.map((theme) => theme.tone);
    expect(new Set(tones).size).toBe(BOOT_THEMES.length);
    for (const theme of BOOT_THEMES) {
      expect(theme.tone.low, theme.id).toBeGreaterThan(0);
      expect(theme.tone.high, theme.id).toBeGreaterThan(theme.tone.low);
      expect(["sine", "square", "triangle"], theme.id).toContain(theme.tone.type);
    }
  });

  it("认不出的主题 id 一律回落默认档；按 id 取定义也拿得到完整主题", () => {
    expect(bootThemeOfValue("dossier")).toBe("dossier");
    expect(bootThemeOfValue("terminal")).toBe("terminal");
    expect(bootThemeOfValue("manuscript")).toBe("manuscript");
    expect(bootThemeOfValue("")).toBe("dossier");
    expect(bootThemeOfValue("neon")).toBe("dossier");
    expect(bootThemeOfValue(null)).toBe("dossier");
    expect(bootThemeDef("terminal").id).toBe("terminal");
    expect(bootThemeDef("manuscript").steps.length).toBe(6);
  });

  it("设置页下拉拿到的 id 与标签顺序和声明一致", () => {
    const choices = bootThemeChoices();
    expect(choices.map((one) => one.id)).toEqual(BOOT_THEMES.map((theme) => theme.id));
    expect(choices.map((one) => one.label)).toEqual(BOOT_THEMES.map((theme) => theme.label));
  });
});

describe("主题偏好", () => {
  it("没存过 / 存储不可用 ⇒ 默认档，绝不抛", () => {
    expect(bootTheme(memoryStorage())).toBe("dossier");
    expect(bootTheme(null)).toBe("dossier");
    const broken: Pick<Storage, "getItem"> = {
      getItem: () => {
        throw new Error("denied");
      }
    };
    expect(bootTheme(broken)).toBe("dossier");
  });

  it("存了再读拿得到同一套；存的是约定键名", () => {
    const storage = memoryStorage();
    saveBootTheme(storage, "terminal");
    expect(storage.getItem(BOOT_THEME_KEY)).toBe("terminal");
    expect(bootTheme(storage)).toBe("terminal");

    const next = memoryStorage();
    saveBootTheme(next, "manuscript");
    expect(bootTheme(next)).toBe("manuscript");
  });

  it("盘上是一枚认不得的值 ⇒ 回落默认档，不把未知值透给组件", () => {
    const storage = memoryStorage({ [BOOT_THEME_KEY]: "retro-9" });
    expect(bootTheme(storage)).toBe("dossier");
  });

  it("写偏好失败不抛（写不进去就这次生效）", () => {
    const broken: Pick<Storage, "setItem"> = {
      setItem: () => {
        throw new Error("quota");
      }
    };
    expect(() => saveBootTheme(broken, "manuscript" as BootTheme)).not.toThrow();
  });
});

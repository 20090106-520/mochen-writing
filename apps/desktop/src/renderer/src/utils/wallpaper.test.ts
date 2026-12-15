import { describe, expect, it } from "vitest";
import { DEFAULT_WALLPAPER_BLUR, DEFAULT_WALLPAPER_DIM } from "@mochen/contracts";
import {
  DEFAULT_WALLPAPER_PREFS,
  WALLPAPER_CSS_VARS,
  WALLPAPER_PREFS_KEY,
  applyWallpaperToDocument,
  readWallpaperPrefs,
  sanitizeWallpaperPrefs,
  wallpaperCssVars,
  wallpaperImageValue,
  wallpaperVisible,
  writeWallpaperPrefs
} from "./wallpaper";

/** 一张最小假存储：与 localStorage 同形，只实现这三位。 */
function fakeStorage(seed: Record<string, string> = {}): Pick<Storage, "getItem" | "setItem"> & {
  readonly data: Record<string, string>;
} {
  const data = { ...seed };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    }
  };
}

describe("偏好：坏值一律夹回来，不整体丢弃", () => {
  it("空存储给出厂值（压三成暗、糊 6px、开着）", () => {
    expect(readWallpaperPrefs(fakeStorage())).toEqual(DEFAULT_WALLPAPER_PREFS);
    expect(DEFAULT_WALLPAPER_PREFS).toEqual({
      enabled: true,
      dim: DEFAULT_WALLPAPER_DIM,
      blur: DEFAULT_WALLPAPER_BLUR
    });
  });

  it("坏 JSON 与空串都按出厂值——不因为一栈垃圾让壁纸永远不显示", () => {
    expect(readWallpaperPrefs(fakeStorage({ [WALLPAPER_PREFS_KEY]: "{不是 JSON" }))).toEqual(
      DEFAULT_WALLPAPER_PREFS
    );
    expect(readWallpaperPrefs(fakeStorage({ [WALLPAPER_PREFS_KEY]: "   " }))).toEqual(
      DEFAULT_WALLPAPER_PREFS
    );
  });

  it("越界值夹回区间；另一个字段坏了不连累这一个", () => {
    const got = sanitizeWallpaperPrefs({ enabled: "yes", dim: 999, blur: -3 });
    // enabled 不是布尔 ⇒ 按出厂（true）；dim 夹到上限 80；blur 夹到下限 0。
    expect(got).toEqual({ enabled: true, dim: 80, blur: 0 });
  });

  it("非对象（null / 数组 / 字符串）也回出厂值，不抛", () => {
    for (const raw of [null, undefined, [], "x", 42]) {
      expect(sanitizeWallpaperPrefs(raw)).toEqual(DEFAULT_WALLPAPER_PREFS);
    }
  });

  it("写进去的永远是 sanitize 过的那一份（磁盘上不会躺着越界值）", () => {
    const storage = fakeStorage();
    writeWallpaperPrefs(storage, { enabled: false, dim: 300, blur: 50 });
    expect(JSON.parse(storage.data[WALLPAPER_PREFS_KEY] ?? "{}")).toEqual({
      enabled: false,
      dim: 80,
      blur: 24
    });
  });

  it("没有存储（node 里跑、localStorage 被禁）时读回出厂值、写不抛", () => {
    expect(readWallpaperPrefs(null)).toEqual(DEFAULT_WALLPAPER_PREFS);
    expect(() => writeWallpaperPrefs(null, DEFAULT_WALLPAPER_PREFS)).not.toThrow();
  });
});

describe("上不上屏：有图 + 开着，两件事分开", () => {
  const url = "data:image/jpeg;base64,AAA";

  it("没图一律不显示（哪怕开关是开的）", () => {
    expect(wallpaperVisible({ ...DEFAULT_WALLPAPER_PREFS, enabled: true }, null)).toBe(false);
    expect(wallpaperVisible({ ...DEFAULT_WALLPAPER_PREFS, enabled: true }, "")).toBe(false);
  });

  it("有图但关掉：不显示，而图仍然在（关掉 ≠ 删掉）", () => {
    expect(wallpaperVisible({ ...DEFAULT_WALLPAPER_PREFS, enabled: false }, url)).toBe(false);
  });

  it("有图且开着：显示", () => {
    expect(wallpaperVisible({ ...DEFAULT_WALLPAPER_PREFS, enabled: true }, url)).toBe(true);
  });
});

describe("CSS 变量与上屏", () => {
  function fakeRoot(): {
    dataset: Record<string, string | undefined>;
    style: { setProperty(name: string, value: string): void; vars: Record<string, string> };
  } {
    const vars: Record<string, string> = {};
    return {
      dataset: {},
      style: {
        vars,
        setProperty: (name: string, value: string) => {
          vars[name] = value;
        }
      }
    };
  }

  it("压暗百分比换成 0~0.8 的小数，模糊带 px", () => {
    expect(wallpaperCssVars({ enabled: true, dim: 32, blur: 6 })).toEqual({
      [WALLPAPER_CSS_VARS.dim]: "0.32",
      [WALLPAPER_CSS_VARS.blur]: "6px"
    });
  });

  it("`url()` 的空值落成 none（样式表那边不用再判一次）", () => {
    expect(wallpaperImageValue(null)).toBe("none");
    expect(wallpaperImageValue("")).toBe("none");
    expect(wallpaperImageValue("data:image/jpeg;base64,AAA")).toBe(
      'url("data:image/jpeg;base64,AAA")'
    );
  });

  it("开着：data-wallpaper=on 且三枚变量都写进去", () => {
    const root = fakeRoot();
    applyWallpaperToDocument(
      root as unknown as HTMLElement,
      { enabled: true, dim: 12, blur: 16 },
      "data:image/jpeg;base64,AAA"
    );
    expect(root.dataset["wallpaper"]).toBe("on");
    expect(root.style.vars[WALLPAPER_CSS_VARS.dim]).toBe("0.12");
    expect(root.style.vars[WALLPAPER_CSS_VARS.blur]).toBe("16px");
    expect(root.style.vars[WALLPAPER_CSS_VARS.image]).toBe('url("data:image/jpeg;base64,AAA")');
  });

  it("关掉：`--wp-image` 必须落回 none——几 MB 的 data URL 不许留在 DOM 上陪着重算样式", () => {
    const root = fakeRoot();
    applyWallpaperToDocument(
      root as unknown as HTMLElement,
      { enabled: false, dim: 32, blur: 6 },
      "data:image/jpeg;base64,AAA"
    );
    expect(root.dataset["wallpaper"]).toBe("off");
    expect(root.style.vars[WALLPAPER_CSS_VARS.image]).toBe("none");
  });
});

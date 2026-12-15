/**
 * 壁纸层的偏好与上屏（2026-12-14）。
 *
 * 【它为什么不进 appearance.json】
 * 外观设置那份 JSON（`appearance:get/save` 那条 zod 形状）管的是**我们提供的东西**：
 * 皮肤、配色、字号、密度。壁纸是**用户自己给的一张图 + 三个观感数**，图在应用数据目录
 * （`wallpaper/wallpaper.jpg`），数在这里。把三个数塞进那份 JSON 只有一个后果：
 * 一次读盘失败的回执要顺着 zod 形状传一遍，而那张图本身仍然不在里面——两处各管一半。
 * ⇒ 判据住这里一份（与开机动画的三档、音效开关同一套做法：都住 localStorage）。
 *
 * 【哪些是纯函数、哪些碰 DOM】
 * 偏好读写与判定全是不碰 DOM 的纯函数（`readWallpaperPrefs` / `wallpaperCssVars` /
 * `wallpaperVisible`），单测跑在 node 里；只有 `applyWallpaperToDocument` 碰 `<html>`。
 *
 * 【`--wp-image` 是一个 data URL】
 * 走的正是 CSP 已经放行的 `data:`（`renderer-csp.ts`: `img-src 'self' data: blob:`）。
 * 不给 CSP 加 `file:` 是本轮的一个硬取舍：页面能读本机任意路径的图，
 * 等于把"窗口里能显示什么"的决定权从主进程挪到了 CSS。
 */

import {
  DEFAULT_WALLPAPER_BLUR,
  DEFAULT_WALLPAPER_DIM,
  clampWallpaperBlur,
  clampWallpaperDim
} from "@mochen/contracts";

/** 长期偏好（localStorage）。三个数一起存一个键：它们是一套观感，不该分三次写。 */
export const WALLPAPER_PREFS_KEY = "mochen.wallpaper:prefs";

/** 壁纸亮度/清晰度的三档。`enabled: false` = 图还在盘上，只是这次不贴。 */
export interface WallpaperPrefs {
  enabled: boolean;
  /** 压暗百分比（0~80）。 */
  dim: number;
  /** 模糊像素（0~24）。 */
  blur: number;
}

export const DEFAULT_WALLPAPER_PREFS: WallpaperPrefs = {
  enabled: true,
  dim: DEFAULT_WALLPAPER_DIM,
  blur: DEFAULT_WALLPAPER_BLUR
};

/**
 * 偏好存储。`window` 不在（单测跑在 node 里）或 localStorage 被禁时当没有存储，
 * 读写一律按出厂值走——不抛、不阻塞启动。
 */
export function wallpaperPreferenceStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 把盘上/内存里的任意值收成一份合法偏好。
 *
 * 逐字段兜：`enabled` 不是布尔就按出厂（true），两个数交给 contracts 的 clamp
 * （越界夹回、NaN 回默认）。**不整体丢弃**——用户调好的模糊度不该因为另一个字段坏掉就没了。
 */
export function sanitizeWallpaperPrefs(raw: unknown): WallpaperPrefs {
  if (raw === null || typeof raw !== "object") return { ...DEFAULT_WALLPAPER_PREFS };
  const record = raw as Record<string, unknown>;
  return {
    enabled: typeof record["enabled"] === "boolean" ? record["enabled"] : true,
    dim: clampWallpaperDim(record["dim"]),
    blur: clampWallpaperBlur(record["blur"])
  };
}

export function readWallpaperPrefs(
  storage: Pick<Storage, "getItem"> | null = wallpaperPreferenceStorage()
): WallpaperPrefs {
  try {
    const text = storage?.getItem(WALLPAPER_PREFS_KEY);
    if (text === null || text === undefined || text.trim() === "") {
      return { ...DEFAULT_WALLPAPER_PREFS };
    }
    return sanitizeWallpaperPrefs(JSON.parse(text) as unknown);
  } catch {
    // 坏 JSON（手改过、写一半崩了）按出厂值：不因为一行垃圾就让壁纸永远不显示。
    return { ...DEFAULT_WALLPAPER_PREFS };
  }
}

export function writeWallpaperPrefs(
  storage: Pick<Storage, "setItem"> | null,
  prefs: WallpaperPrefs
): void {
  try {
    storage?.setItem(WALLPAPER_PREFS_KEY, JSON.stringify(sanitizeWallpaperPrefs(prefs)));
  } catch {
    // 配额满 / 隐私模式：偏好这次不落盘，界面照旧生效（下次启动回到出厂值）。
  }
}

/**
 * 这一格到底上不上屏：**有图**且**开着**。
 *
 * 两件事分开是因为"关掉"不等于"删掉"：用户只是想静一静看看素底，
 * 不该逼他重新选一次图。
 */
export function wallpaperVisible(prefs: WallpaperPrefs, dataUrl: string | null): boolean {
  return prefs.enabled && dataUrl !== null && dataUrl !== "";
}

/** 三枚 CSS 变量的名字（样式表与守卫都读它们，不在两处各拼一次字符串）。 */
export const WALLPAPER_CSS_VARS = {
  image: "--wp-image",
  blur: "--wp-blur",
  dim: "--wp-dim"
} as const;

/**
 * 偏好 → CSS 变量。
 *
 * `dim` 换算成 0~0.8 的小数交给 `brightness(calc(1 - var(--wp-dim)))`：
 * 之所以不直接写 `brightness(0.68)`，是因为样式表里要能跟着滑杆**连续**变，
 * 而每变一次都重写整条 filter 就等于把"亮度"这件事的判据搬到 JS 里（它该在 CSS）。
 */
export function wallpaperCssVars(prefs: WallpaperPrefs): Record<string, string> {
  return {
    [WALLPAPER_CSS_VARS.blur]: `${clampWallpaperBlur(prefs.blur)}px`,
    [WALLPAPER_CSS_VARS.dim]: (clampWallpaperDim(prefs.dim) / 100).toFixed(2)
  };
}

/** 把一张图收成 CSS 的 `url()`。data URL 本来就不含引号与括号，这里再兜一层空值。 */
export function wallpaperImageValue(dataUrl: string | null): string {
  if (dataUrl === null || dataUrl === "") return "none";
  return `url("${dataUrl}")`;
}

/**
 * 上屏。`data-wallpaper="on"` 是样式表那一侧的总开关（三栏放行、底层定位都挂在它上面），
 * 变量是数值那一半。
 *
 * 「关掉」时把 `--wp-image` 写成 `none` 而不是留着：留一个几 MB 的 data URL 在 DOM 上，
 * 每次样式重算都要带着它，而屏幕上根本不画。
 */
export function applyWallpaperToDocument(
  root: HTMLElement,
  prefs: WallpaperPrefs,
  dataUrl: string | null
): void {
  const visible = wallpaperVisible(prefs, dataUrl);
  root.dataset["wallpaper"] = visible ? "on" : "off";
  const vars = wallpaperCssVars(prefs);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  root.style.setProperty(WALLPAPER_CSS_VARS.image, wallpaperImageValue(visible ? dataUrl : null));
}

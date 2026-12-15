import { defineStore } from "pinia";
import type { WallpaperPickResult } from "@mochen/contracts";
import {
  DEFAULT_WALLPAPER_PREFS,
  readWallpaperPrefs,
  sanitizeWallpaperPrefs,
  wallpaperPreferenceStorage,
  writeWallpaperPrefs,
  type WallpaperPrefs
} from "../utils/wallpaper";

/**
 * 壁纸的状态（2026-12-14）。
 *
 * 【为什么单开一个 store，而不是塞进 useAppearanceStore】
 * 外观那份 store 的每一笔改动都以「整份写回 `appearance:save`」收尾；壁纸没有那条通道：
 * 图走三条无参 IPC（选/读/删），三个观感数走 localStorage。
 * 硬塞进去会让 `update()` 里出现一条"这个字段不用写盘"的分支——那正是两份判据的开头。
 *
 * 【三层状态各自从哪来】
 *   `prefs`   盘上的长期偏好（localStorage，`utils/wallpaper.ts` 一处判据）；
 *   `dataUrl` 主进程 `appearanceLoadWallpaper()` 读回的那张缩过的图（那是**唯一**一份字节）；
 *   `error`   上一次动作失败时的人话，界面原样显示，不许 catch 掉。
 *
 * 【为什么 action 里都要判 api 在不在】单测与 SSR 都没有 `window.mochen`；
 * 少这一道，测试里一个 `hydrate()` 就把整个 store 炸掉，而它本该只是"什么都没做"。
 */
function rendererApi(): Window["mochen"] | null {
  try {
    return typeof window === "undefined" ? null : (window.mochen ?? null);
  } catch {
    return null;
  }
}

/** 选图/清除失败时的统一落法：有话说就说，没话说也别留一条空行在界面上。 */
function messageOf(result: { message?: string } | null, fallback: string): string {
  const text = result?.message ?? "";
  return text.trim() === "" ? fallback : text;
}

export const useWallpaperStore = defineStore("wallpaper", {
  state: () => ({
    prefs: { ...DEFAULT_WALLPAPER_PREFS } as WallpaperPrefs,
    /** 当前贴的那张图（data URL）。null = 盘上没有。 */
    dataUrl: null as string | null,
    /** 偏好与图都问过盘了。首帧到这一刻之间界面不贴图，不闪。 */
    loaded: false,
    /** 选图框开着（按钮要禁用，避免连点弹两个框）。 */
    picking: false,
    /** 上一次动作失败的人话；成功时清空。 */
    error: ""
  }),

  getters: {
    /** 有图就是"存过一张"——`clear` 之后是 false。 */
    hasImage: (state): boolean => state.dataUrl !== null,
    /** 这一格此刻上不上屏（关掉≠删掉，见 utils/wallpaper 的 `wallpaperVisible`）。 */
    visible(state): boolean {
      return state.prefs.enabled && state.dataUrl !== null;
    }
  },

  actions: {
    /** 启动时调一次：偏好从 localStorage、图从主进程读回。 */
    async hydrate(): Promise<void> {
      this.prefs = readWallpaperPrefs(wallpaperPreferenceStorage());
      const api = rendererApi();
      if (api !== null) {
        try {
          const result = await api.appearanceLoadWallpaper();
          this.dataUrl = result.status === "ok" ? result.dataUrl : null;
        } catch {
          // 读不回不是错误：这次启动没有壁纸，用户重选一张即可（下次选图会覆盖盘上那一份）。
          this.dataUrl = null;
        }
      }
      this.loaded = true;
    },

    /** 弹框选一张。取消不动现有壁纸；被拒要说清原因。 */
    async pick(): Promise<void> {
      const api = rendererApi();
      if (api === null || this.picking) return;
      this.picking = true;
      this.error = "";
      try {
        const result: WallpaperPickResult = await api.appearancePickWallpaper();
        if (result.status === "ok") {
          this.dataUrl = result.dataUrl;
          // 选完一定想看见它：上一次若手动关过，选新图这一下就当作"我要用它"。
          this.commitPrefs({ ...this.prefs, enabled: true });
        } else if (result.status === "rejected") {
          this.error = result.message;
        }
      } catch {
        this.error = "选图时出错了（主进程没有回话），再试一次。";
      } finally {
        this.picking = false;
      }
    },

    /** 移除：图真的从盘上删掉（`failed` 时保留当前壁纸并说实话）。 */
    async clear(): Promise<void> {
      const api = rendererApi();
      if (api === null) return;
      this.error = "";
      try {
        const result = await api.appearanceClearWallpaper();
        if (result.status === "failed") {
          this.error = messageOf(result, "删不掉壁纸文件，关掉再试。");
          return;
        }
        // cleared 与 no-file 都意味着盘上没有了：界面上那张图就没有出处，一起撤掉。
        this.dataUrl = null;
      } catch {
        this.error = "移除壁纸时出错了，再试一次。";
      }
    },

    /** 改三个观感数里的任意几个（夹回区间后落 localStorage，下一帧就生效）。 */
    setPrefs(patch: Partial<WallpaperPrefs>): void {
      this.commitPrefs({ ...this.prefs, ...patch });
    },

    /** 内部：一份合法偏好写进 state 与盘（两个入口共用，判据不抄第二遍）。 */
    commitPrefs(next: WallpaperPrefs): void {
      this.prefs = sanitizeWallpaperPrefs(next);
      writeWallpaperPrefs(wallpaperPreferenceStorage(), this.prefs);
    },

    /** 恢复默认观感（不动那张图）。 */
    resetPrefs(): void {
      this.commitPrefs({ ...DEFAULT_WALLPAPER_PREFS });
    }
  }
});

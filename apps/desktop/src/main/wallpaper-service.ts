import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  WALLPAPER_DATA_FILE,
  WALLPAPER_JPEG_QUALITY,
  WALLPAPER_MAX_SOURCE_BYTES,
  WALLPAPER_SOURCE_EXTS,
  fitWallpaperSize,
  wallpaperDataUrl,
  wallpaperRejectMessage,
  wallpaperSourceAccepted,
  type WallpaperClearResult,
  type WallpaperLoadResult,
  type WallpaperPickResult
} from "@mochen/contracts";
import { handleTrusted, type IpcRegistrar } from "./ipc-guard.js";

/**
 * 壁纸服务（2026-12-14）。三条通道，**一条参数都不收**。
 *
 * 【为什么选图必须在主进程】与 `materials:upload-*` 同一条理由，但这里更要紧：
 * 素材上传写进书里、书在书根下面；壁纸是**当资源加载到页面上**的图。
 * 渲染层要是能递路径，就等于页面能指定"从磁盘任意位置取一张图来画"——
 * 那正是 CSP 的 `img-src` 在挡的那一类事（`img-src 'self' data: blob:`，没有 `file:`）。
 * ⇒ 路径只在主进程里出现一次：用户点出来的那一个。
 *
 * 【为什么在这里缩放】见 contracts `wallpaper.ts` 的头注释。一句话：
 * 6000×4000 的图原样 base64 进 CSS 是一串十几 MB 的字符串，首帧解析它纯属自找。
 * 缩到长边 2560、编成 JPEG q82，通常 300~800KB，`data:` 那一串稳稳在可接受区间。
 *
 * 【为什么落盘走"临时名 + rename"】`writeFile` 直接写目标名，写到一半断电就是半张图——
 * 下次启动读回它、贴上去，用户看到的是一片花。rename 在同一分区上是原子的：
 * 要么还是旧壁纸，要么已经是新壁纸，不存在"半张"。
 */
export interface WallpaperDialogLike {
  showOpenDialog(options: {
    title: string;
    filters?: { name: string; extensions: string[] }[];
    properties: string[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

/**
 * `nativeImage` 的窄面。只声明本服务真用到的四个成员——
 * 完整类型会把 electron 拖进单测（与 `material-upload.ts` 对 dialog 的做法同源）。
 */
export interface WallpaperImageLike {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(options: {
    width: number;
    height: number;
    quality?: "good" | "better" | "best";
  }): WallpaperImageLike;
  toJPEG(quality: number): Buffer;
}

export interface WallpaperServiceDeps {
  /** 壁纸目录（绝对路径）。不存在时由本服务自己建。 */
  dir: () => string;
  dialog: WallpaperDialogLike;
  /** 解码器（主进程传 `nativeImage.createFromPath`，单测传假的）。 */
  imageFrom: (filePath: string) => WallpaperImageLike;
}

export interface WallpaperService {
  pick(): Promise<WallpaperPickResult>;
  load(): Promise<WallpaperLoadResult>;
  clear(): Promise<WallpaperClearResult>;
}

function targetPath(dir: string): string {
  return path.join(dir, WALLPAPER_DATA_FILE);
}

export function createWallpaperService(deps: WallpaperServiceDeps): WallpaperService {
  /**
   * 原子写：先建目录 → 写 `<名字>.tmp` → rename 覆盖目标名。
   * `.tmp` 与被覆盖的那一份同目录，保证 rename 落在同一分区（跨分区 rename 会退化成复制，就不原子了）。
   */
  async function writeWallpaper(jpeg: Buffer): Promise<boolean> {
    const dir = deps.dir();
    const target = targetPath(dir);
    const temp = `${target}.tmp`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(temp, jpeg);
      await rename(temp, target);
      return true;
    } catch {
      // 临时文件留在盘上是垃圾：尽力清一次，清不掉也不改回执（回执说的是"存没存上"）。
      await unlink(temp).catch(() => null);
      return false;
    }
  }

  return {
    async pick(): Promise<WallpaperPickResult> {
      const picked = await deps.dialog.showOpenDialog({
        title: "选择壁纸图片",
        // 筛选器只是方便；真判据在下面那两道（扩展名 + 能不能解开）——用户可以点"所有文件"。
        filters: [
          { name: "图片", extensions: [...WALLPAPER_SOURCE_EXTS] },
          { name: "所有文件", extensions: ["*"] }
        ],
        properties: ["openFile"]
      });
      if (picked.canceled) return { status: "canceled" };
      const source = picked.filePaths[0];
      if (source === undefined) return { status: "canceled" };

      if (!wallpaperSourceAccepted(source)) {
        return {
          status: "rejected",
          reason: "unsupported",
          message: wallpaperRejectMessage("unsupported")
        };
      }

      const info = await stat(source).catch(() => null);
      if (info === null || !info.isFile()) {
        return {
          status: "rejected",
          reason: "unreadable",
          message: wallpaperRejectMessage("unreadable")
        };
      }
      // 大小按**原图**判：文件选择框那边看得到的是原图大小，用户对得上号。
      if (info.size > WALLPAPER_MAX_SOURCE_BYTES) {
        return {
          status: "rejected",
          reason: "too-large",
          message: wallpaperRejectMessage("too-large")
        };
      }

      const image = deps.imageFrom(source);
      // `nativeImage` 对"扩展名对但内容不是图"的情况不抛，只回一张空图——isEmpty 才是真判据。
      if (image.isEmpty()) {
        return {
          status: "rejected",
          reason: "unreadable",
          message: wallpaperRejectMessage("unreadable")
        };
      }

      const sourceSize = image.getSize();
      const fit = fitWallpaperSize(sourceSize.width, sourceSize.height);
      const encoded =
        fit.width === sourceSize.width && fit.height === sourceSize.height
          ? image
          : // `quality: "best"` 是缩图的采样档，不是压缩质量；压缩质量在 toJPEG 那一步。
            image.resize({ width: fit.width, height: fit.height, quality: "best" });
      const jpeg = encoded.toJPEG(WALLPAPER_JPEG_QUALITY);
      if (jpeg.byteLength === 0) {
        return {
          status: "rejected",
          reason: "unreadable",
          message: wallpaperRejectMessage("unreadable")
        };
      }

      if (!(await writeWallpaper(jpeg))) {
        return {
          status: "rejected",
          reason: "write-failed",
          message: wallpaperRejectMessage("write-failed")
        };
      }

      return {
        status: "ok",
        dataUrl: wallpaperDataUrl(jpeg.toString("base64")),
        fileName: path.basename(source),
        width: fit.width,
        height: fit.height,
        byteSize: jpeg.byteLength
      };
    },

    async load(): Promise<WallpaperLoadResult> {
      const bytes = await readFile(targetPath(deps.dir())).catch(() => null);
      // 空文件按"没有"处理：上一次写到一半崩了留下的 0 字节贴上去就是一块纯黑，
      // 而"没有壁纸"至少是诚实的（用户会去重选，而不是盯着一块黑猜哪里坏了）。
      if (bytes === null || bytes.byteLength === 0) return { status: "none" };
      return {
        status: "ok",
        dataUrl: wallpaperDataUrl(bytes.toString("base64")),
        byteSize: bytes.byteLength
      };
    },

    async clear(): Promise<WallpaperClearResult> {
      const target = targetPath(deps.dir());
      const info = await stat(target).catch(() => null);
      if (info === null) return { status: "no-file" };
      try {
        await unlink(target);
        return { status: "cleared" };
      } catch {
        // 占用 / 权限：说真话。渲染层据此保留当前壁纸，不假装已经撤下。
        return { status: "failed", message: "删不掉壁纸文件（可能正被占用），关掉再试。" };
      }
    }
  };
}

export function registerWallpaperIpc(register: IpcRegistrar, service: WallpaperService): void {
  // 三条都无参：选图框在主进程弹，落点与文件名也全在主进程定。
  handleTrusted(register, IPC_CHANNELS.appearancePickWallpaper, () => service.pick());
  handleTrusted(register, IPC_CHANNELS.appearanceLoadWallpaper, () => service.load());
  handleTrusted(register, IPC_CHANNELS.appearanceClearWallpaper, () => service.clear());
}

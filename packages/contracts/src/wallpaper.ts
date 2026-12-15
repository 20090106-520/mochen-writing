/**
 * 壁纸层（2026-12-14）：用户自己的那张图，垫在整窗最底下。
 *
 * 【为什么它不属于皮肤】
 * 皮肤是**我们挑的**（26 套，id 在枚举里，素材在仓里，出处与许可一条条记在
 * `docs/ATTRIBUTION.md`）；壁纸是**用户给的**，路径任意、许可只有他自己知道。
 * 两者的白名单逻辑正好相反：皮肤必须"枚举里有"才许上屏，壁纸必须"没人能替用户指定路径"才安全。
 * ⇒ 壁纸不进 `APPEARANCE_ARTS` 那类枚举，它是**外观设置里单独的一格**；
 *   而且它的图**只能由主进程弹框选**（与 `materials:upload-*` 同一条规矩：
 *   渲染层连一个路径都递不进来，也就不存在"传个 `../../` 读到别处再当壁纸挂上去"这条路）。
 *
 * 【为什么要缩放】
 * 用户随手一张 6000×4000 的图，原样 base64 进 CSS 变量会是一串十几 MB 的字符串：
 * 首帧要解析它、每次重刷外观都要再拼一遍。所以选图那一刻就按长边 `WALLPAPER_MAX_EDGE`
 * 缩一次、转成 JPEG 落盘，**之后每次读回的都是这一份**——盘上一份、内存一份，两份同一个源。
 *
 * 【为什么落盘而不放 localStorage】
 * 渲染层的 localStorage 有 5~10MB 的硬上限，一张图就能填满；而且它本身也是明文文件，
 * 换个位置存并不更安全。落进应用自己的数据目录（`wallpaper/wallpaper.jpg`）有一个明确的好处：
 * 「移除壁纸」是真的删文件，不是"写个空串占着位置"。
 */

/** 盘上那份的唯一文件名。缩放后的 JPEG 只有这一个落点，不按时间戳堆历史。 */
export const WALLPAPER_DATA_FILE = "wallpaper.jpg";

/** 原图上限（缩放**之前**的字节数）。超过它不是图太大，是选错了文件。 */
export const WALLPAPER_MAX_SOURCE_BYTES = 64 * 1024 * 1024;

/** 缩放后的长边上限。4K 屏整窗再宽也不会超过它；小图不放大。 */
export const WALLPAPER_MAX_EDGE = 2560;

/** 落盘 JPEG 的质量。82 是"看不出来是压过的"与"文件别太大"之间的老档位。 */
export const WALLPAPER_JPEG_QUALITY = 82;

/** 认的源图扩展名（小写比较）。`webp` 与 `bmp` 都交给 `nativeImage` 自己解。 */
export const WALLPAPER_SOURCE_EXTS = ["png", "jpg", "jpeg", "webp", "bmp"] as const;

/**
 * 暗化与模糊的取值区间（渲染层滑杆与校验共用这一份）。
 *
 * 暗化用**百分比**（0 = 原图亮度，80 = 压到两成亮）；模糊用**像素**（0 = 原图，24 = 只剩色块）。
 * 两个上限都刻意没到 100：壁纸是为了"看得见自己那张图"，压成纯黑或糊成一片都没有意义。
 */
export const WALLPAPER_DIM_LIMITS = { min: 0, max: 80 } as const;
export const WALLPAPER_BLUR_LIMITS = { min: 0, max: 24 } as const;

/** 出厂观感：压三成暗、糊 6px。字压在上面读得清，图的轮廓还在。 */
export const DEFAULT_WALLPAPER_DIM = 32;
export const DEFAULT_WALLPAPER_BLUR = 6;

/** 选图/读回/移除三件事的回话。三种结局各是一个可判别的 `status`，不做"空对象表示成功"。 */
export type WallpaperPickResult =
  | {
      status: "ok";
      dataUrl: string;
      fileName: string;
      width: number;
      height: number;
      byteSize: number;
    }
  | { status: "canceled" }
  | { status: "rejected"; reason: WallpaperRejectReason; message: string };

export type WallpaperRejectReason =
  "unsupported" | "unreadable" | "too-large" | "write-failed" | "read-failed";

export type WallpaperLoadResult =
  { status: "ok"; dataUrl: string; byteSize: number } | { status: "none" };

/**
 * 移除壁纸的回话。`failed` 单独一档：文件可能正被占用（Windows 上重新选图刚写完、
 * 或用户在资源管理器里预览着它），那时"删除没成"必须说出来，不能假装 cleared。
 */
export type WallpaperClearResult =
  { status: "cleared" } | { status: "no-file" } | { status: "failed"; message: string };

/** 一句人话：这三种拒绝用户都可能撞上，每种都要说得出口。 */
export function wallpaperRejectMessage(reason: WallpaperRejectReason): string {
  switch (reason) {
    case "unsupported":
      return `这个格式读不了。用 ${WALLPAPER_SOURCE_EXTS.join(" / ")} 其中一种再试。`;
    case "unreadable":
      return "这张图打不开（可能已经损坏，或者不是真正的图片文件）。";
    case "too-large":
      return `原图超过 ${Math.round(WALLPAPER_MAX_SOURCE_BYTES / 1024 / 1024)} MB，换一张小些的，或者先缩一下再选。`;
    case "write-failed":
      return "写不进壁纸目录（磁盘满了或被占用），这次没有换成。";
    case "read-failed":
      return "读不回来了（文件可能被移走或损坏），重新选一张即可。";
  }
}

/** 文件名是不是认得的图片。只看扩展名——解码在 `nativeImage` 那一步，它才是真判据。 */
export function wallpaperSourceAccepted(fileName: string): boolean {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return false;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return (WALLPAPER_SOURCE_EXTS as readonly string[]).includes(ext);
}

/**
 * 等比缩到长边 ≤ `maxEdge`。**小图不放大**（放大只是把模糊糊得更贵）；
 * 已经在上限内的原尺寸返回，调用方据此可以不 resize、直接编 JPEG。
 */
export function fitWallpaperSize(
  width: number,
  height: number,
  maxEdge: number = WALLPAPER_MAX_EDGE
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= 0) return { width: 0, height: 0 };
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  // 至少留 1 像素：极端长条图（10000×3）缩完不足 1 时 Math.round 会给出 0，尺寸为 0 的图编不出来。
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

/**
 * 拼出 `dataUrl`。MIME 写死 JPEG：落盘那一份就是 JPEG 编出来的。
 *
 * 【为什么入参是 base64 字符串而不是字节】contracts 是**三端共用**的包，
 * 不该为了一个字符串前缀把 Node 的 `Buffer` 拖进来（渲染层也 import 这个包）。
 * base64 那一步留在主进程（它本来就有 Buffer），这里只负责形状。
 */
export function wallpaperDataUrl(jpegBase64: string): string {
  return `data:image/jpeg;base64,${jpegBase64}`;
}

/** 取整并夹进区间（滑杆与老偏好都过这一步，坏值一律夹，不抛）。 */
export function clampWallpaperDim(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : NaN;
  if (Number.isNaN(n)) return DEFAULT_WALLPAPER_DIM;
  return Math.min(WALLPAPER_DIM_LIMITS.max, Math.max(WALLPAPER_DIM_LIMITS.min, n));
}

export function clampWallpaperBlur(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : NaN;
  if (Number.isNaN(n)) return DEFAULT_WALLPAPER_BLUR;
  return Math.min(WALLPAPER_BLUR_LIMITS.max, Math.max(WALLPAPER_BLUR_LIMITS.min, n));
}

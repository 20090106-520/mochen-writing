import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  WALLPAPER_DATA_FILE,
  WALLPAPER_JPEG_QUALITY,
  WALLPAPER_MAX_EDGE,
  WALLPAPER_MAX_SOURCE_BYTES
} from "@mochen/contracts";
import {
  createWallpaperService,
  type WallpaperDialogLike,
  type WallpaperImageLike
} from "./wallpaper-service.js";

/**
 * 壁纸服务用例（2026-12-14）。真文件系统跑全链，选图框与解码器是假的
 * （与 `material-upload.test.ts` 同一口径）：读盘、缩放判定、原子写、改名覆盖全是真的，
 * 只有"弹框"和"解码"这两件碰 Electron 的事被换掉。
 */

const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

/** 一个临时目录当壁纸落点；`withSource` 时再造一个假的源图文件。 */
async function sandbox(payload = Buffer.from("fake-png-bytes")): Promise<{
  dir: string;
  source: string;
}> {
  const root = await mkdtemp(path.join(tmpdir(), "mochen-wallpaper-"));
  dirs.push(root);
  const dir = path.join(root, "wallpaper");
  const source = path.join(root, "我的图.png");
  await writeFile(source, payload);
  return { dir, source };
}

function dialogPicking(filePaths: string[], canceled = false): WallpaperDialogLike {
  return { showOpenDialog: async () => ({ canceled, filePaths }) };
}

interface FakeImage extends WallpaperImageLike {
  readonly resizedTo: Array<{ width: number; height: number }>;
  readonly jpegQualities: number[];
}

/** 一台假解码器：给定尺寸，`resize` 记下参数并把尺寸换掉（与 nativeImage 的行为同形）。 */
function fakeImage(
  size: { width: number; height: number },
  options: { empty?: boolean; jpeg?: Buffer } = {}
): FakeImage {
  const resizedTo: Array<{ width: number; height: number }> = [];
  const jpegQualities: number[] = [];
  let current = size;
  const image: FakeImage = {
    resizedTo,
    jpegQualities,
    isEmpty: () => options.empty === true,
    getSize: () => current,
    resize(options2) {
      resizedTo.push({ width: options2.width, height: options2.height });
      current = { width: options2.width, height: options2.height };
      return image;
    },
    toJPEG(quality) {
      jpegQualities.push(quality);
      // 默认回一段固定字节：用例只关心"写下去的是不是这一段"，不关心 JPEG 本身长什么样。
      return options.jpeg ?? Buffer.from(`jpeg:${current.width}x${current.height}`);
    }
  };
  return image;
}

describe("pick：选图 → 缩放 → 编 JPEG → 原子落盘", () => {
  it("用户关掉框：回 canceled，不写任何文件", async () => {
    const { dir } = await sandbox();
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([], true),
      imageFrom: () => fakeImage({ width: 10, height: 10 })
    });
    expect(await svc.pick()).toEqual({ status: "canceled" });
    expect(await readdir(path.dirname(dir)).catch(() => [])).not.toContain("wallpaper");
  });

  it("选了认不出的格式：回 unsupported，并且根本不去解码它", async () => {
    const { dir, source } = await sandbox();
    const mov = source.replace(/\.png$/u, ".mov");
    await writeFile(mov, "not-an-image");
    let decoded = false;
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([mov]),
      imageFrom: () => {
        decoded = true;
        return fakeImage({ width: 10, height: 10 });
      }
    });
    const result = await svc.pick();
    expect(result.status).toBe("rejected");
    expect(result).toMatchObject({ reason: "unsupported" });
    expect(decoded).toBe(false);
  });

  it("文件已经不在了：回 unreadable，文案说的是打不开而不是格式不对", async () => {
    const { dir, source } = await sandbox();
    await rm(source);
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 10, height: 10 })
    });
    expect(await svc.pick()).toMatchObject({ status: "rejected", reason: "unreadable" });
  });

  it("原图超过 64MB：按原图大小判 too-large，不进入解码", async () => {
    const { dir, source } = await sandbox();
    // 不真写 64MB：判据读的是 stat 的 size，直接把文件撑到上限之上再多一个字节。
    const { open } = await import("node:fs/promises");
    const handle = await open(source, "r+");
    await handle.truncate(WALLPAPER_MAX_SOURCE_BYTES + 1);
    await handle.close();
    let decoded = false;
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => {
        decoded = true;
        return fakeImage({ width: 10, height: 10 });
      }
    });
    expect(await svc.pick()).toMatchObject({ status: "rejected", reason: "too-large" });
    expect(decoded).toBe(false);
  });

  it("解出来是空图（扩展名对、内容不是图）：回 unreadable", async () => {
    const { dir, source } = await sandbox();
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 0, height: 0 }, { empty: true })
    });
    expect(await svc.pick()).toMatchObject({ status: "rejected", reason: "unreadable" });
  });

  it("长边超上限的大图：等比缩到上限，落盘的就是缩过的那一张", async () => {
    const { dir, source } = await sandbox();
    const image = fakeImage({ width: 6000, height: 4000 });
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => image
    });
    const result = await svc.pick();
    expect(image.resizedTo).toEqual([{ width: WALLPAPER_MAX_EDGE, height: 1707 }]);
    expect(image.jpegQualities).toEqual([WALLPAPER_JPEG_QUALITY]);
    expect(result).toMatchObject({ status: "ok", width: 2560, height: 1707 });
    expect(await readFile(path.join(dir, WALLPAPER_DATA_FILE), "utf8")).toBe("jpeg:2560x1707");
  });

  it("小图不放大：不调 resize，直接编 JPEG", async () => {
    const { dir, source } = await sandbox();
    const image = fakeImage({ width: 800, height: 600 });
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => image
    });
    const result = await svc.pick();
    expect(image.resizedTo).toEqual([]);
    expect(result).toMatchObject({ status: "ok", width: 800, height: 600 });
  });

  it("回执带 data:image/jpeg;base64 前缀与真实字节数（渲染层直接贴这个串）", async () => {
    const { dir, source } = await sandbox();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 320, height: 200 }, { jpeg })
    });
    const result = await svc.pick();
    if (result.status !== "ok") throw new Error(`应当成功，实际 ${result.status}`);
    expect(result.dataUrl).toBe(`data:image/jpeg;base64,${jpeg.toString("base64")}`);
    expect(result.byteSize).toBe(jpeg.byteLength);
    expect(result.fileName).toBe("我的图.png");
  });

  it("编不出 JPEG（0 字节）：回 unreadable，不把空文件写进壁纸目录", async () => {
    const { dir, source } = await sandbox();
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 100, height: 100 }, { jpeg: Buffer.alloc(0) })
    });
    expect(await svc.pick()).toMatchObject({ status: "rejected", reason: "unreadable" });
    expect(await readdir(dir).catch(() => [])).not.toContain(WALLPAPER_DATA_FILE);
  });

  it("目录建不出来（落点被一个同名文件占着）：回 write-failed，不抛", async () => {
    const { dir, source } = await sandbox();
    // 把壁纸目录这个名字先占成**文件**：mkdir 会 EEXIST（非 recursive 语义下它不认这个"目录"）。
    await writeFile(dir, "我是个文件");
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 100, height: 100 })
    });
    expect(await svc.pick()).toMatchObject({ status: "rejected", reason: "write-failed" });
  });

  it("重复选图是覆盖，不是堆积：目录里只有一份 wallpaper.jpg，也没有 .tmp 残留", async () => {
    const { dir, source } = await sandbox();
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 100, height: 100 })
    });
    await svc.pick();
    await svc.pick();
    expect((await readdir(dir)).sort()).toEqual([WALLPAPER_DATA_FILE]);
  });
});

describe("load / clear", () => {
  it("没存过：load 回 none（不是错误，重启首帧就是没有壁纸）", async () => {
    const { dir } = await sandbox();
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([]),
      imageFrom: () => fakeImage({ width: 1, height: 1 })
    });
    expect(await svc.load()).toEqual({ status: "none" });
  });

  it("存过：读回来的 dataUrl 与写下去的那一份逐字节同源", async () => {
    const { dir, source } = await sandbox();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43]);
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 256, height: 256 }, { jpeg })
    });
    await svc.pick();
    expect(await svc.load()).toEqual({
      status: "ok",
      dataUrl: `data:image/jpeg;base64,${jpeg.toString("base64")}`,
      byteSize: jpeg.byteLength
    });
  });

  it("盘上是 0 字节（上次写一半崩了）：当没有，不贴一块黑上去", async () => {
    const { dir } = await sandbox();
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, WALLPAPER_DATA_FILE), Buffer.alloc(0));
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([]),
      imageFrom: () => fakeImage({ width: 1, height: 1 })
    });
    expect(await svc.load()).toEqual({ status: "none" });
  });

  it("clear：删掉真的那一份，再删一次回 no-file", async () => {
    const { dir, source } = await sandbox();
    const svc = createWallpaperService({
      dir: () => dir,
      dialog: dialogPicking([source]),
      imageFrom: () => fakeImage({ width: 100, height: 100 })
    });
    await svc.pick();
    expect(await svc.clear()).toEqual({ status: "cleared" });
    expect(await readdir(dir)).toEqual([]);
    expect(await svc.clear()).toEqual({ status: "no-file" });
  });
});

import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { BookMeta, BookOpenResult } from "@mochen/contracts";
import { buildArchiveZip, readArchiveZip } from "@mochen/fs-store";
import {
  createBookArchiveService,
  type BookArchiveDialogLike,
  type BookArchiveServiceDeps
} from "./book-archive.js";

/**
 * 整本备份文件（2026-12-02）：导出什么、恢复的合并/覆盖各做什么、坏文件与越界路径怎么拒。
 * 用真临时目录而不是内存 fs——覆盖档要真的 rename 整书目录，这一步值得按盘上形状验。
 */

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true }).catch(() => undefined);
  roots.length = 0;
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "mochen-archive-"));
  roots.push(root);
  return root;
}

const META: BookMeta = {
  id: "b-archive",
  title: "海雾手记",
  schemaVersion: 1,
  stages: [{ id: "draft", name: "正文" }],
  activeStage: "draft",
  permissionMode: "full-access",
  chapterOrder: []
};

async function seedBook(root: string, chapterText = "正文一"): Promise<void> {
  await mkdir(path.join(root, "chapters"), { recursive: true });
  await mkdir(path.join(root, ".mochen", "data"), { recursive: true });
  await mkdir(path.join(root, ".mochen", "changes", "20261202"), { recursive: true });
  await mkdir(path.join(root, ".mochen", "backups", "book-2026-12-01-10-00-00-000"), {
    recursive: true
  });
  await writeFile(path.join(root, "book.json"), JSON.stringify(META));
  await writeFile(path.join(root, "chapters", "第一章.md"), chapterText);
  await writeFile(path.join(root, ".mochen", "data", "notes.json"), "[]");
  await writeFile(path.join(root, ".mochen", "changes", "20261202", "第一章.md.bak"), "旧稿");
  await writeFile(
    path.join(root, ".mochen", "backups", "book-2026-12-01-10-00-00-000", "book.json"),
    "{}"
  );
  await writeFile(path.join(root, "chapters", "第一章.md.mochen-tmp-dead"), "半成品");
}

function dialogOf(savePath: string, openPath: string): BookArchiveDialogLike {
  return {
    showSaveDialog: async () => ({ canceled: false, filePath: savePath }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [openPath] })
  };
}

function serviceFor(
  root: string,
  dialog: BookArchiveDialogLike,
  hooks: { closeBook?: () => Promise<void> } = {}
) {
  const deps: BookArchiveServiceDeps = {
    bookRoot: () => root,
    closeBook: hooks.closeBook ?? (async () => undefined),
    openBook: async (dir): Promise<BookOpenResult> => ({
      rootPath: dir,
      meta: JSON.parse(await readFile(path.join(dir, "book.json"), "utf8")) as BookMeta,
      docs: []
    }),
    dialog,
    now: () => new Date(2026, 11, 2, 10, 0, 0)
  };
  return createBookArchiveService(deps);
}

describe("exportArchive：一个文件里有什么", () => {
  it("正文、设定、改稿历史都在；书内备份与原子写半成品不在", async () => {
    const root = await tempRoot();
    await seedBook(root);
    const archive = path.join(await tempRoot(), "书.zip");
    const service = serviceFor(root, dialogOf(archive, ""));
    const result = await service.exportArchive();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.filePath).toBe(archive);
    expect(result.fileCount).toBe(4);
    const names = readArchiveZip(await readFile(archive))
      .map((entry) => entry.name)
      .sort();
    expect(names).toEqual([
      ".mochen/changes/20261202/第一章.md.bak",
      ".mochen/data/notes.json",
      "book.json",
      "chapters/第一章.md"
    ]);
  });

  it("没开书回 no-book；取消保存框既不写文件也不报错", async () => {
    const none = createBookArchiveService({
      bookRoot: () => null,
      closeBook: async () => undefined,
      openBook: async () => {
        throw new Error("不该打开");
      },
      dialog: dialogOf("", "")
    });
    expect(await none.exportArchive()).toEqual({
      ok: false,
      reason: "no-book",
      message: expect.stringContaining("还没打开作品")
    });

    const root = await tempRoot();
    await seedBook(root);
    const canceled = createBookArchiveService({
      bookRoot: () => root,
      closeBook: async () => undefined,
      openBook: async () => {
        throw new Error("不该打开");
      },
      dialog: {
        showSaveDialog: async () => ({ canceled: true }),
        showOpenDialog: async () => ({ canceled: true, filePaths: [] })
      }
    });
    expect(await canceled.exportArchive()).toEqual({ ok: false, reason: "canceled", message: "" });
  });
});

describe("restore：合并只补缺失，覆盖整书替换", () => {
  it("合并：已有文件一个字不动，缺的补上", async () => {
    const source = await tempRoot();
    await seedBook(source, "新版正文");
    const archive = path.join(await tempRoot(), "书.zip");
    await serviceFor(source, dialogOf(archive, "")).exportArchive();

    const target = await tempRoot();
    await seedBook(target, "旧版正文");
    // 只缺设定与改稿历史这两份：合并要把它们补上，同时不动已有的正文。
    await rm(path.join(target, ".mochen", "data", "notes.json"), { force: true });
    await rm(path.join(target, ".mochen", "changes", "20261202"), { recursive: true, force: true });
    const result = await serviceFor(target, dialogOf("", archive)).restore("merge");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe("merge");
    expect(result.skipped).toBe(2); // book.json + 第一章
    expect(result.fileCount).toBe(2); // notes + changes
    expect(await readFile(path.join(target, "chapters", "第一章.md"), "utf8")).toBe("旧版正文");
    expect(await readFile(path.join(target, ".mochen", "data", "notes.json"), "utf8")).toBe("[]");
  });

  it("覆盖：整书目录换掉，原书里多出来的文件消失，书重新打开", async () => {
    const source = await tempRoot();
    await seedBook(source, "新版正文");
    const archive = path.join(await tempRoot(), "书.zip");
    await serviceFor(source, dialogOf(archive, "")).exportArchive();

    const target = await tempRoot();
    await seedBook(target, "旧版正文");
    await writeFile(path.join(target, "chapters", "旧章.md"), "只存在于旧书");
    let closed = false;
    const result = await serviceFor(target, dialogOf("", archive), {
      closeBook: async () => {
        closed = true;
      }
    }).restore("overwrite");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe("overwrite");
    expect(closed).toBe(true);
    expect(await readFile(path.join(target, "chapters", "第一章.md"), "utf8")).toBe("新版正文");
    await expect(readFile(path.join(target, "chapters", "旧章.md"), "utf8")).rejects.toThrow();
    expect(result.book.rootPath).toBe(target);
  });

  it("不是 zip / 没有 book.json / 越界路径：一律 invalid-archive，书不动", async () => {
    const root = await tempRoot();
    await seedBook(root, "原样");
    const bad = path.join(await tempRoot(), "bad.zip");
    await writeFile(bad, "这不是 zip");
    expect(await serviceFor(root, dialogOf("", bad)).restore("merge")).toMatchObject({
      ok: false,
      reason: "invalid-archive"
    });

    const noMeta = path.join(await tempRoot(), "no-meta.zip");
    await writeFile(noMeta, buildArchiveZip([{ name: "chapters/a.md", data: new Uint8Array() }]));
    expect(await serviceFor(root, dialogOf("", noMeta)).restore("merge")).toMatchObject({
      ok: false,
      reason: "invalid-archive"
    });

    const evil = path.join(await tempRoot(), "evil.zip");
    await writeFile(
      evil,
      buildArchiveZip([
        { name: "book.json", data: new TextEncoder().encode(JSON.stringify(META)) },
        { name: "../逃出去.md", data: new TextEncoder().encode("x") }
      ])
    );
    expect(await serviceFor(root, dialogOf("", evil)).restore("merge")).toMatchObject({
      ok: false,
      reason: "invalid-archive"
    });
    await expect(readFile(path.join(root, "..", "逃出去.md"), "utf8")).rejects.toThrow();
    expect(await readFile(path.join(root, "chapters", "第一章.md"), "utf8")).toBe("原样");
  });
});

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PERMISSION_MODE } from "@mochen/contracts";
import { defaultAtomicFs, type AtomicWriteFs } from "@mochen/fs-store";

import { BROKEN_META_DIR, repairBookMetaFromBackup } from "./book-meta-repair.js";

/**
 * `book.json` 自救（2026-11-26）。
 *
 * 每条都断言**盘上到底剩了什么**——这一层的全部价值就是「书还能不能再打开」，
 * 只断言返回值的用例在「写回写错位置」时照样绿。
 */

let root = "";

function metaJson(title: string): string {
  return JSON.stringify(
    {
      id: "b1",
      title,
      schemaVersion: 1,
      stages: [{ id: "draft", name: "正文" }],
      activeStage: "draft",
      permissionMode: DEFAULT_PERMISSION_MODE,
      chapterOrder: []
    },
    null,
    2
  );
}

async function makeBackup(name: string, body: string | null): Promise<void> {
  const dir = path.join(root, ".mochen", "backups", name);
  await mkdir(dir, { recursive: true });
  if (body !== null) await writeFile(path.join(dir, "book.json"), body);
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-repair-"));
  await mkdir(path.join(root, "chapters"), { recursive: true });
  await writeFile(path.join(root, "book.json"), "{ 这不是 JSON");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("repairBookMetaFromBackup", () => {
  it("最新一份能解析的备份被写回书根；坏原文另存在 .mochen/broken 里", async () => {
    await makeBackup("book-2026-11-20-10-00-00", metaJson("旧备份"));
    await makeBackup("book-2026-11-25-10-00-00", metaJson("新备份"));

    const out = await repairBookMetaFromBackup(root, "{ 这不是 JSON", {
      now: () => new Date("2026-11-26T02:00:00.000Z")
    });

    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.backupName).toBe("book-2026-11-25-10-00-00");
    expect(out.meta.title).toBe("新备份");
    // 书根已经能解析了，而且就是备份里那份
    const written = JSON.parse(await readFile(path.join(root, "book.json"), "utf8")) as {
      title: string;
    };
    expect(written.title).toBe("新备份");
    // 坏原文一个字节没丢
    expect(out.brokenCopyRelPath.startsWith(`${BROKEN_META_DIR}/`)).toBe(true);
    expect(await readFile(path.join(root, ...out.brokenCopyRelPath.split("/")), "utf8")).toBe(
      "{ 这不是 JSON"
    );
  });

  it("最新那份备份自己也坏 ⇒ 跳过它，往更早的备份找", async () => {
    await makeBackup("book-2026-11-20-10-00-00", metaJson("能用"));
    await makeBackup("book-2026-11-25-10-00-00", "{ 坏备份");

    const out = await repairBookMetaFromBackup(root, "{ 这不是 JSON");

    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.backupName).toBe("book-2026-11-20-10-00-00");
    expect(out.meta.title).toBe("能用");
  });

  it("没有 backups 目录 ⇒ no-backup-dir，书根一个字节不动", async () => {
    const before = await readFile(path.join(root, "book.json"), "utf8");
    const out = await repairBookMetaFromBackup(root, before);

    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("no-backup-dir");
    expect(out.message).toContain(".mochen/backups");
    expect(await readFile(path.join(root, "book.json"), "utf8")).toBe(before);
  });

  it("备份都在、但没有一份带能解析的 book.json ⇒ no-backup，并报份数", async () => {
    await makeBackup("book-2026-11-20-10-00-00", "{ 坏备份");
    await makeBackup("book-2026-11-25-10-00-00", null);

    const out = await repairBookMetaFromBackup(root, "{ 这不是 JSON");

    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("no-backup");
    expect(out.message).toContain("2 份");
    // 书根仍是坏的那份：没找到可用的就不装作修好了
    expect(await readFile(path.join(root, "book.json"), "utf8")).toBe("{ 这不是 JSON");
  });

  it("写盘失败 ⇒ io-error，且不留下「书根被改、坏文件没存」的半套", async () => {
    await makeBackup("book-2026-11-25-10-00-00", metaJson("能用"));
    const brokenRenameFs: AtomicWriteFs = {
      ...defaultAtomicFs,
      rename: async () => {
        throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
      }
    };

    const out = await repairBookMetaFromBackup(root, "{ 这不是 JSON", { fs: brokenRenameFs });

    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("io-error");
    expect(out.message).toContain("EPERM");
    expect(await readFile(path.join(root, "book.json"), "utf8")).toBe("{ 这不是 JSON");
  });
});

describe("bookService.open 的自救接线", () => {
  it("book.json 坏了但备份可用 ⇒ 开书成功，回执带 repairedFrom，坏文件已另存", async () => {
    await makeBackup("book-2026-11-25-10-00-00", metaJson("备份里的书"));
    await writeFile(path.join(root, "chapters", "01.md"), "第一章正文\n");

    const { createBookService } = await import("./book-service.js");
    const service = createBookService({
      retention: () => ({ maxCount: 20, maxBytes: 10 * 1024 * 1024 })
    });

    const opened = await service.open(root);

    expect(opened.meta.title).toBe("备份里的书");
    expect(opened.repairedFrom?.backupName).toBe("book-2026-11-25-10-00-00");
    expect(opened.docs.map((doc) => doc.relPath)).toEqual(["chapters/01.md"]);
    // 快照也换了：后面读正文走的是修好的这本
    expect(service.current()?.meta.title).toBe("备份里的书");
    await service.close();
  });

  it("没有可用备份 ⇒ 抛出的话术里带「备份在哪、还能怎么救」", async () => {
    const { createBookService } = await import("./book-service.js");
    const service = createBookService({
      retention: () => ({ maxCount: 20, maxBytes: 10 * 1024 * 1024 })
    });

    await expect(service.open(root)).rejects.toThrow(/无法解析 book.json/);
    await expect(service.open(root)).rejects.toThrow(/备份/);
  });
});

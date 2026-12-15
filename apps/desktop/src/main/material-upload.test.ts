import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildArchiveZip } from "@mochen/fs-store";
import { createMaterialUploadService, type MaterialUploadDialogLike } from "./material-upload.js";

/**
 * 上传到素材库的用例（2026-12-13）。真文件系统跑全链（与 import-service 同一条口径）：
 * 选文件框是假的，读盘、解 docx、复制附件、createDocFile 的守卫全是真的。
 */

const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function tempBook(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "mochen-upload-"));
  dirs.push(dir);
  await mkdir(path.join(dir, "materials"), { recursive: true });
  return dir;
}

function dialogReturning(filePaths: string[], canceled = false): MaterialUploadDialogLike {
  return { showOpenDialog: async () => ({ canceled, filePaths }) };
}

function serviceFor(
  root: string | null,
  dialog: MaterialUploadDialogLike,
  docRelPaths: string[] = []
) {
  return createMaterialUploadService({
    book: () => (root === null ? null : { root, docRelPaths }),
    dialog
  });
}

/** 一份最小 docx：zip 里只需要 `word/document.xml`。 */
function docxBytes(text: string): Buffer {
  const xml = `<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`;
  return buildArchiveZip([{ name: "word/document.xml", data: new TextEncoder().encode(xml) }]);
}

describe("files", () => {
  it("没开书直接拒：no-book，不弹选文件框", async () => {
    let asked = false;
    const svc = createMaterialUploadService({
      book: () => null,
      dialog: {
        showOpenDialog: async () => {
          asked = true;
          return { canceled: true, filePaths: [] };
        }
      }
    });
    expect(await svc.files()).toMatchObject({ ok: false, reason: "no-book" });
    expect(asked).toBe(false);
  });

  it("用户点取消回 canceled（正常操作，不是故障）", async () => {
    const svc = serviceFor(await tempBook(), dialogReturning([], true));
    expect(await svc.files()).toMatchObject({ ok: false, reason: "canceled" });
  });

  it("txt：标题取文件名，正文进 materials/<标题>.md", async () => {
    const root = await tempBook();
    const file = path.join(root, "潮汐表.txt");
    await writeFile(file, "朔望大潮，初三与十八。\n", "utf8");
    const svc = serviceFor(root, dialogReturning([file]));
    const result = await svc.files();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.created).toHaveLength(1);
    expect(result.created[0]).toMatchObject({ title: "潮汐表", relPath: "materials/潮汐表.md" });
    const written = await readFile(path.join(root, "materials", "潮汐表.md"), "utf8");
    expect(written).toContain("title: 潮汐表");
    expect(written).toContain("朔望大潮，初三与十八。");
  });

  it("docx：解 word/document.xml 抽正文，zip 里的标签不进素材", async () => {
    const root = await tempBook();
    const file = path.join(root, "旧稿.docx");
    await writeFile(file, docxBytes("第一章的正文。"));
    const svc = serviceFor(root, dialogReturning([file]));
    const result = await svc.files();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const written = await readFile(path.join(root, "materials", "旧稿.md"), "utf8");
    expect(written).toContain("第一章的正文。");
    expect(written).not.toContain("<w:");
  });

  it("PDF 这类解不出字的：原样复制进 attachments，再写一张说明卡（写明读不到字）", async () => {
    const root = await tempBook();
    const file = path.join(root, "参考.pdf");
    await writeFile(file, Buffer.from([0x25, 0x50, 0x44, 0x46]));
    const svc = serviceFor(root, dialogReturning([file]));
    const result = await svc.files();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.created[0]?.relPath).toBe("materials/参考.md");
    const copied = await readFile(path.join(root, "materials", "attachments", "参考.pdf"));
    expect(copied.byteLength).toBe(4);
    const card = await readFile(path.join(root, "materials", "参考.md"), "utf8");
    expect(card).toContain("附件：materials/attachments/参考.pdf");
    expect(card).toContain("读不到");
  });

  it("撞名自动加序号，绝不覆盖已有素材", async () => {
    const root = await tempBook();
    const existing = path.join(root, "materials", "潮汐表.md");
    await writeFile(existing, "---\ntitle: 潮汐表\n---\n\n旧的。\n", "utf8");
    const file = path.join(root, "潮汐表.txt");
    await writeFile(file, "新的。", "utf8");
    const svc = serviceFor(root, dialogReturning([file]), ["materials/潮汐表.md"]);
    const result = await svc.files();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.created[0]?.relPath).toBe("materials/潮汐表（2）.md");
    // 旧的那篇一个字都没动。
    expect(await readFile(existing, "utf8")).toContain("旧的。");
  });

  it("一个都没收下时回 empty 并点名原因（不把空手说成完成）", async () => {
    const root = await tempBook();
    const file = path.join(root, "空.txt");
    await writeFile(file, "   \n\n", "utf8");
    const svc = serviceFor(root, dialogReturning([file]));
    const result = await svc.files();
    expect(result).toMatchObject({ ok: false, reason: "empty" });
    if (result.ok) return;
    expect(result.skipped?.[0]?.name).toBe("空.txt");
  });
});

describe("folder", () => {
  it("递归收文本类文件，跳过点目录与不认的扩展名", async () => {
    const root = await tempBook();
    const folder = path.join(root, "资料");
    await mkdir(path.join(folder, "设定", "深层"), { recursive: true });
    await mkdir(path.join(folder, ".git"), { recursive: true });
    await writeFile(path.join(folder, "总纲.txt"), "总纲正文。", "utf8");
    await writeFile(path.join(folder, "设定", "深层", "人物.md"), "人物设定。", "utf8");
    await writeFile(path.join(folder, "封面.png"), Buffer.from([0x89, 0x50]));
    await writeFile(path.join(folder, ".git", "config.txt"), "不该进来。", "utf8");

    const svc = serviceFor(root, dialogReturning([folder]));
    const result = await svc.folder();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 顺序按目录遍历的 zh 排序定，本用例只钉「收了哪两篇」——排序不在这里判。
    expect(result.created.map((one) => one.title).sort()).toEqual(["人物", "总纲"].sort());
  });

  it("文件夹里没有可读文本时回 empty，并说清认哪几种", async () => {
    const root = await tempBook();
    const folder = path.join(root, "只有图");
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "a.png"), Buffer.from([0x89, 0x50]));
    const svc = serviceFor(root, dialogReturning([folder]));
    const result = await svc.folder();
    expect(result).toMatchObject({ ok: false, reason: "empty" });
    if (result.ok) return;
    expect(result.message).toContain("txt");
  });
});

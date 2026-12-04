/**
 * 新建作品的结构模板（2026-12-02）：选中一套就多写几篇带写作提示的空白稿。
 * 不选＝旧行为（只有五个分组目录），这一条必须逐字不变。
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BOOK_TEMPLATES, type BookMeta } from "@mochen/contracts";
import { createBookSkeleton } from "../src/create.js";
import { parseFrontmatter } from "../src/frontmatter.js";

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true }).catch(() => undefined);
  roots.length = 0;
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mochen-create-template-"));
  roots.push(dir);
  return dir;
}

const META: BookMeta = {
  id: "b-template",
  title: "模板书",
  schemaVersion: 1,
  stages: [{ id: "draft", name: "正文" }],
  activeStage: "draft",
  permissionMode: "full-access",
  chapterOrder: []
};

describe("createBookSkeleton · 结构模板", () => {
  it("不选模板：只建五个分组目录，不多写任何模板文件", async () => {
    const dir = await tempDir();
    expect(await createBookSkeleton(dir, META)).toEqual({ ok: true });
    await expect(readFile(path.join(dir, "volumes", "第一卷-卷纲.md"), "utf8")).rejects.toThrow();
    await expect(readFile(path.join(dir, "chapters", "第一章.md"), "utf8")).rejects.toThrow();
  });

  it("三套模板各自写出自己的文件，frontmatter 标题与正文提示都在", async () => {
    for (const template of BOOK_TEMPLATES) {
      const dir = await tempDir();
      expect(await createBookSkeleton(dir, META, undefined, template.id)).toEqual({ ok: true });
      for (const file of template.files) {
        const text = await readFile(path.join(dir, ...file.relPath.split("/")), "utf8");
        const { data, body } = parseFrontmatter(text);
        expect(data.title).toBe(file.title);
        expect(body.trim().length).toBeGreaterThan(0);
        // 章/篇/场那一份带写作提示；卷纲与大纲是骨架，不硬塞同一句。
        if (file.relPath.startsWith("chapters/")) expect(body).toContain("写作提示");
      }
    }
  });
});

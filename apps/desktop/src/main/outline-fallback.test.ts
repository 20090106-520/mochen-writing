import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DocRef } from "@mochen/contracts";
import { loadOutlineTexts } from "./outline-fallback.js";

/**
 * 大纲兜底（2026-12-05）：只读大纲 / 分卷，读不到的路径跳过，不改动任何文件。
 */
let root = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-outline-"));
  await mkdir(path.join(root, "outline"), { recursive: true });
  await mkdir(path.join(root, "volumes"), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const doc = (relPath: string, kind: DocRef["kind"]): DocRef => ({
  relPath,
  kind,
  title: relPath
});

describe("loadOutlineTexts", () => {
  it("读回大纲与分卷正文；缺文件与其它类型都跳过", async () => {
    await writeFile(path.join(root, "outline", "vol1.md"), "## 第一章 潮信\n- 目标：上船", "utf8");
    await writeFile(
      path.join(root, "volumes", "卷.md"),
      "## 第二章 暗礁\n- 钩子：有人叫她",
      "utf8"
    );
    const texts = await loadOutlineTexts(root, [
      doc("outline/vol1.md", "outline"),
      doc("volumes/卷.md", "volume"),
      doc("outline/缺失.md", "outline"),
      doc("chapters/01.md", "chapter")
    ]);
    expect(texts).toHaveLength(2);
    expect(texts.join("\n")).toContain("第一章 潮信");
    expect(texts.join("\n")).toContain("第二章 暗礁");
  });

  it("没开书 / 没有大纲文稿 ⇒ 空数组", async () => {
    expect(await loadOutlineTexts(null, [doc("outline/vol1.md", "outline")])).toEqual([]);
    expect(await loadOutlineTexts(root, [doc("chapters/01.md", "chapter")])).toEqual([]);
  });
});

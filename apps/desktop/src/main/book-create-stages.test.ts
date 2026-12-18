import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_BOOK_STAGES, type BookMeta } from "@mochen/contracts";
import { createBookService } from "./book-service.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const retention = { maxCount: 10, maxBytes: 10 * 1024 * 1024 };

describe("新建作品阶段：剧情默认阶段配置的真消费口", () => {
  it("不传 defaultStages / 返回 null ⇒ 落回默认阶段「正文」", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mochen-book-stages-default-"));
    dirs.push(dir);
    const service = createBookService({ retention: () => retention });
    const result = await service.createBook({ directory: dir, title: "默认阶段" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.meta.stages).toEqual(DEFAULT_BOOK_STAGES);
    expect(result.book.meta.activeStage).toBe(DEFAULT_BOOK_STAGES[0]!.id);
    await service.close();
  });

  it("装配点给了阶段 ⇒ 写进 book.json，activeStage 指向第一枚", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mochen-book-stages-"));
    dirs.push(dir);
    const service = createBookService({
      retention: () => retention,
      defaultStages: () => [
        { id: "plot_design", name: "剧情设计" },
        { id: "outline", name: "大纲" }
      ]
    });
    const result = await service.createBook({ directory: dir, title: "短篇新书" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.meta.stages).toEqual([
      { id: "plot_design", name: "剧情设计" },
      { id: "outline", name: "大纲" }
    ]);
    expect(result.book.meta.activeStage).toBe("plot_design");
    const onDisk = JSON.parse(await readFile(path.join(dir, "book.json"), "utf8")) as BookMeta;
    expect(onDisk.stages.map((stage) => stage.id)).toEqual(["plot_design", "outline"]);
    await service.close();
  });

  it("defaultStages 返回空表 ⇒ 不让新书落进非法 0 阶段，回退默认阶段", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mochen-book-stages-empty-"));
    dirs.push(dir);
    const service = createBookService({ retention: () => retention, defaultStages: () => [] });
    const result = await service.createBook({ directory: dir, title: "空表回退" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.meta.stages).toEqual(DEFAULT_BOOK_STAGES);
    await service.close();
  });
});

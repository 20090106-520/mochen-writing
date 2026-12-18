import { describe, expect, it, vi } from "vitest";
import type { BookRecapPush } from "@mochen/contracts";
import type { BookService } from "./book-service.js";
import { withRecapQueue, type RecapWireDeps } from "./book-recap-wire.js";

/**
 * 章末摘要的推送装配（2026-12-18）。
 *
 * 钉三件事：
 * ① 摘要落盘成功（mergeRecaps 回书 id）才推，载荷就是书 id + 路径 + 摘要正文；
 * ② 跨书丢弃（回 null）一个字都不推——否则上一本的摘要会糊到新书的「前情回顾」里；
 * ③ writeDoc 照旧只在成功时排摘要，且包装层不改变写盘回执。
 */

const NO_PROVIDER = {
  configFor: async () => null
} as unknown as RecapWireDeps["settings"];

function serviceOf(overrides: {
  writeDoc?: BookService["writeDoc"];
  mergeRecaps?: BookService["mergeRecaps"];
  readDoc?: BookService["readDoc"];
}): BookService {
  return {
    current: () => ({
      root: "/book",
      meta: {
        id: "b1",
        title: "深渊之下",
        schemaVersion: 1,
        stages: [{ id: "draft", name: "正文" }],
        activeStage: "draft",
        permissionMode: "full-access",
        chapterOrder: ["chapters/01-开局.md"]
      },
      docs: [
        {
          relPath: "chapters/01-开局.md",
          kind: "chapter",
          title: "第一章",
          opening: "",
          updatedAt: "2026-12-18T00:00:00.000Z",
          fingerprint: "fp"
        }
      ]
    }),
    readDoc:
      overrides.readDoc ?? (async () => ({ relPath: "x", content: "正文", fingerprint: "fp" })),
    writeDoc:
      overrides.writeDoc ?? (async () => ({ ok: true, fingerprint: "fp-2", backupRelPath: null })),
    mergeRecaps: overrides.mergeRecaps ?? (async () => "b1"),
    mergeDigest: async () => {}
  } as unknown as BookService;
}

describe("withRecapQueue · 摘要落盘后推送", () => {
  it("mergeRecaps 真的写进书（回书 id）才推：载荷只带书 id / 路径 / 摘要", async () => {
    const notify = vi.fn<(payload: BookRecapPush) => void>();
    const wrapped = withRecapQueue(serviceOf({}), {
      settings: NO_PROVIDER,
      fetchImpl: (async () => new Response()) as never,
      notify
    });

    const bookId = await wrapped.mergeRecaps("chapters/01-开局.md", "林夜拿到船票。");

    expect(bookId).toBe("b1");
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      bookId: "b1",
      relPath: "chapters/01-开局.md",
      recap: "林夜拿到船票。"
    });
  });

  it("跨书丢弃（回 null）不推：不属于当前书的摘要不许糊到界面上", async () => {
    const notify = vi.fn();
    const wrapped = withRecapQueue(serviceOf({ mergeRecaps: async () => null }), {
      settings: NO_PROVIDER,
      fetchImpl: (async () => new Response()) as never,
      notify
    });

    const bookId = await wrapped.mergeRecaps("chapters/01-开局.md", "旧书摘要");

    expect(bookId).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("withRecapQueue · 写盘成功后排队", () => {
  it("writeDoc 成功才把路径交给摘要队列，失败不排；回执原样透传", async () => {
    const readDoc = vi.fn(async () => ({ relPath: "x", content: "正文", fingerprint: "fp" }));
    const okResult = { ok: true as const, fingerprint: "fp-2", backupRelPath: null };
    const wrappedOk = withRecapQueue(serviceOf({ readDoc, writeDoc: async () => okResult }), {
      settings: NO_PROVIDER,
      fetchImpl: (async () => new Response()) as never,
      notify: () => {}
    });
    expect(await wrappedOk.writeDoc("chapters/01-开局.md", "正文", "fp")).toEqual(okResult);
    // 队列是后台异步：等到它真读了正文（或已放弃）为止。
    await vi.waitFor(() => expect(readDoc).toHaveBeenCalledTimes(1));

    readDoc.mockClear();
    const failResult = { ok: false as const, reason: "io-error" as const, message: "盘满" };
    const wrappedFail = withRecapQueue(serviceOf({ readDoc, writeDoc: async () => failResult }), {
      settings: NO_PROVIDER,
      fetchImpl: (async () => new Response()) as never,
      notify: () => {}
    });
    expect(await wrappedFail.writeDoc("chapters/01-开局.md", "正文", "fp")).toEqual(failResult);
    // 给异步队列一拍：失败那次不许入队（不入队就不会读正文）。
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(readDoc).not.toHaveBeenCalled();
  });
});

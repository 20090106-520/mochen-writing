import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocWriteResult } from "@mochen/contracts";
import { onDocWritten, writeDocTracked, type DocWrittenEvent } from "./doc-write-bus";

/**
 * 写盘广播（2026-12-03）：只有「真的写成了」才广播，且带出去的必须是这次写盘的那一篇与那份正文。
 * 这条口子存在的理由是关标签 / 退出兜底也会经过它——不再靠 `book.saving` 猜。
 */

function stubWrite(result: DocWriteResult | (() => Promise<DocWriteResult>)) {
  const writeDoc = typeof result === "function" ? vi.fn(result) : vi.fn(async () => result);
  vi.stubGlobal("window", { mochen: { writeDoc } });
  return writeDoc;
}

afterEach(() => vi.unstubAllGlobals());

describe("writeDocTracked：成功才广播，失败一字不记", () => {
  it("写成功：监听器收到 relPath / 正文 / 新指纹", async () => {
    const writeDoc = stubWrite({ ok: true, fingerprint: "fp-new", backupRelPath: null });
    const events: DocWrittenEvent[] = [];
    const off = onDocWritten((event) => events.push(event));
    try {
      await expect(writeDocTracked("chapters/01.md", "今天写的字", "fp-old")).resolves.toEqual({
        ok: true,
        fingerprint: "fp-new",
        backupRelPath: null
      });
      expect(writeDoc).toHaveBeenCalledWith("chapters/01.md", "今天写的字", "fp-old");
      expect(events).toEqual([
        { relPath: "chapters/01.md", content: "今天写的字", fingerprint: "fp-new" }
      ]);
    } finally {
      off();
    }
  });

  it("写失败 / 冲突（stale）：不广播——没落到盘上的字不算今天写的", async () => {
    stubWrite({ ok: false, reason: "stale", currentFingerprint: "fp-x" });
    const events: DocWrittenEvent[] = [];
    const off = onDocWritten((event) => events.push(event));
    try {
      const result = await writeDocTracked("chapters/01.md", "写不进去的字", "fp-old");
      expect(result.ok).toBe(false);
      expect(events).toEqual([]);
    } finally {
      off();
    }
  });

  it("IPC 抛错：原样上抛，也不广播", async () => {
    stubWrite(async () => {
      throw new Error("EPERM");
    });
    const events: DocWrittenEvent[] = [];
    const off = onDocWritten((event) => events.push(event));
    try {
      await expect(writeDocTracked("chapters/01.md", "字", "fp")).rejects.toThrow("EPERM");
      expect(events).toEqual([]);
    } finally {
      off();
    }
  });

  it("退订之后不再收：装配层卸载时不许留一条悬空监听", async () => {
    stubWrite({ ok: true, fingerprint: "fp-1", backupRelPath: null });
    const events: DocWrittenEvent[] = [];
    const off = onDocWritten((event) => events.push(event));
    off();
    await writeDocTracked("chapters/01.md", "字", "fp");
    expect(events).toEqual([]);
  });
});

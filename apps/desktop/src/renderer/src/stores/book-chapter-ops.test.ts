import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocRef } from "@mochen/contracts";
import { mergeChapterWithNext, type ChapterOpsHost } from "./book-chapter-ops";

const A = "chapters/01.md";
const B = "chapters/02.md";

function chapter(relPath: string, title: string): DocRef {
  return { relPath, title, kind: "chapter" } as DocRef;
}

function hostOf(overrides: Partial<ChapterOpsHost> = {}): ChapterOpsHost {
  const docs = [chapter(A, "第一章"), chapter(B, "第二章")];
  const host: ChapterOpsHost = {
    notice: "",
    docs,
    docTabs: [A, B],
    activeDocTab: A,
    draft: "第一章正文",
    savedFingerprint: "fp-a",
    dirty: false,
    conflict: null,
    draftsByPath: {},
    refOf: (relPath) => docs.find((doc) => doc.relPath === relPath) ?? null,
    saveActive: vi.fn(async () => undefined),
    reloadActive: vi.fn(async () => undefined),
    openDocTab: vi.fn(async (relPath: string) => {
      host.activeDocTab = relPath;
      host.draft = "合并后的正文";
    }),
    refreshDocs: vi.fn(async () => undefined)
  };
  return Object.assign(host, overrides);
}

describe("mergeChapterWithNext", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      mochen: {
        readDoc: vi.fn(async (relPath: string) => ({
          relPath,
          content: relPath === A ? "第一章正文" : "第二章正文",
          fingerprint: relPath === A ? "fp-a" : "fp-b"
        })),
        writeDoc: vi.fn(async () => ({ ok: true, fingerprint: "fp-merged", backupRelPath: null })),
        trashDoc: vi.fn(async () => ({ ok: true }))
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("后台开着的下一章也被清掉：不留指向已删文件的标签与存档", async () => {
    const host = hostOf();
    host.draftsByPath[B] = {
      draft: "第二章草稿",
      savedFingerprint: "fp-b",
      dirty: false,
      conflict: null
    };

    expect(await mergeChapterWithNext(host, A)).toBe(true);

    expect(host.docTabs).toEqual([A]);
    expect(host.draftsByPath[B]).toBeUndefined();
    expect(host.reloadActive).toHaveBeenCalledTimes(1);
    expect(host.openDocTab).not.toHaveBeenCalled();
  });

  it("前台恰是被并掉的章：落到合并后的前一章，不停在空白上", async () => {
    const host = hostOf({ activeDocTab: B, draft: "第二章正文", savedFingerprint: "fp-b" });

    expect(await mergeChapterWithNext(host, A)).toBe(true);
    expect(host.activeDocTab).toBe(A);
    expect(host.openDocTab).toHaveBeenCalledWith(A);
    expect(host.reloadActive).not.toHaveBeenCalled();
    expect(host.docTabs).toEqual([A]);
  });
});

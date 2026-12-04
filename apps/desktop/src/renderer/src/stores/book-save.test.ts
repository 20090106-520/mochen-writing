import { describe, expect, it, vi } from "vitest";
import type { DocWriteResult } from "@mochen/contracts";
import { saveActiveInto, type BookSaveHost, type SaveWriter } from "./book-save";
import type { DocState } from "../utils/draft-flush";

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function hostOf(overrides: Partial<BookSaveHost> = {}): BookSaveHost {
  return {
    activeDocTab: "ch/a.md",
    saving: false,
    conflict: null,
    draft: "新正文",
    savedFingerprint: "f-a",
    dirty: true,
    draftsByPath: {},
    notice: "",
    stashActive: vi.fn(),
    scheduleAutoSave: vi.fn(),
    ...overrides
  };
}

function ok(fingerprint: string): DocWriteResult {
  return { ok: true, fingerprint, backupRelPath: null };
}

describe("saveActiveInto", () => {
  it("写盘期间切了标签：结果只落 A 的存档，不改 live 的 B", async () => {
    const write = deferred<DocWriteResult>();
    const host = hostOf();
    const writer: SaveWriter = vi.fn(() => write.promise);

    const saving = saveActiveInto(host, writer);
    // 写盘往返期间用户切到 B：live 四格已经是 B 的。
    const stashedA: DocState = {
      draft: "新正文",
      savedFingerprint: "f-a",
      dirty: true,
      conflict: null
    };
    host.draftsByPath["ch/a.md"] = stashedA;
    host.activeDocTab = "ch/b.md";
    host.draft = "B 的正文";
    host.savedFingerprint = "f-b";
    host.dirty = false;

    write.resolve(ok("f-a2"));
    await saving;

    expect(host.draftsByPath["ch/a.md"]).toEqual({
      draft: "新正文",
      savedFingerprint: "f-a2",
      dirty: false,
      conflict: null
    });
    expect(host.draft).toBe("B 的正文");
    expect(host.savedFingerprint).toBe("f-b");
    expect(host.dirty).toBe(false);
  });

  it("写盘期间又打了字：dirty 保持真，自动保存会再排一次", async () => {
    const write = deferred<DocWriteResult>();
    const host = hostOf();
    const writer: SaveWriter = vi.fn(() => write.promise);

    const saving = saveActiveInto(host, writer, { auto: true });
    host.draft = "新正文又加了一句";
    host.dirty = true;
    write.resolve(ok("f-a2"));
    await saving;

    expect(host.savedFingerprint).toBe("f-a2");
    expect(host.dirty).toBe(true);
    expect(host.scheduleAutoSave).toHaveBeenCalledTimes(1);
  });

  it("手动保存撞上在途：第一单收尾后按同一条标签补跑", async () => {
    const first = deferred<DocWriteResult>();
    const writer = vi
      .fn<SaveWriter>()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValue(ok("f-a3"));
    const host = hostOf();

    const saving = saveActiveInto(host, writer);
    host.draft = "新正文又加了一句";
    host.dirty = true;
    await saveActiveInto(host, writer);
    expect(writer).toHaveBeenCalledTimes(1);

    first.resolve(ok("f-a2"));
    await saving;
    await vi.waitFor(() => expect(writer).toHaveBeenCalledTimes(2));

    expect(writer).toHaveBeenLastCalledWith("ch/a.md", "新正文又加了一句", "f-a2");
    expect(host.dirty).toBe(false);
  });

  it("写盘抛错：理由上屏，指纹与 dirty 一步都不动", async () => {
    const writer: SaveWriter = vi.fn(async () => {
      throw new Error("磁盘忙");
    });
    const host = hostOf();

    await saveActiveInto(host, writer);

    expect(host.notice).toBe("保存失败：磁盘忙");
    expect(host.savedFingerprint).toBe("f-a");
    expect(host.dirty).toBe(true);
    expect(host.saving).toBe(false);
  });
});

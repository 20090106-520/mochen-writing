import { describe, expect, it, vi } from "vitest";
import type { BookMeta, BookRecapPush } from "@mochen/contracts";
import { applyRecapPush, installBookRecapListener, type RecapSyncTarget } from "./book-recap-sync";

/**
 * 章末摘要推送的渲染层落地（2026-12-18）。
 *
 * 钉三条：对得上当前书才并进 meta.recaps；换书前那本迟到的推送直接丢；
 * 订阅只经 preload 的 onBookRecap，退订函数原样交回。
 */
function metaOf(id: string, recaps?: Record<string, string>): BookMeta {
  return {
    id,
    title: "深渊之下",
    schemaVersion: 1,
    stages: [{ id: "draft", name: "正文" }],
    activeStage: "draft",
    permissionMode: "full-access",
    chapterOrder: [],
    ...(recaps === undefined ? {} : { recaps })
  };
}

const push = (bookId: string, recap = "林夜拿到船票。"): BookRecapPush => ({
  bookId,
  relPath: "chapters/01-开局.md",
  recap
});

describe("applyRecapPush", () => {
  it("对得上当前书：并进 meta.recaps，原有条目与其他字段都保留", () => {
    const target: RecapSyncTarget = {
      meta: metaOf("b1", { "chapters/02-夜航.md": "旧摘要" })
    };
    const before = target.meta!;
    expect(applyRecapPush(target, push("b1"))).toBe(true);
    expect(target.meta).not.toBe(before);
    expect(target.meta?.recaps).toEqual({
      "chapters/02-夜航.md": "旧摘要",
      "chapters/01-开局.md": "林夜拿到船票。"
    });
    expect(target.meta?.title).toBe("深渊之下");
  });

  it("原先没有 recaps 这一格也能立起来", () => {
    const target: RecapSyncTarget = { meta: metaOf("b1") };
    expect(applyRecapPush(target, push("b1"))).toBe(true);
    expect(target.meta?.recaps?.["chapters/01-开局.md"]).toBe("林夜拿到船票。");
  });

  it("换书 / 关书后迟到的推送直接丢：bookId 对不上或 meta 为空都不动", () => {
    const target: RecapSyncTarget = { meta: metaOf("b2") };
    const before = target.meta;
    expect(applyRecapPush(target, push("b1"))).toBe(false);
    expect(target.meta).toBe(before);
    expect(target.meta?.recaps).toBeUndefined();

    const closed: RecapSyncTarget = { meta: null };
    expect(applyRecapPush(closed, push("b1"))).toBe(false);
    expect(closed.meta).toBeNull();
  });

  it("同一份摘要重复推来不重复改 meta；空路径 / 空摘要不落盘", () => {
    const target: RecapSyncTarget = {
      meta: metaOf("b1", { "chapters/01-开局.md": "林夜拿到船票。" })
    };
    const before = target.meta;
    expect(applyRecapPush(target, push("b1"))).toBe(false);
    expect(target.meta).toBe(before);
    expect(applyRecapPush(target, { ...push("b1", "新"), relPath: "  " })).toBe(false);
    expect(applyRecapPush(target, push("b1", "   "))).toBe(false);
    expect(target.meta).toBe(before);
  });
});

describe("installBookRecapListener", () => {
  it("经 onBookRecap 订阅：推来的载荷并入当前书，退订函数原样交回", () => {
    const target: RecapSyncTarget = { meta: metaOf("b1") };
    const captured: { listener?: (payload: BookRecapPush) => void } = {};
    const off = vi.fn();
    const api = {
      onBookRecap: vi.fn((listener: (payload: BookRecapPush) => void) => {
        captured.listener = listener;
        return off;
      })
    };

    const returned = installBookRecapListener(target, api);

    expect(api.onBookRecap).toHaveBeenCalledTimes(1);
    expect(returned).toBe(off);
    captured.listener?.(push("b1"));
    expect(target.meta?.recaps?.["chapters/01-开局.md"]).toBe("林夜拿到船票。");
  });
});

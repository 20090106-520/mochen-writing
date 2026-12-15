import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { createBookDataHarness, type BookDataHarness } from "./book-data-test-harness";
import { resetBookDataFlushers } from "../composables/bookDataRegistry";
import { useStyleSamplesStore } from "./useStyleSamplesStore";

/**
 * 作者范文库的落盘接线（2026-12-05）。
 *
 * 与设定三本同一族要求：读的是这本书的文件、写的是这本书的文件、读不懂不许盖、
 * 写不下要说人话、换书不串台。范文本体是短段落，所以这里不测「合并算法」，
 * 只测「收进来 / 去重 / 删掉 / 坏数据不覆盖」。
 */
let fx: BookDataHarness;

beforeEach(() => {
  setActivePinia(createPinia());
  fx = createBookDataHarness();
});

afterEach(() => {
  resetBookDataFlushers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("作者范文库 · 落盘", () => {
  it("选中的段落立刻写进当前书的 style-samples，并自动分对话 / 叙述", async () => {
    const store = useStyleSamplesStore();
    await fx.switchBook("/book-a");
    const result = await store.add("「你来了。」他把灯挑亮。", "chapters/01.md");
    expect(result.ok).toBe(true);
    expect(fx.writes.map((write) => `${write.root}:${write.key}`)).toEqual([
      "/book-a:style-samples"
    ]);
    const written = JSON.parse(fx.writes[0]!.json) as { kind: string }[];
    expect(written[0]?.kind).toBe("dialogue");
    expect(store.count).toBe(1);
  });

  it("同一段不重复收；没开书 / 超长都当场拒绝", async () => {
    const store = useStyleSamplesStore();
    await fx.switchBook("/book-a");
    expect((await store.add("雨落在瓦上。", "chapters/01.md")).ok).toBe(true);
    expect((await store.add("雨落在瓦上。", "chapters/01.md")).ok).toBe(false);
    expect(store.count).toBe(1);
    expect((await store.add("雨".repeat(2_000), "chapters/01.md")).ok).toBe(false);
  });

  it("盘上已有的范文读得回来；换书后不带上上一本的", async () => {
    fx.diskOf("/book-a").set(
      "style-samples",
      JSON.stringify([{ id: "a", text: "「走。」", sourceRelPath: "chapters/01.md" }])
    );
    const store = useStyleSamplesStore();
    await fx.switchBook("/book-a");
    expect(store.count).toBe(1);
    await fx.switchBook("/book-b");
    expect(store.count).toBe(0);
  });

  it("读不懂的范文文件不覆盖：加入被拒，盘上原样保留", async () => {
    const raw = '{"samples":"坏了"}';
    fx.diskOf("/book-a").set("style-samples", raw);
    const store = useStyleSamplesStore();
    await fx.switchBook("/book-a");
    expect(store.error).not.toBe("");
    const result = await store.add("雨落在瓦上。", "chapters/01.md");
    expect(result.ok).toBe(false);
    expect(fx.writes).toHaveLength(0);
    expect(fx.diskOf("/book-a").get("style-samples")).toBe(raw);
  });

  it("写盘失败时把刚收的段落退回来，不假装存好了", async () => {
    const store = useStyleSamplesStore();
    await fx.switchBook("/book-a");
    fx.failNextWrite("磁盘满了");
    const result = await store.add("雨落在瓦上。", "chapters/01.md");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("磁盘满了");
    expect(store.count).toBe(0);
  });

  it("删一段会落盘；写盘失败就放回原处", async () => {
    const store = useStyleSamplesStore();
    await fx.switchBook("/book-a");
    await store.add("雨落在瓦上。", "chapters/01.md");
    const id = store.samples[0]!.id;
    expect((await store.remove(id)).ok).toBe(true);
    expect(store.count).toBe(0);
    await store.add("雨落在瓦上。", "chapters/01.md");
    fx.failNextWrite("磁盘满了");
    const failed = await store.remove(store.samples[0]!.id);
    expect(failed.ok).toBe(false);
    expect(store.count).toBe(1);
  });
});

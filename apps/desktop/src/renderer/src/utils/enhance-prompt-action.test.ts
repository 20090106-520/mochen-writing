import { describe, expect, it, vi } from "vitest";
import {
  enhanceDraftWithStory,
  type EnhanceChapterRef,
  type EnhanceDraftInput
} from "./enhance-prompt-action";
import { EMPTY_STYLE_GUIDE } from "./style-guide";

const chapters: EnhanceChapterRef[] = [
  { relPath: "chapters/01-雨夜.md", title: "第一章 雨夜" },
  { relPath: "chapters/02-来客.md", title: "第二章 来客" }
];

function input(overrides: Partial<EnhanceDraftInput> = {}): EnhanceDraftInput {
  return {
    draft: "续写这一章，让林晚去码头见沈彻。",
    chapters,
    activeRelPath: "chapters/02-来客.md",
    foreshadows: ["旧钥匙"],
    characters: ["林晚", "沈彻"],
    styleGuide: EMPTY_STYLE_GUIDE,
    readDoc: async () => ({ content: "林晚推开门，雨下得更大了。沈彻坐在灯下。" }),
    ...overrides
  };
}

describe("enhanceDraftWithStory：取料并增强", () => {
  it("空草稿 / 已带标记的草稿：不读盘、不重复增强", async () => {
    const readDoc = vi.fn(async () => ({ content: "x" }));
    await expect(enhanceDraftWithStory(input({ draft: "  ", readDoc }))).resolves.toEqual({
      kind: "empty"
    });
    await expect(
      enhanceDraftWithStory(input({ draft: "【写前对齐 · 提示词已增强】续写", readDoc }))
    ).resolves.toEqual({ kind: "already" });
    expect(readDoc).not.toHaveBeenCalled();
  });

  it("拿前一章收尾、伏笔、人物与本章名拼进提示词", async () => {
    const result = await enhanceDraftWithStory(input());
    if (result.kind !== "done") throw new Error("应当增强成功");
    expect(result.text).toContain("续写这一章，让林晚去码头见沈彻。");
    expect(result.text).toContain("- 本章：《第二章 来客》");
    expect(result.text).toContain("- 上一章承接口（《第一章 雨夜》收尾）：");
    expect(result.text).toContain("- 待回收伏笔：旧钥匙");
    expect(result.text).toContain("- 场上有名字的人物：林晚、沈彻");
  });

  it("读不到上一章就不带承接口，照常增强（不编一句凑上）", async () => {
    const result = await enhanceDraftWithStory(
      input({ readDoc: async () => Promise.reject(new Error("ENOENT")) })
    );
    if (result.kind !== "done") throw new Error("应当增强成功");
    expect(result.text).not.toContain("上一章承接口");
    expect(result.text).toContain("- 本章：《第二章 来客》");
  });

  it("没选中章时落到最后一章；一章都没有就只带草稿本身", async () => {
    const last = await enhanceDraftWithStory(input({ activeRelPath: null }));
    if (last.kind !== "done") throw new Error("应当增强成功");
    expect(last.text).toContain("- 本章：《第二章 来客》");

    const none = await enhanceDraftWithStory(
      input({ chapters: [], activeRelPath: null, foreshadows: [], characters: [] })
    );
    if (none.kind !== "done") throw new Error("应当增强成功");
    expect(none.text).not.toContain("- 本章");
    expect(none.text).not.toContain("上一章承接口");
    expect(none.text).toContain("续写这一章");
  });
});

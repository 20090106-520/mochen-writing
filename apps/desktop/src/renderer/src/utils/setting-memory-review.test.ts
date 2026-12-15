import { describe, expect, it } from "vitest";
import {
  MEMORY_STATUS_LABEL,
  countSettingMentions,
  formatMemoryPrompt,
  reviewSettingMemory,
  type MemoryChapterInput,
  type MemoryEntryInput
} from "./setting-memory-review";

function entry(id: string, title: string, aliases: string[] = []): MemoryEntryInput {
  return { id, type: "character", title, aliases };
}

function chapter(title: string, content: string): MemoryChapterInput {
  return { relPath: `chapters/${title}.md`, title, content };
}

describe("countSettingMentions：名称与别名一起扫、最长优先不重叠", () => {
  it("名字与别名都算命中，且同处不重叠（林青禾 只算一次）", () => {
    expect(countSettingMentions("林青禾来了。", "林青", ["林青禾"])).toBe(1);
    expect(countSettingMentions("阿青来了，林青也在，阿青笑了。", "林青", ["阿青"])).toBe(3);
  });

  it("单字名不参与扫描；空正文零命中", () => {
    expect(countSettingMentions("剑光一闪", "剑")).toBe(0);
    expect(countSettingMentions("", "林青")).toBe(0);
  });

  it("正则元字符按字面匹配（名字里带括号、点也不炸）", () => {
    expect(countSettingMentions("看到 A.B 的牌子两次：A.B、A.B。", "A.B")).toBe(3);
  });
});

describe("reviewSettingMemory：三种状态与排序", () => {
  const entries = [
    entry("e1", "林青", ["阿青"]),
    entry("e2", "沈彻"),
    entry("e3", "旧灯塔"),
    entry("e4", "码头")
  ];
  const chapters = [
    chapter("第一章", "林青站在码头。"),
    chapter("第二章", "阿青和沈彻说话。"),
    ...Array.from({ length: 14 }, (_, i) => chapter(`第${i + 3}章`, "只有林青在走路。"))
  ];

  it("从未出现 / 久未出场 / 近期在场三档都判对", () => {
    const report = reviewSettingMemory(entries, chapters);
    const byId = new Map(report.entries.map((item) => [item.id, item]));
    expect(byId.get("e1")?.status).toBe("recent");
    expect(byId.get("e1")?.hits).toBe(16);
    expect(byId.get("e2")?.status).toBe("forgotten");
    expect(byId.get("e2")?.chaptersSinceLast).toBe(14);
    expect(byId.get("e2")?.lastChapterTitle).toBe("第二章");
    expect(byId.get("e3")?.status).toBe("never");
    expect(byId.get("e3")?.chaptersSinceLast).toBe(-1);
    expect(byId.get("e3")?.lastChapterTitle).toBe("");
    expect(byId.get("e4")?.status).toBe("forgotten");
  });

  it("需要复核的排在前面（从未出现 → 久未出场 → 近期在场），计数也对", () => {
    const report = reviewSettingMemory(entries, chapters);
    expect(report.entries.map((item) => item.id)).toEqual(["e3", "e4", "e2", "e1"]);
    expect(report.attention.map((item) => item.id)).toEqual(["e3", "e4", "e2"]);
    expect(report.neverCount).toBe(1);
    expect(report.forgottenCount).toBe(2);
    expect(report.topUsed.map((item) => item.id)).toEqual(["e1"]);
    expect(report.totalMentions).toBe(18);
  });

  it("阈值可调：章节数不到阈值时久未出场不算", () => {
    const report = reviewSettingMemory(entries, chapters.slice(0, 3), { threshold: 10 });
    expect(report.attention.map((item) => item.id)).toEqual(["e3"]);
    expect(report.entries.find((item) => item.id === "e2")?.status).toBe("recent");
  });

  it("没条目或没章节也能给出合法报告", () => {
    const empty = reviewSettingMemory([], chapters);
    expect(empty.entryCount).toBe(0);
    expect(empty.attention).toEqual([]);
    const noChapter = reviewSettingMemory(entries, []);
    expect(noChapter.entries.every((item) => item.status === "never")).toBe(true);
  });
});

describe("formatMemoryPrompt：清单变成一段可发给助手的提问", () => {
  const report = reviewSettingMemory(
    [entry("e1", "林青"), entry("e2", "沈彻"), entry("e3", "旧灯塔")],
    [chapter("第一章", "林青来了。"), chapter("第二章", "林青走了。")],
    { threshold: 1 }
  );

  it("列出复核项、状态词、近期最常提到与输出要求", () => {
    const prompt = formatMemoryPrompt(report);
    expect(prompt).toContain("【设定记忆复核】全书 2 章、设定库 3 条");
    expect(prompt).toContain(`- 【${MEMORY_STATUS_LABEL.never}】旧灯塔（从未出现）`);
    expect(prompt).toContain(`- 【${MEMORY_STATUS_LABEL.never}】沈彻（从未出现）`);
    expect(prompt).toContain("近期最常被提到的：林青×2");
    expect(prompt).toContain("补戏 / 归档 / 暂不处理");
    expect(prompt).toContain("互相矛盾");
  });

  it("没有需要复核的条目时也说实话，不摆空清单", () => {
    const clean = reviewSettingMemory([entry("e1", "林青")], [chapter("第一章", "林青来了。")], {
      threshold: 5
    });
    const prompt = formatMemoryPrompt(clean);
    expect(prompt).toContain("都在正文里露过面");
    expect(prompt).not.toContain("请逐条判断");
  });

  it("复核项超过 12 条时只列前 12 条并说明还有多少", () => {
    const many = Array.from({ length: 15 }, (_, i) => entry(`e${i}`, `未出场的人${i}`));
    const prompt = formatMemoryPrompt(reviewSettingMemory(many, [chapter("第一章", "无关正文。")]));
    expect(prompt).toContain("另有 3 条未列出");
  });
});

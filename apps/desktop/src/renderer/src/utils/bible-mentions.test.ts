import { describe, expect, it } from "vitest";
import {
  chaptersMentioning,
  entryIntro,
  entryNames,
  mentionsInText,
  settingAtOffset
} from "./bible-mentions";
import type { BibleEntry } from "../stores/useStoryBibleStore";

function entry(
  overrides: Partial<BibleEntry> & { id: string; type: BibleEntry["type"] }
): BibleEntry {
  const now = 1_700_000_000_000;
  return {
    title: "",
    content: "",
    createdAt: now,
    updatedAt: now,
    tags: [],
    ...overrides
  };
}

const lin = entry({
  id: "e_lin",
  type: "character",
  title: "林夜",
  content: "旧书店老板，话少。第二句不该进简介。",
  aliases: ["夜老板", "林夜"]
});
const knife = entry({
  id: "e_knife",
  type: "item",
  title: "断水刀",
  content: "刀身有缺口。",
  aliases: ["那把刀"]
});
const port = entry({ id: "e_port", type: "location", title: "旧港" });

describe("entryNames", () => {
  it("标题在前、别名在后，去重去空", () => {
    expect(entryNames(lin)).toEqual(["林夜", "夜老板"]);
    expect(
      entryNames(entry({ id: "e", type: "item", title: " 刀 ", aliases: ["刀", ""] }))
    ).toEqual(["刀"]);
  });
});

describe("entryIntro", () => {
  it("取第一句，超长截断", () => {
    expect(entryIntro(lin)).toBe("旧书店老板，话少");
    const long = entry({ id: "e", type: "item", title: "t", content: "一二三四五六七八九十" });
    expect(entryIntro(long, 4)).toBe("一二三四…");
    expect(entryIntro(entry({ id: "e2", type: "item", title: "t" }))).toBe("");
  });
});

describe("mentionsInText", () => {
  it("标题与别名都算命中，同一位置不重复计数，按首现排序", () => {
    const text = "他把断水刀放在桌上。夜老板没有抬头，林夜也没说话。";
    const rows = mentionsInText([lin, knife, port], text);
    expect(rows.map((row) => row.entry.id)).toEqual(["e_knife", "e_lin"]);
    // 「断水刀」1 次；「林夜」1 次 +「夜老板」1 次。
    expect(rows[0]?.count).toBe(1);
    expect(rows[1]?.count).toBe(2);
    expect(rows[0]?.firstIndex).toBeLessThan(rows[1]?.firstIndex ?? 0);
  });

  it("空文本与没提到的条目不产出行", () => {
    expect(mentionsInText([lin], "")).toEqual([]);
    expect(mentionsInText([port], "林夜走进书店。")).toEqual([]);
  });
});

describe("chaptersMentioning", () => {
  it("只给命中的章，保留传入章序", () => {
    const chapters = [
      { relPath: "ch1.md", title: "第一章", content: "林夜在旧港。" },
      { relPath: "ch2.md", title: "第二章", content: "无关的一章。" },
      { relPath: "ch3.md", title: "第三章", content: "夜老板又回来了，林夜。" }
    ];
    expect(chaptersMentioning(lin, chapters)).toEqual([
      { relPath: "ch1.md", title: "第一章", count: 1 },
      { relPath: "ch3.md", title: "第三章", count: 2 }
    ]);
    expect(chaptersMentioning(port, chapters).map((row) => row.relPath)).toEqual(["ch1.md"]);
  });
});

describe("settingAtOffset", () => {
  const text = "他把断水刀放下。";

  it("光标落在名字里：给这条设定", () => {
    expect(settingAtOffset([knife], text, 3)?.id).toBe("e_knife");
    expect(settingAtOffset([knife], text, 6)?.id).toBe("e_knife");
  });

  it("光标紧贴名字后两个字内也算（刚打完这个词）", () => {
    expect(settingAtOffset([knife], text, 7)?.id).toBe("e_knife");
  });

  it("离得远或越界就给 null", () => {
    expect(settingAtOffset([knife], text, 0)).toBeNull();
    expect(settingAtOffset([knife], text, -1)).toBeNull();
    expect(settingAtOffset([knife], text, text.length)).toBeNull();
  });
});

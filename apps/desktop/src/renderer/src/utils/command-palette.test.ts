import { describe, expect, it } from "vitest";
import { filterPalette, fuzzyMatch, type PaletteEntry } from "./command-palette";

const entry = (id: string, label: string, hint = "", keywords = ""): PaletteEntry => ({
  id,
  label,
  hint,
  group: "命令",
  keywords
});

describe("fuzzyMatch", () => {
  it("空查询命中一切，且没有高亮区间", () => {
    expect(fuzzyMatch("", "打开设置")).toEqual({ score: 0, ranges: [] });
    expect(fuzzyMatch("   ", "打开设置")).toEqual({ score: 0, ranges: [] });
  });

  it("完整相等 > 前缀 > 包含 > 子序列", () => {
    const exact = fuzzyMatch("设置", "设置")!;
    const prefix = fuzzyMatch("设置", "设置中心")!;
    const contains = fuzzyMatch("设置", "打开设置")!;
    const sub = fuzzyMatch("设置", "设备与置放")!;
    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(contains.score);
    expect(contains.score).toBeGreaterThan(sub.score);
  });

  it("前缀命中高亮的是开头那几个字", () => {
    expect(fuzzyMatch("打开", "打开设置")?.ranges).toEqual([0, 1]);
  });

  it("子序列命中的区间按字符位置升序，找不到就 null", () => {
    expect(fuzzyMatch("内会", "内容会")?.ranges).toEqual([0, 2]);
    expect(fuzzyMatch("xyz", "内容会")).toBeNull();
  });

  it("大小写不敏感", () => {
    expect(fuzzyMatch("CTRL", "ctrl k")?.ranges).toEqual([0, 1, 2, 3]);
  });
});

describe("filterPalette", () => {
  const entries = [
    entry("a", "打开设置", "设置中心"),
    entry("b", "导出作品", "导出为 Markdown"),
    entry("c", "第一章 雨夜", "章节", "diyizhang yuye"),
    entry("d", "皮肤广场", "换一套配色")
  ];

  it("空查询按注册顺序返回，一条不少", () => {
    expect(filterPalette(entries, "").map((m) => m.entry.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("标题命中排在说明命中前面", () => {
    expect(filterPalette(entries, "设置").map((m) => m.entry.id)[0]).toBe("a");
  });

  it("说明或关键词命中也能被搜到，但区间为空", () => {
    const byHint = filterPalette(entries, "Markdown");
    expect(byHint[0]?.entry.id).toBe("b");
    expect(byHint[0]?.ranges).toEqual([]);
    const byKeyword = filterPalette(entries, "diyizhang");
    expect(byKeyword[0]?.entry.id).toBe("c");
  });

  it("同分时保持注册顺序，limit 生效", () => {
    const flat = [entry("x", "命令一"), entry("y", "命令二"), entry("z", "命令三")];
    expect(filterPalette(flat, "命令").map((m) => m.entry.id)).toEqual(["x", "y", "z"]);
    expect(filterPalette(flat, "", 2).map((m) => m.entry.id)).toEqual(["x", "y"]);
  });
});

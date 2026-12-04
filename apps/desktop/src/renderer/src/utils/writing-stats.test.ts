import { describe, expect, it } from "vitest";
import {
  groupChaptersByVolume,
  type VolumeOutlineSource,
  type WritingChapter
} from "./writing-stats";

function chapter(title: string, chars: number): WritingChapter {
  return { relPath: `ch/${title}.md`, title, chars };
}

const outlines: VolumeOutlineSource[] = [
  { relPath: "vol/1.md", title: "第一卷 潮汐", chapterTitles: ["第一章", "第二章"] },
  { relPath: "vol/2.md", title: "第二卷 深水", chapterTitles: ["第三章"] }
];

describe("groupChaptersByVolume", () => {
  it("没有卷纲时整本书是一组「未分卷」", () => {
    const chapters = [chapter("第一章", 100), chapter("第二章", 50)];
    const groups = groupChaptersByVolume([], chapters);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ title: "未分卷", chars: 150, isUnassigned: false });
    expect(groups[0]?.chapters.map((c) => c.title)).toEqual(["第一章", "第二章"]);
  });

  it("按卷纲顺序归卷，对不上的章进「未归卷」排最后", () => {
    const chapters = [
      chapter("第二章", 200),
      chapter("第一章", 100),
      chapter("番外", 30),
      chapter("第三章", 400)
    ];
    const groups = groupChaptersByVolume(outlines, chapters);
    expect(groups.map((g) => g.title)).toEqual(["第一卷 潮汐", "第二卷 深水", "未归卷"]);
    expect(groups[0]?.chapters.map((c) => c.title)).toEqual(["第一章", "第二章"]);
    expect(groups[0]?.chars).toBe(300);
    expect(groups[1]?.chars).toBe(400);
    expect(groups[2]).toMatchObject({ isUnassigned: true, chars: 30 });
  });

  it("同名章只归第一个认领它的卷，不重复计数", () => {
    const duplicated: VolumeOutlineSource[] = [
      { relPath: "vol/a.md", title: "甲卷", chapterTitles: ["序章"] },
      { relPath: "vol/b.md", title: "乙卷", chapterTitles: ["序章"] }
    ];
    const groups = groupChaptersByVolume(duplicated, [chapter("序章", 80)]);
    expect(groups[0]?.chars).toBe(80);
    expect(groups[1]?.chars).toBe(0);
    expect(groups[1]?.chapters).toEqual([]);
  });
});

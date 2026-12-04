import { describe, expect, it } from "vitest";
import { volumeQuotaStats } from "./volume-quota";

// 卷纲里的章按标题认书内那一篇（与 writing-stats 的归卷口径同一条）。
const OUTLINE = [
  "# 第一卷",
  "",
  "## 潮信",
  "- 目标：找到灯塔",
  "",
  "## 夜航",
  "- 目标：离开港口",
  "",
  "## 人物线",
  "这一节没有字段"
].join("\n");

describe("volumeQuotaStats", () => {
  it("按卷纲列出的章累加书内正文字数，分组小节不计", () => {
    const stats = volumeQuotaStats(OUTLINE, [
      { relPath: "chapters/潮信.md", title: "潮信", chars: 3200 },
      { relPath: "chapters/夜航.md", title: "夜航", chars: 1800 }
    ]);
    expect(stats).toEqual({ chapterCount: 2, matchedCount: 2, chars: 5000 });
  });

  it("卷纲列了但书里还没建的章按 0 算，但仍计入章数", () => {
    const stats = volumeQuotaStats(OUTLINE, [
      { relPath: "chapters/潮信.md", title: "潮信", chars: 1200 }
    ]);
    expect(stats).toEqual({ chapterCount: 2, matchedCount: 1, chars: 1200 });
  });

  it("文稿改过文件名：标题没变就照样认得出（旧实现按标题推路径会算成 0）", () => {
    const stats = volumeQuotaStats(OUTLINE, [
      { relPath: "chapters/01-潮信（改名）.md", title: "潮信", chars: 3200 },
      { relPath: "chapters/02-夜航（改名）.md", title: "夜航", chars: 1800 }
    ]);
    expect(stats).toEqual({ chapterCount: 2, matchedCount: 2, chars: 5000 });
  });

  it("同名章只计一次：卷纲重复列同一个标题时，不把一篇的字数算两遍", () => {
    const stats = volumeQuotaStats(
      "# 第一卷\n\n## 潮信\n- 目标：找到灯塔\n\n## 潮信\n- 目标：找到灯塔",
      [{ relPath: "chapters/潮信.md", title: "潮信", chars: 900 }]
    );
    expect(stats).toEqual({ chapterCount: 2, matchedCount: 1, chars: 900 });
  });

  it("空卷纲与无正文都不炸", () => {
    expect(volumeQuotaStats("", [])).toEqual({ chapterCount: 0, matchedCount: 0, chars: 0 });
    expect(
      volumeQuotaStats(OUTLINE, [{ relPath: "chapters/潮信.md", title: "潮信" }])
    ).toMatchObject({
      chars: 0
    });
  });
});

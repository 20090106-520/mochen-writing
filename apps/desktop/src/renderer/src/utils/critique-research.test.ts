/// <reference types="node" />
import { describe, expect, it } from "vitest";
import {
  RESEARCH_CATEGORY_LABELS,
  extractResearchItems,
  formatResearchPrompt,
  formatReviewPrompt,
  reviewChapter
} from "./critique-research";

describe("考据线索抽取", () => {
  it("纪年 / 职官 / 地名 / 度量 / 书名 / 缩写都能抓到，并带行号与次数", () => {
    const content = [
      "嘉靖三年春，他到了清河县。",
      "知府大人翻着《河防通议》，说还有三百里路。",
      "嘉靖三年冬，他又回来，带着一台 XR-7 样机。",
      "那年没有纪年，也没有职官。"
    ].join("\n");
    const items = extractResearchItems(content);
    const find = (category: keyof typeof RESEARCH_CATEGORY_LABELS, term: string) =>
      items.find((item) => item.category === category && item.term === term);

    expect(find("year", "嘉靖三年")?.count).toBe(2);
    expect(find("year", "嘉靖三年")?.line).toBe(1);
    expect(find("office", "知府")).toBeTruthy();
    expect(find("place", "清河县")).toBeTruthy();
    expect(find("measure", "三百里")).toBeTruthy();
    expect(find("work", "《河防通议》")).toBeTruthy();
    expect(find("acronym", "XR-7")).toBeTruthy();
    expect(items.every((item) => item.context.length > 0)).toBe(true);
  });

  it("空正文给空数组，脏行不抛", () => {
    expect(extractResearchItems("")).toEqual([]);
    expect(extractResearchItems("   \n\n")).toEqual([]);
    expect(() => extractResearchItems("《未闭合\n岁在甲子")).not.toThrow();
  });

  it("同类同词只留一条，不重复铺开", () => {
    const items = extractResearchItems("公元184年\n公元184年\n公元184年");
    const years = items.filter((item) => item.category === "year" && item.term === "公元184年");
    expect(years).toHaveLength(1);
    expect(years[0]?.count).toBe(3);
  });
});

describe("审校读数与两段清单", () => {
  const draft = "他嘴角勾起，空气仿佛凝固。\n\n总而言之，时间仿佛静止。";

  it("审校读数复用既有工具：有四项打分、有强信号命中", () => {
    const review = reviewChapter(draft);
    expect(review.report.scores.length).toBeGreaterThanOrEqual(3);
    expect(review.verdict.strong).toBeGreaterThan(0);
    expect(review.hits.some((hit) => hit.matched === "嘴角勾起")).toBe(true);
  });

  it("审校清单带章名、读数、命中行与改法要求", () => {
    const text = formatReviewPrompt("第三章", reviewChapter(draft));
    expect(text).toContain("【审校清单】《第三章》");
    expect(text).toContain("本地读数：综合");
    expect(text).toContain("第 1 行「嘴角勾起」");
    expect(text).toContain("请对上面每一处逐条给出改法");
    expect(formatReviewPrompt("", reviewChapter(""))).toContain("【审校清单】当前章");
  });

  it("考据清单列出类别与行号；空清单如实说没扫出；补充项与防编造要求都在", () => {
    const text = formatResearchPrompt(
      "第三章",
      extractResearchItems("嘉靖三年，知府到了清河县。"),
      "明代驿传制度"
    );
    expect(text).toContain("[纪年] 嘉靖三年（第 1 行，×1）");
    expect(text).toContain("[职官]");
    expect(text).toContain("[地名]");
    expect(text).toContain("补充要考的：明代驿传制度");
    expect(text).toContain("查不到就明确标「存疑」，不要编来源");
    expect(formatResearchPrompt("第三章", [])).toContain("没扫出像需要考据的专名或数字");
    expect(formatResearchPrompt("第三章", [], "   ")).not.toContain("补充要考的");
  });
});

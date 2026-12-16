import { describe, expect, it } from "vitest";
import type { ZhuqueReport } from "@mochen/contracts";
import { zhuqueFixPrompt, zhuqueProblemSegments } from "./zhuque-prompt";

const report: ZhuqueReport = {
  ready: true,
  hasResult: true,
  processing: false,
  verdict: "人工创作特征较弱",
  level: "suspect",
  aiRate: 73.7,
  humanRate: 26.3,
  aiGeneratedRate: 51.2,
  suspectRate: 22.5,
  segments: [
    {
      order: 1,
      label: 1,
      level: "ai",
      confidence: 0.998,
      text: "在这个瞬息万变的时代，我们常常会感到迷茫。"
    },
    {
      order: 2,
      label: 0,
      level: "human",
      confidence: 0.99,
      text: "他蹲在门槛上，把烟灰磕进鞋底。"
    },
    {
      order: 3,
      label: 2,
      level: "suspect",
      confidence: 0.608,
      text: "生活就像一场旅行，重要的不是目的地。"
    }
  ],
  remaining: 2,
  chars: 680,
  isExample: false
};

describe("zhuqueProblemSegments", () => {
  it("只留 AI 生成与疑似 AI，人工段不算问题", () => {
    expect(zhuqueProblemSegments(report).map((seg) => seg.order)).toEqual([1, 3]);
    expect(zhuqueProblemSegments(null)).toEqual([]);
  });
});

describe("zhuqueFixPrompt · 交给 AI 改的预填指令", () => {
  it("带上文稿标题、结论、AI 占比，并逐段列出问题片段原文与置信度", () => {
    const prompt = zhuqueFixPrompt(report, "第一章 开局");
    expect(prompt).toContain("「第一章 开局」");
    expect(prompt).toContain("人工创作特征较弱");
    expect(prompt).toContain("73.7%");
    expect(prompt).toContain("第 1 段（AI 生成，置信度 99.8%）");
    expect(prompt).toContain("在这个瞬息万变的时代");
    expect(prompt).toContain("第 3 段（疑似 AI，置信度 60.8%）");
    expect(prompt).not.toContain("蹲在门槛上");
    expect(prompt).toContain("propose_patch");
    expect(prompt).toContain("只动被点名的段落");
  });

  it("问题多于 8 处只列前 8 处并说明还有几处；单段过长会截断", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      order: i + 1,
      label: 1,
      level: "ai" as const,
      confidence: 0.9,
      text: i === 0 ? "长".repeat(500) : `第 ${String(i + 1)} 段的原文`
    }));
    const prompt = zhuqueFixPrompt({ ...report, segments: many }, "开局");
    expect(prompt).toContain("共 10 处");
    expect(prompt).toContain("第 8 段");
    expect(prompt).not.toContain("第 9 段");
    expect(prompt).toContain("还有 2 处没列出");
    expect(prompt).toContain(`${"长".repeat(400)}…`);
  });

  it("没有被标问题的片段时请 AI 通读后改；没有标题时用「当前文稿」兜底", () => {
    const prompt = zhuqueFixPrompt({ ...report, segments: [report.segments[1]!] }, " ");
    expect(prompt).toContain("「当前文稿」");
    expect(prompt).toContain("没有被标成 AI 味重的片段");
    expect(prompt).toContain("propose_patch");
  });
});

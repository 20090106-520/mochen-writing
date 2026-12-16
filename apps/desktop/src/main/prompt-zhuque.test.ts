/**
 * 系统提示里的「朱雀 AI 味检测读数」块（`prompt-zhuque.ts`）的契约（2026-12-16）。
 *
 * 用户要的是「对话里的 AI 能直接读取检测结果并解决」：这块文字必须带上结论、占比、
 * 被标成 AI 味重的片段原文，并说清怎么改（propose_patch、只动点名片段、以当前文稿为准）。
 * 同时守三条边：不该出现的读数十一个字也不出、只列问题段、有额度截断。
 */
import { describe, expect, it } from "vitest";
import type { ZhuqueReport } from "@mochen/contracts";
import { zhuqueReportBlock } from "./prompt-zhuque.js";
import type { ZhuqueReading } from "./zhuque-reading.js";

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

const reading = (
  over: Partial<ZhuqueReport> = {},
  at = "2026-12-16T08:20:00.000Z"
): ZhuqueReading => ({
  report: { ...report, ...over },
  at
});

describe("zhuqueReportBlock · 空值与不该出现的读数", () => {
  it("没有读数 / 示例文本 / 检测中 / 没结果 / 没载入：一律空串", () => {
    expect(zhuqueReportBlock(null)).toBe("");
    expect(zhuqueReportBlock(undefined)).toBe("");
    expect(zhuqueReportBlock(reading({ isExample: true }))).toBe("");
    expect(zhuqueReportBlock(reading({ processing: true }))).toBe("");
    expect(zhuqueReportBlock(reading({ hasResult: false }))).toBe("");
    expect(zhuqueReportBlock(reading({ ready: false }))).toBe("");
  });
});

describe("zhuqueReportBlock · 有读数时给模型看什么", () => {
  it("结论、AI 占比、三档占比、字数与检测时间都在", () => {
    const block = zhuqueReportBlock(reading());
    expect(block).toContain("【朱雀 AI 味检测读数】");
    expect(block).toContain("结论：人工创作特征较弱");
    expect(block).toContain("AI 生成占比：73.7%");
    expect(block).toContain("AI 生成 51.2% / 疑似 AI 22.5% / 人工片段 26.3%");
    expect(block).toContain("被检测文本 680 字");
    expect(block).toContain("检测于");
  });

  it("只列 AI 生成 / 疑似 AI 的问题段（带段号、置信度与原文），人工段不列", () => {
    const block = zhuqueReportBlock(reading());
    expect(block).toContain("第 1 段（AI 生成，置信度 99.8%）：在这个瞬息万变的时代");
    expect(block).toContain("第 3 段（疑似 AI，置信度 60.8%）：生活就像一场旅行");
    expect(block).not.toContain("他蹲在门槛上");
    expect(block).toContain("被标为 AI 味重的片段 2 处");
  });

  it("怎么改说清楚：read_doc 核对、propose_patch 逐段改、只动点名片段、以当前文稿为准", () => {
    const block = zhuqueReportBlock(reading());
    expect(block).toContain("read_doc");
    expect(block).toContain("propose_patch");
    expect(block).toContain("只动被点名的片段");
    expect(block).toContain("以当前文稿为准");
  });

  it("没有问题时如实说没标出片段，并让模型通读后改", () => {
    const block = zhuqueReportBlock(
      reading({ segments: [report.segments[1]!], verdict: "人工创作特征显著", level: "human" })
    );
    expect(block).toContain("没有被标为 AI 味重的片段");
    expect(block).toContain("propose_patch");
  });

  it("问题段多于 6 处只列前 6 处并说明；单段过长会截断", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      order: i + 1,
      label: 1,
      level: "ai" as const,
      confidence: 0.9,
      text: i === 0 ? "长".repeat(500) : `第 ${String(i + 1)} 段的原文`
    }));
    const block = zhuqueReportBlock(reading({ segments: many }));
    expect(block).toContain("被标为 AI 味重的片段 9 处（下面只列前 6 处）");
    expect(block).toContain("第 6 段");
    expect(block).not.toContain("第 7 段");
    expect(block).toContain(`${"长".repeat(220)}…`);
    expect(block).not.toContain("长".repeat(221));
  });

  it("认不出的时间不硬写；负数 / 缺省占比不编数字", () => {
    const block = zhuqueReportBlock(
      reading(
        { aiRate: null, aiGeneratedRate: null, suspectRate: null, humanRate: null },
        "not-a-date"
      )
    );
    expect(block).not.toContain("检测于");
    expect(block).not.toContain("AI 生成占比");
    expect(block).not.toContain("分段占比");
    expect(block).not.toContain("51.2%");
  });
});

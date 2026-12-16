/// <reference types="node" />
/**
 * 朱雀检测读数（`zhuque-read.ts`）的契约（2026-12-16）。
 *
 * 【守什么】远程页面回来的一切都按不可信处理：字段类型不对落回安全默认值、数值夹进范围、
 * 列表与文本截断；不是对象就回 `null`（调用方回「还没载入好」），绝不编一份 0% 读数。
 * 探测脚本本身是写死在主进程的只读常量，钉住它认哪些页面特征（换版式时先看这里）。
 */
import { describe, expect, it } from "vitest";
import { ZHUQUE_PROBE_SCRIPT, sanitizeZhuqueReport, zhuqueReadResultOf } from "./zhuque-read.js";

const sample = {
  ready: true,
  hasResult: true,
  processing: false,
  verdict: "人工创作特征显著",
  level: "human",
  aiRate: 12.34,
  humanRate: 87.66,
  aiGeneratedRate: 10.1,
  suspectRate: 2.24,
  segments: [
    { order: 1, label: 0, level: "human", confidence: 0.9912, text: "第一段" },
    { order: 2, label: 1, level: "ai", confidence: 0.618, text: "第二段" }
  ],
  remaining: 3,
  chars: 361,
  isExample: false
};

describe("sanitizeZhuqueReport：把远程读数收窄", () => {
  it("正常读数原样保留关键字段", () => {
    const report = sanitizeZhuqueReport(sample);
    expect(report).not.toBeNull();
    expect(report?.ready).toBe(true);
    expect(report?.verdict).toBe("人工创作特征显著");
    expect(report?.level).toBe("human");
    expect(report?.aiRate).toBeCloseTo(12.3, 5);
    expect(report?.segments).toHaveLength(2);
    expect(report?.segments[1]).toEqual({
      order: 2,
      label: 1,
      level: "ai",
      confidence: 0.618,
      text: "第二段"
    });
    expect(report?.remaining).toBe(3);
    expect(report?.chars).toBe(361);
  });

  it("不是对象就回 null：不编一份空读数", () => {
    expect(sanitizeZhuqueReport(null)).toBeNull();
    expect(sanitizeZhuqueReport("oops")).toBeNull();
    expect(sanitizeZhuqueReport([1, 2])).toBeNull();
  });

  it("数值夹进 0-100，NaN / 字符串落回 null；置信度夹进 0-1", () => {
    const report = sanitizeZhuqueReport({
      ...sample,
      level: "什么鬼",
      aiRate: 150,
      humanRate: -8,
      aiGeneratedRate: "99",
      suspectRate: Number.NaN,
      segments: [{ order: 0, label: 9, level: "什么鬼", confidence: 7, text: "x" }]
    });
    expect(report?.aiRate).toBe(100);
    expect(report?.humanRate).toBe(0);
    expect(report?.aiGeneratedRate).toBeNull();
    expect(report?.suspectRate).toBeNull();
    expect(report?.level).toBe("unknown");
    expect(report?.segments[0]?.level).toBe("unknown");
    expect(report?.segments[0]?.confidence).toBe(1);
    expect(report?.segments[0]?.order).toBe(1);
  });

  it("段数与单段原文都有上限，非对象片段被丢掉", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      order: i + 1,
      label: 1,
      level: "ai",
      confidence: 0.5,
      text: "字".repeat(3000)
    }));
    const report = sanitizeZhuqueReport({ ...sample, segments: [null, 42, ...many] });
    expect(report?.segments.length).toBeLessThanOrEqual(160);
    expect(report?.segments[0]?.text.length).toBe(1600);
  });

  it("布尔字段只认严格的 true", () => {
    const report = sanitizeZhuqueReport({
      ready: 1,
      hasResult: "yes",
      processing: 0,
      isExample: "true"
    });
    expect(report?.ready).toBe(false);
    expect(report?.hasResult).toBe(false);
    expect(report?.processing).toBe(false);
    expect(report?.isExample).toBe(false);
  });

  it("页面还没载入（ready:false）也是合法读数，不报错", () => {
    const result = zhuqueReadResultOf({ ready: false });
    expect(result.ok).toBe(true);
    expect(result.report?.ready).toBe(false);
    expect(zhuqueReadResultOf(undefined).ok).toBe(false);
  });
});

describe("探测脚本：认的是页面实测到的那些特征", () => {
  it("从 Vue 组件实例读结论、占比与分段，并留着 DOM 兜底", () => {
    expect(ZHUQUE_PROBE_SCRIPT).toContain(".ai-detection-result");
    expect(ZHUQUE_PROBE_SCRIPT).toContain(".txt-segment-box");
    expect(ZHUQUE_PROBE_SCRIPT).toContain("__vue__");
    expect(ZHUQUE_PROBE_SCRIPT).toContain("segmentLabels");
    expect(ZHUQUE_PROBE_SCRIPT).toContain("labelsRatio");
    expect(ZHUQUE_PROBE_SCRIPT).toContain(".rst .el-alert");
    expect(ZHUQUE_PROBE_SCRIPT).toContain("txt-segmentType-");
  });

  it("是只读的：不写盘、不改页面、不外发", () => {
    expect(ZHUQUE_PROBE_SCRIPT).not.toContain("fetch(");
    expect(ZHUQUE_PROBE_SCRIPT).not.toContain("XMLHttpRequest");
    expect(ZHUQUE_PROBE_SCRIPT).not.toContain("localStorage");
    expect(ZHUQUE_PROBE_SCRIPT).not.toContain("document.cookie");
    expect(ZHUQUE_PROBE_SCRIPT).not.toContain(".innerHTML =");
    expect(ZHUQUE_PROBE_SCRIPT.trim().startsWith("(() => {")).toBe(true);
  });
});

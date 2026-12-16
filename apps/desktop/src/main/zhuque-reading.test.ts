/**
 * 朱雀检测读数缓存（`zhuque-reading.ts`）的契约（2026-12-16）。
 *
 * 守三件事：只收真正测出来的一份（示例 / 检测中 / 没结果的不收）、按书根分账（换书不串账，
 * 书根借通道授权那枚已装上的查询器）、同一份结果反复读到（面板轮询）不刷新时间。
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { ZhuqueReport } from "@mochen/contracts";
import { installChannelTrustDeps } from "./channel-trust.js";
import {
  latestZhuqueReading,
  rememberZhuqueReading,
  resetZhuqueReading,
  usableZhuqueReport
} from "./zhuque-reading.js";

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
    { order: 1, label: 1, level: "ai", confidence: 0.998, text: "第一段原文" },
    { order: 2, label: 2, level: "suspect", confidence: 0.608, text: "第二段原文" }
  ],
  remaining: 2,
  chars: 680,
  isExample: false
};

/** 装一枚「当前打开的是这本」的查询器（与生产装配同一条来源：channel-trust）。 */
function openBook(root: string | null): void {
  installChannelTrustDeps(
    root === null ? null : { currentBookRoot: () => root, turnRunning: () => false }
  );
}

beforeEach(() => {
  resetZhuqueReading();
  openBook(null);
});

describe("usableZhuqueReport：什么算一份可用读数", () => {
  it("真测出来的才算；示例文本 / 检测中 / 没结果 / 没载入都不算", () => {
    expect(usableZhuqueReport(report)).toBe(true);
    expect(usableZhuqueReport(null)).toBe(false);
    expect(usableZhuqueReport({ ...report, isExample: true })).toBe(false);
    expect(usableZhuqueReport({ ...report, processing: true })).toBe(false);
    expect(usableZhuqueReport({ ...report, hasResult: false })).toBe(false);
    expect(usableZhuqueReport({ ...report, ready: false })).toBe(false);
  });
});

describe("rememberZhuqueReading / latestZhuqueReading", () => {
  it("同一本书读得回来；换一本书回 null", () => {
    openBook("C:/books/a");
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    expect(latestZhuqueReading()?.report.verdict).toBe("人工创作特征较弱");
    expect(latestZhuqueReading()?.at).toBe("2026-12-16T08:20:00.000Z");
    openBook("C:/books/b");
    expect(latestZhuqueReading()).toBeNull();
    openBook(null);
    expect(latestZhuqueReading()).toBeNull();
  });

  it("不可用的读数不收，也不抹掉上一份好的", () => {
    openBook("C:/books/a");
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    rememberZhuqueReading({ ...report, isExample: true }, "2026-12-16T09:00:00.000Z");
    rememberZhuqueReading({ ...report, processing: true }, "2026-12-16T09:01:00.000Z");
    const kept = latestZhuqueReading();
    expect(kept?.at).toBe("2026-12-16T08:20:00.000Z");
    expect(kept?.report.isExample).toBe(false);
  });

  it("同一份结果反复读到（轮询）不刷新时间；结果变了才换新的", () => {
    openBook("C:/books/a");
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    rememberZhuqueReading({ ...report }, "2026-12-16T08:20:02.000Z");
    expect(latestZhuqueReading()?.at).toBe("2026-12-16T08:20:00.000Z");
    const changed = {
      ...report,
      aiRate: 30,
      verdict: "人工创作特征显著",
      level: "human" as const
    };
    rememberZhuqueReading(changed, "2026-12-16T08:30:00.000Z");
    expect(latestZhuqueReading()?.at).toBe("2026-12-16T08:30:00.000Z");
    expect(latestZhuqueReading()?.report.aiRate).toBe(30);
  });

  it("换书后只记新书那一份，旧书不再返回", () => {
    openBook("C:/books/a");
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    openBook("C:/books/b");
    rememberZhuqueReading({ ...report, aiRate: 88 }, "2026-12-16T08:21:00.000Z");
    expect(latestZhuqueReading()?.report.aiRate).toBe(88);
    openBook("C:/books/a");
    expect(latestZhuqueReading()).toBeNull();
  });

  it("没有书打开时检测到的读数不会被任何一本后来的书取到", () => {
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    openBook("C:/books/a");
    expect(latestZhuqueReading()).toBeNull();
  });
});

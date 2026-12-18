import { describe, expect, it } from "vitest";
import { findProfile } from "@mochen/contracts";
import { assembleContext } from "../src/context.js";

/**
 * 前情提要 2 → 5 章（2026-12-18）。
 *
 * 原来只取本章之前 2 章：写到几十章时，最近几章的因果不在眼前，
 * 模型只能靠上一章结尾那几百字猜前情。正文三档（主笔 / 续写 / 审稿）改成最近 5 章。
 * 夹具刻意给 9 章：钉住「只取紧邻的 5 章」——更早的 01–03 与本章后面的章都不许混进来。
 * （从 context.test.ts 拆出来：那一份已到 798 行，800 行预算放不下这一组新用例。）
 */
const CHAPTERS = Array.from({ length: 9 }, (_, index) => {
  const no = String(index + 1).padStart(2, "0");
  return {
    relPath: `chapters/${no}-章${index + 1}.md`,
    kind: "chapter",
    title: `第${index + 1}章`,
    opening: `第 ${index + 1} 章开头。`
  };
});
const ORDER = CHAPTERS.map((doc) => doc.relPath);
const CONTENTS = Object.fromEntries(
  CHAPTERS.map((doc, index) => [doc.relPath, `第 ${index + 1} 章正文。`])
);
const RECAPS = Object.fromEntries(
  CHAPTERS.map((doc, index) => [doc.relPath, `第 ${index + 1} 章摘要。`])
);
/** 第九章（当前要写的那一章）与第六章（中间缺摘要的那一章）的路径。 */
const NINTH = ORDER[8]!;
const SIXTH = ORDER[5]!;

function assemble(profileId: string, extra: Partial<Parameters<typeof assembleContext>[0]> = {}) {
  return assembleContext({
    profile: findProfile(profileId)!,
    activeDocRelPath: NINTH,
    docs: CHAPTERS,
    contents: CONTENTS,
    recaps: RECAPS,
    chapterOrder: ORDER,
    ...extra
  });
}

describe("前情提要 · 最近 5 章（2026-12-18）", () => {
  it("第九章写作只带最近 5 章摘要（04–08）：更早的 01–03 与后面的章都不进", () => {
    const result = assemble("lead-writer");
    const prior = result.items.filter((item) => item.kind === "chapter" && !item.active);
    expect(prior.map((item) => item.relPath)).toEqual(ORDER.slice(3, 8));
    expect(prior.map((item) => item.text)).toEqual(
      ORDER.slice(3, 8).map((_, index) => `【摘要】第 ${index + 4} 章摘要。`)
    );
  });

  it("续写与审稿同样带 5 章：窗口跟着档案的 priorChapters 走，不写死在主笔一处", () => {
    for (const profileId of ["continuer", "reviewer"]) {
      const prior = assemble(profileId).items.filter(
        (item) => item.kind === "chapter" && !item.active
      );
      expect(
        prior.map((item) => item.relPath),
        profileId
      ).toEqual(ORDER.slice(3, 8));
    }
  });

  it("中间某章还没生成摘要：那一章退回截尾部原文，其余章仍用摘要", () => {
    const partial = { ...RECAPS };
    delete partial[SIXTH];
    const prior = assemble("lead-writer", { recaps: partial }).items.filter(
      (item) => item.kind === "chapter" && !item.active
    );
    expect(prior.find((item) => item.relPath === ORDER[4])!.text).toBe("【摘要】第 5 章摘要。");
    expect(prior.find((item) => item.relPath === SIXTH)!.text).toBe("第 6 章正文。");
    expect(prior.find((item) => item.relPath === ORDER[6])!.text).toBe("【摘要】第 7 章摘要。");
  });

  it("取哪 5 章跟 chapterOrder 走，不跟 docs 的存放次序走", () => {
    const prior = assemble("lead-writer", { chapterOrder: [...ORDER].reverse() }).items.filter(
      (item) => item.kind === "chapter" && !item.active
    );
    // 章序里章 9 排第一：它前面没有章，一章前情都不该带（更不许把「后面的」章当拾遗补进来）。
    expect(prior).toEqual([]);
  });
});

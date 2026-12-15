/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { EMPTY_STYLE_GUIDE } from "./style-guide";
import { ENHANCE_MARKER, enhancePrompt, isEnhancedPrompt } from "./prompt-enhance";

const baseContext = {
  chapterTitle: "第七章 雨夜",
  prevChapterTitle: "第六章 来客",
  prevTail: "门外的雨还没停。",
  foreshadows: ["旧钥匙", "半张照片"],
  characters: ["林晚", "沈彻"],
  styleGuide: { ...EMPTY_STYLE_GUIDE, person: "第三人称限知", taboo: "不用仿佛" }
};

describe("提示词一键增强", () => {
  it("空输入不硬造提示词", () => {
    expect(enhancePrompt("   ", baseContext)).toBe("");
  });

  it("补进本章、承接口、伏笔、人物、用语规范与落笔要求，原文保留在最前", () => {
    const out = enhancePrompt("续写下一章", baseContext);
    expect(out.startsWith("续写下一章")).toBe(true);
    expect(out).toContain(ENHANCE_MARKER);
    expect(out).toContain("本章：《第七章 雨夜》");
    expect(out).toContain("上一章承接口（《第六章 来客》收尾）：门外的雨还没停。");
    expect(out).toContain("待回收伏笔：旧钥匙、半张照片");
    expect(out).toContain("场上有名字的人物：林晚、沈彻");
    expect(out).toContain("- 用语规范：人称与视角：第三人称限知；禁词 / 避用：不用仿佛");
    expect(out).toContain("只输出正文，不写解释、总结");
  });

  it("对已经增强过的文本幂等，连点不套娃", () => {
    const once = enhancePrompt("续写下一章", baseContext);
    expect(isEnhancedPrompt(once)).toBe(true);
    expect(enhancePrompt(once, baseContext)).toBe(once);
  });

  it("上下文缺项不摆空标题；没有承接口时不写承接口一行", () => {
    const out = enhancePrompt("写第一章", {
      ...baseContext,
      chapterTitle: "",
      prevChapterTitle: "",
      prevTail: "",
      foreshadows: [],
      characters: [],
      styleGuide: EMPTY_STYLE_GUIDE
    });
    expect(out).not.toContain("本章：");
    expect(out).not.toContain("上一章承接口");
    expect(out).not.toContain("待回收伏笔");
    expect(out).not.toContain("- 用语规范：");
    expect(out).toContain("【落笔要求】");
  });

  it("列表超长时截断并如实说还有多少项", () => {
    const out = enhancePrompt("写", {
      ...baseContext,
      foreshadows: ["一", "二", "三", "四", "五", "六", "七", "八"],
      characters: ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬"]
    });
    expect(out).toContain("一、二、三、四、五、六 等 8 项");
    expect(out).toContain("甲、乙、丙、丁、戊、己、庚、辛 等 9 项");
  });

  it("空白项被忽略，不会拼出连续顿号", () => {
    const out = enhancePrompt("写", {
      ...baseContext,
      foreshadows: [" 旧钥匙 ", "", "  "],
      characters: []
    });
    expect(out).toContain("待回收伏笔：旧钥匙\n");
    expect(out).not.toContain("待回收伏笔：旧钥匙、");
    expect(out).not.toContain("、\n");
    expect(out).not.toContain("场上有名字的人物");
  });
});

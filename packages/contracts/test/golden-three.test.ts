import { describe, expect, it } from "vitest";
import {
  GOLDEN_THREE_DIMENSIONS,
  goldenThreeOf,
  hasChapterHook,
  type GoldenThreeChapter
} from "../src/golden-three.js";

const TARGETS = { min: 2000, max: 4000 };

function chapter(no: number, text: string): GoldenThreeChapter {
  return { no, title: `第${no}章`, text };
}

/** 生成达标样章（2200+ 字、对话占比达标、有冲突、章末钩子）。 */
function goodChapter(no: number): GoldenThreeChapter {
  const paragraphs: string[] = [];
  for (let i = 0; i < 50; i += 1) {
    paragraphs.push(
      "林远握紧剑柄，怒视对手，喝道：“来战！今日便分个高下，我林远绝不后退半步，若我胜，你当众认错！”"
    );
  }
  return chapter(no, paragraphs.join("\n") + "\n突然，一道黑影掠过——赵无极竟在这里！");
}

describe("goldenThreeOf（黄金三章规则层，移植自 dsh-novel-writer）", () => {
  it("达标样章拿高分、问题少，章节号按传入顺序回来", () => {
    const report = goldenThreeOf([goodChapter(1), goodChapter(2), goodChapter(3)], {
      wordTarget: TARGETS
    });
    expect(report.score).toBeGreaterThanOrEqual(70);
    expect(report.issues.length).toBeLessThanOrEqual(2);
    expect(report.chapters).toEqual([1, 2, 3]);
    expect(Object.keys(report.dimensions)).toEqual([...GOLDEN_THREE_DIMENSIONS]);
  });

  it("章末缺钩子记 error，并拉低「章末悬念」", () => {
    const text = "字".repeat(150) + "他回到了住处，洗漱后躺下，明天还要早起练功。";
    const report = goldenThreeOf([chapter(1, text)], { wordTarget: TARGETS });
    const hook = report.issues.find((issue) => issue.rule === "rule-hook");
    expect(hook?.severity).toBe("error");
    expect(report.dimensions.章末悬念).toBeLessThan(100);
    expect(hasChapterHook(text)).toBe(false);
  });

  it("第一章开场没进事件记 error，并拉低「开场钩子」", () => {
    const text = "青云宗位于东荒，创派三千年，门下弟子三千……（背景介绍）" + "字".repeat(2000);
    const report = goldenThreeOf([chapter(1, text)], { wordTarget: TARGETS });
    expect(report.issues.some((issue) => issue.rule === "rule-opening")).toBe(true);
    expect(report.dimensions.开场钩子).toBeLessThan(100);
  });

  it("设定灌输：连续三段以上无对话长段落被点名，并拉低「设定灌输」", () => {
    const longLine = "这段设定说明非常长，讲述了灵气的本质与修行体系的渊源，内容详实而枯燥。";
    const text = Array.from({ length: 5 }, () => longLine.repeat(6)).join("\n") + "字".repeat(1500);
    const report = goldenThreeOf([chapter(1, text)], { wordTarget: TARGETS });
    const issue = report.issues.find((one) => one.rule === "rule-infodump");
    expect(issue).toBeDefined();
    expect(issue?.evidence).toContain("连续");
    expect(report.dimensions.设定灌输).toBeLessThan(100);
  });

  it("冲突信号词太少时提醒，并拉低「冲突引入」", () => {
    const text = Array.from(
      { length: 30 },
      (_, index) => `他今天继续修炼，吸收灵气，巩固修为。第${index}段`
    ).join("\n");
    const report = goldenThreeOf([chapter(1, text)], { wordTarget: TARGETS });
    expect(report.issues.some((issue) => issue.rule === "rule-conflict")).toBe(true);
    expect(report.dimensions.冲突引入).toBeLessThan(100);
  });

  it("字数不足与超长都会提醒；不足拉低「爽点密度」，超长不拉分", () => {
    const short = goldenThreeOf([chapter(1, "林远拔剑！")], { wordTarget: TARGETS });
    expect(short.issues.some((issue) => issue.rule === "rule-wordcount")).toBe(true);
    expect(short.dimensions.爽点密度).toBeLessThan(100);

    // 引号包住全文：对话占比触顶只提醒不拉分，单独看超长这一条不扣「爽点密度」。
    const long = goldenThreeOf([chapter(1, `“${"字".repeat(5000)}”`)], {
      wordTarget: TARGETS
    });
    expect(long.issues.some((issue) => issue.rule === "rule-wordcount")).toBe(true);
    expect(long.dimensions.爽点密度).toBe(100);
  });

  it("对话占比过少与过高都提醒，过少时拉低「爽点密度」", () => {
    const silentText = `${"林远走过长街，脚步很稳，灯影落在他肩上。".repeat(20)}突然，门开了！`;
    const silent = goldenThreeOf([chapter(1, silentText)], { wordTarget: TARGETS });
    expect(silent.issues.some((issue) => issue.rule === "rule-dialogue")).toBe(true);
    expect(silent.dimensions.爽点密度).toBeLessThan(100);

    const chatty = goldenThreeOf(
      [
        chapter(
          1,
          Array.from(
            { length: 20 },
            () => "“你来了？”\n“来了。”\n“那就走吧，别磨蹭，时辰不等人。”\n“好。”"
          ).join("\n") + "突然！"
        )
      ],
      { wordTarget: { min: 100, max: 4000 } }
    );
    expect(chatty.issues.some((issue) => issue.rule === "rule-dialogue")).toBe(true);
  });

  it("「主角亮相」规则层不判，固定 100（明摆在回执里让模型自己看）", () => {
    const report = goldenThreeOf([chapter(1, "林远拔剑。")], { wordTarget: TARGETS });
    expect(report.dimensions.主角亮相).toBe(100);
  });

  it("空章不崩：照样给 0–100 之间的分数与问题", () => {
    const report = goldenThreeOf([chapter(1, "")], { wordTarget: TARGETS });
    expect(report.score).toBeGreaterThanOrEqual(0);
    expect(report.score).toBeLessThanOrEqual(100);
    expect(report.issues.some((issue) => issue.rule === "rule-wordcount")).toBe(true);
  });

  it("只诊断前 count 章（默认 3 章），并按章平均各维得分", () => {
    const report = goldenThreeOf(
      [goodChapter(1), goodChapter(2), goodChapter(3), chapter(4, "短")],
      { wordTarget: TARGETS }
    );
    expect(report.chapters).toEqual([1, 2, 3]);
    expect(report.issues.some((issue) => issue.chapter === 4)).toBe(false);

    const two = goldenThreeOf([goodChapter(1), goodChapter(2), chapter(3, "短")], {
      wordTarget: TARGETS,
      count: 2
    });
    expect(two.chapters).toEqual([1, 2]);
    expect(two.issues.some((issue) => issue.chapter === 3)).toBe(false);
  });

  it("总分是六维均分并取整，范围 0–100", () => {
    const report = goldenThreeOf([goodChapter(1), chapter(2, "短")], { wordTarget: TARGETS });
    const avg =
      GOLDEN_THREE_DIMENSIONS.reduce((sum, dimension) => sum + report.dimensions[dimension], 0) / 6;
    expect(report.score).toBe(Math.round(avg));
    const single = goldenThreeOf([chapter(1, "短")], { wordTarget: TARGETS });
    expect(single.score).toBeGreaterThanOrEqual(0);
    expect(single.score).toBeLessThanOrEqual(100);
  });
});

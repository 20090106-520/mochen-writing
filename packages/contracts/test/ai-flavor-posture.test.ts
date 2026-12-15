/**
 * 后置神态判据的用例（2026-12-11，结构级第七枚）。
 *
 * 病灶：先把情绪命名成名词，再挂进「声音／目光／眼神」的容器里，加个量词收尾。
 * 33.5 万字真人语料 89 个窗口命中 0 次（对照组「带着」7 次），所以阈值取 2；
 * 生成端还没给它写数值上限，因此只进体检、不进闸（advisory）。
 */
import { describe, expect, it } from "vitest";
import { AI_FLAVOR_POSTURE_LABEL } from "../src/ai-flavor-posture.js";
import { aiFlavorGate, analyzeAiFlavor } from "../src/ai-flavor.js";

/** 干净铺底（与 ai-flavor.test.ts 的 CLEAN_FILLER 同款口径）：句首轮换、句长错落、零词命中。 */
const CLEAN_FILLER =
  "山醒了。溪水涨了，哗哗地漫过河滩上的青石，一路往下游赶。" +
  "月出来了。风停了，吹得檐下那串干辣椒打着转。" +
  "雪落在蓑衣上，积了薄薄一层。屋檐下挂着两串干辣椒。" +
  "狗在门边卧着。灶膛里的火星噼啪响了两声又暗下去。" +
  "灯芯挑亮了。夜还很长，长得漫过一道又一道山梁。" +
  "窗纸透进一线凉气。井台上的水桶结了一层薄冰。" +
  "墙根下堆着去年的柴，一直码到齐腰高。" +
  "门后的蓑衣还滴着水，滴在青石板上，一声一声。" +
  "檐角挂着的铜铃被风碰了一下，又没了动静。";

describe("ai-flavor-posture · 后置神态", () => {
  it("容器＋带着／透着 按句式计，2 次起报，量词可有可无", () => {
    const entry = analyzeAiFlavor([
      "「你来了。」她的语气里带着几分疲惫。\n他的眼神里闪过一丝慌乱。\n"
    ]).entries.find((e) => e.term === AI_FLAVOR_POSTURE_LABEL)!;
    expect(entry.count).toBe(2);
    expect(entry.category).toBe("essay");
    expect(entry.tier).toBe("blocking");
    expect(entry.first).toEqual({
      docIndex: 0,
      line: 1,
      text: "「你来了。」她的语气里带着几分疲惫。"
    });
  });

  it("孤例不报：一处是正常行文，阈值 2 才起报", () => {
    const report = analyzeAiFlavor(["她的声音里透着疲惫。\n"]);
    expect(report.entries.map((e) => e.term)).not.toContain(AI_FLAVOR_POSTURE_LABEL);
  });

  it("召回边界：脸上／嘴角这类器官容器不收——「脸上带着笑」是正常白描", () => {
    const report = analyzeAiFlavor([
      "他脸上带着笑。\n她嘴角带着血，还在笑。\n他脸上带着笑。\n她嘴角带着血，还在笑。\n"
    ]);
    expect(report.entries.map((e) => e.term)).not.toContain(AI_FLAVOR_POSTURE_LABEL);
  });

  it("生成端 ⑩ 写死「一章最多一处」，所以断档为阻断，闸的起报线是 2 次", () => {
    const reported = analyzeAiFlavor(["她的语气里带着几分疲惫。\n他的眼神里闪过一丝慌乱。\n"]);
    expect(reported.entries.find((e) => e.term === AI_FLAVOR_POSTURE_LABEL)?.tier).toBe("blocking");
    const one = aiFlavorGate(CLEAN_FILLER + "她的语气里带着几分疲惫。");
    expect(one.structureOver).toEqual([]);
    expect(one.pass).toBe(true);
    const two = aiFlavorGate(CLEAN_FILLER + "她的语气里带着几分疲惫。他的眼神里闪过一丝慌乱。");
    expect(two.structureOver).toEqual([AI_FLAVOR_POSTURE_LABEL]);
    expect(two.pass).toBe(false);
    // 证明是结构上限拦的：句首不复读、无复读句（密度与句长两条不在本用例的证明范围）。
    expect(two.startRepeat).toBeNull();
    expect(two.repeatOver).toEqual([]);
  });
});

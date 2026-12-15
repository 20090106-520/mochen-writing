import { describe, expect, it } from "vitest";
import { polishSpotsOf, polishSpotSection } from "./prompt-polish.js";

/**
 * 写后精修（2026-12-05）：审稿档只动三处。
 *
 * 守两件事：① 三处落点算得对（开头第一句 / 最长一段 / 章末最后一拍），样本太短不硬凑；
 * ② 注入的指令把「只出三条提案、走 propose_patch、不整章重写」说清楚——这是它区别于
 * 一次普通审稿的地方。
 */
const DRAFT = [
  "雨下了三天，码头上的缆绳都泡胀了。码头尽头的灯还亮着，照出一层细密的雨丝。林晚把箱子放下，先去看船。",
  "船老大蹲在跳板边上抽烟，烟头一亮一暗，眼睛却一直盯着她手里的箱子。她问什么时候能走，他说等潮。她不信，又问了一遍，他还是说等潮，顺手把烟头按在船帮上，站起来，拍了拍裤腿上的灰。她注意到他脚边有一只没系好的缆结，绳头泡在水里，一荡一荡地碰着船帮。她把箱子往身后挪了半步，没让他看见箱角上那道新划痕。",
  "她没再问，转身往舱里走。"
].join("\n");

describe("写后精修 · 三处落点", () => {
  it("摘出开头第一句、最长的一段、章末最后一拍", () => {
    const spots = polishSpotsOf(DRAFT)!;
    expect(spots.opening).toBe("雨下了三天，码头上的缆绳都泡胀了。");
    expect(spots.longest.startsWith("船老大蹲在跳板边上抽烟")).toBe(true);
    // 最长的一段会截到展示额度，末尾补省略号：不把整段正文倒给模型。
    expect(spots.longest.endsWith("…")).toBe(true);
    expect(spots.ending).toBe("她没再问，转身往舱里走。");
  });

  it("样本太短不硬凑：不到 200 字返回 null", () => {
    expect(polishSpotsOf("雨下了三天。\n她走了。")).toBeNull();
  });

  it("只有一段也返回 null：三处会重合，挑出来是制造不存在的落点", () => {
    const oneParagraph = "雨下了三天，码头上的缆绳都泡胀了。".repeat(20);
    expect(polishSpotsOf(oneParagraph)).toBeNull();
  });

  it("每处都截到展示额度，不把整段正文倒给模型", () => {
    const long = "他站在船头看着远处的雾，一句话也没说。".repeat(40);
    const spots = polishSpotsOf(`${DRAFT}\n${long}`)!;
    expect([...spots.ending].length).toBeLessThanOrEqual(82);
    expect(spots.ending.endsWith("…")).toBe(true);
  });
});

describe("写后精修 · 注入指令", () => {
  it("三处、三条、三维、走 propose_patch，且不许整章重写", () => {
    const section = polishSpotSection(DRAFT);
    for (const keyword of [
      "开头第一句",
      "最长的一段",
      "章末最后一拍",
      "具体度",
      "人物声音",
      "信息增量",
      "propose_patch",
      "不整章重写",
      "不自动覆盖"
    ]) {
      expect(section, `写后精修漏了「${keyword}」`).toContain(keyword);
    }
    // 把算出来的三处原样摆进去：模型不必自己再数一遍段长。
    expect(section).toContain("雨下了三天");
    expect(section).toContain("她没再问");
  });

  it("样本不足返回空串，不注入空段", () => {
    expect(polishSpotSection("雨下了三天。\n她走了。")).toBe("");
  });
});

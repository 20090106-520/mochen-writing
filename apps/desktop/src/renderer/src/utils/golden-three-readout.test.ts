import { describe, expect, it } from "vitest";
import {
  GOLDEN_THREE_BLIND_SPOTS,
  GOLDEN_THREE_UNJUDGED,
  goldenThreeAskText,
  ruleLabelOf,
  scoreWidth,
  severityLabelOf,
  type GoldenThreePanelChapter
} from "./golden-three-readout";
import { goldenThreeOf } from "@mochen/contracts";

const CHAPTERS: GoldenThreePanelChapter[] = [
  { no: 1, title: "开局", relPath: "chapters/01-开局.md", chars: 2600, dialogueRatio: 0.32 },
  { no: 2, title: "风波", relPath: "chapters/02-风波.md", chars: 2800, dialogueRatio: 0.4 }
];

describe("黄金三章读数文案（2026-12-16）", () => {
  it("规则 id 翻成人话，认不出的原样回显", () => {
    expect(ruleLabelOf("rule-hook")).toBe("章末钩子");
    expect(ruleLabelOf("rule-infodump")).toBe("设定灌输");
    expect(ruleLabelOf("rule-unknown")).toBe("rule-unknown");
  });

  it("严重度只有必改 / 提醒两档", () => {
    expect(severityLabelOf("error")).toBe("必改");
    expect(severityLabelOf("warning")).toBe("提醒");
  });

  it("分数条宽度夹在 0–100 之间", () => {
    expect(scoreWidth(-5)).toBe("0%");
    expect(scoreWidth(120)).toBe("100%");
    expect(scoreWidth(60)).toBe("60%");
  });

  it("交给 AI 的追问带读数、带规则层没报问题的那一维、不把分当结论", () => {
    const report = goldenThreeOf([{ no: 1, title: "开局", text: "短。" }]);
    const text = goldenThreeAskText(report, CHAPTERS);
    expect(text).toContain("第 1 章《开局》：2600 字");
    expect(text).toContain("对话约 32%");
    expect(text).toContain("开场钩子");
    expect(text).toContain("propose_patch");
    expect(text).toContain("别把规则分当结论");
    expect(text).toContain(GOLDEN_THREE_UNJUDGED);
  });

  it("规则层零问题时也说明白，不装成有毛病", () => {
    const report = goldenThreeOf([]);
    expect(goldenThreeAskText(report, [])).toContain("规则层没报问题");
    expect(goldenThreeAskText(report, [])).toContain("没读到章节");
  });

  it("盲区说明里有「主角亮相不判」和「不是质量线」两句", () => {
    const all = GOLDEN_THREE_BLIND_SPOTS.join("\n");
    expect(all).toContain("主角亮相");
    expect(all).toContain("不是质量线");
  });
});

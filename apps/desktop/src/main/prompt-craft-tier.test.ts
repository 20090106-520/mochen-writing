import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_PROFILES, findProfile, type DocRef } from "@mochen/contracts";
import { defaultPromptFor } from "./prompt-assembly.js";
import {
  AI_FLAVOR_INSTRUCTION,
  DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
  DETAIL_AND_BEAT_INSTRUCTION,
  HUMAN_CRAFT_INSTRUCTION,
  HUMAN_DIALOGUE_INSTRUCTION,
  NARRATIVE_CRAFT_INSTRUCTION,
  QUALITY_INSTRUCTION,
  REVISION_CRAFT_LEAD,
  WRITE_CRAFT_LEAD,
  WRITE_ENDING_FLOOR,
  WRITE_GATE_LINE,
  WRITE_LOOSENING_LINE,
  WRITE_STRUCTURE_FLOOR,
  craftSectionsFor
} from "./prompt-craft.js";

/**
 * 规矩劈成两遍（2026-12-04 ①）：同一批规矩不再同时念给「写」和「改」。
 *
 * 【按语句类型分，不按七段砍一半】方法留在写那一遍，禁令与上限搬到改那一遍；
 * 词表与一行闸线例外，必须留在写档——`aiFlavorGate` 真会拦，主笔不知道线在哪就会写完被拦。
 * 这里钉六件事：三档吃到什么、引用不许跨档悬空、档案表驱动而非 id 判断、真装配、
 * 闸线五条都在、七段在 revise 档一条不丢（搬家不是删减）。
 */
const SEVEN: Record<string, string> = {
  文风硬约束: AI_FLAVOR_INSTRUCTION,
  结构级去味: DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
  细腻度要求: QUALITY_INSTRUCTION,
  叙事手法要求: NARRATIVE_CRAFT_INSTRUCTION,
  人性化创作: HUMAN_CRAFT_INSTRUCTION,
  对话写法要求: HUMAN_DIALOGUE_INSTRUCTION,
  用笔处置: DETAIL_AND_BEAT_INSTRUCTION
};
const METHOD_SECTIONS = [
  AI_FLAVOR_INSTRUCTION,
  QUALITY_INSTRUCTION,
  NARRATIVE_CRAFT_INSTRUCTION,
  HUMAN_CRAFT_INSTRUCTION,
  HUMAN_DIALOGUE_INSTRUCTION
];
const TIERS = ["none", "write", "revise"] as const;

function promptFor(profileId: string): string {
  return defaultPromptFor({
    title: "雾港",
    stageName: "正文",
    chapter: { relPath: "chapters/01-开局.md", kind: "chapter", title: "开局" } as DocRef,
    permissionLabel: "全开",
    workModeLabel: "直接动手",
    profile: findProfile(profileId)!,
    context: { items: [], chars: 0, approxTokens: 0 },
    webSearchEnabled: false
  });
}

describe("三档写作规矩 · 分档真身", () => {
  it("none 一段都不给：世界 / 总编 / 角色不写正文", () => {
    expect(craftSectionsFor("none")).toEqual([]);
  });

  it("write 只给方法与闸线，不含结构级去味与用笔处置", () => {
    const sections = craftSectionsFor("write");
    expect(sections).toEqual([
      WRITE_CRAFT_LEAD,
      AI_FLAVOR_INSTRUCTION,
      WRITE_GATE_LINE,
      WRITE_STRUCTURE_FLOOR,
      WRITE_LOOSENING_LINE,
      QUALITY_INSTRUCTION,
      NARRATIVE_CRAFT_INSTRUCTION,
      HUMAN_CRAFT_INSTRUCTION,
      HUMAN_DIALOGUE_INSTRUCTION,
      WRITE_ENDING_FLOOR
    ]);
    expect(sections).not.toContain(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION);
    expect(sections).not.toContain(DETAIL_AND_BEAT_INSTRUCTION);
    expect(sections).not.toContain(REVISION_CRAFT_LEAD);
  });

  it("revise 七段齐全，且带改稿前言不带写档前言", () => {
    const sections = craftSectionsFor("revise");
    expect(sections).toEqual([
      REVISION_CRAFT_LEAD,
      AI_FLAVOR_INSTRUCTION,
      DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
      QUALITY_INSTRUCTION,
      NARRATIVE_CRAFT_INSTRUCTION,
      HUMAN_CRAFT_INSTRUCTION,
      HUMAN_DIALOGUE_INSTRUCTION,
      DETAIL_AND_BEAT_INSTRUCTION
    ]);
    expect(sections).not.toContain(WRITE_CRAFT_LEAD);
    expect(sections).not.toContain(WRITE_GATE_LINE);
    expect(sections).not.toContain(WRITE_STRUCTURE_FLOOR);
    expect(sections).not.toContain(WRITE_LOOSENING_LINE);
    expect(sections).not.toContain(WRITE_ENDING_FLOOR);
  });
});

/**
 * 本单最重要的一条：七段里的「见『X』第 N 条」是交叉引用，挪段最容易把它挪断。
 * 断了的引用屏上看不出来——模型读到「见某处第 3 条」回头找不到，只好自己编一套。
 * 三档各扫一遍：凡出现的引用，目标段必须在**同一个档**里，且真有那一条。
 */
describe("三档写作规矩 · 悬空引用守卫", () => {
  const REF = /「([^」]+)」第 (\d+) 条/g;

  it("守卫自己不许空转：write 与 revise 档里都有编号引用", () => {
    for (const tier of ["write", "revise"] as const) {
      const count = craftSectionsFor(tier).join("\n").match(REF)?.length ?? 0;
      expect(count, `${tier} 档一条引用都没扫到`).toBeGreaterThan(0);
    }
  });

  it("每一处引用的目标段在同一档里，且条号真存在", () => {
    for (const tier of TIERS) {
      const sections = craftSectionsFor(tier);
      for (const match of sections.join("\n").matchAll(REF)) {
        const name = match[1]!;
        const n = Number(match[2]!);
        const target = SEVEN[name];
        expect(target, `${tier} 档引用了不存在的段「${name}」`).toBeDefined();
        expect(sections, `${tier} 档里没有目标段「${name}」`).toContain(target);
        expect(new RegExp(`^${n}\\. `, "m").test(target!), `${name} 里没有第 ${n} 条`).toBe(true);
      }
    }
  });
});

describe("三档写作规矩 · 档案表驱动", () => {
  const EXPECTED: Record<string, "none" | "write" | "revise"> = {
    world: "none",
    "chief-editor": "none",
    character: "none",
    "lead-writer": "write",
    continuer: "write",
    reviewer: "revise"
  };

  it("六枚档案逐一填档，必填无默认", () => {
    expect(AGENT_PROFILES.map((p) => p.id)).toEqual(Object.keys(EXPECTED));
    for (const profile of AGENT_PROFILES) {
      expect(profile.craftTier, `${profile.id} 漏填 craftTier`).toBe(EXPECTED[profile.id]);
    }
  });

  it('两份源码都不出现 id === "reviewer" 这类字符串判断', () => {
    for (const rel of ["./prompt-assembly.ts", "./prompt-craft.ts"]) {
      const src = readFileSync(new URL(rel, import.meta.url), "utf8");
      expect(src, `${rel} 里出现了按 id 硬判档`).not.toMatch(
        /\bid\s*===?\s*["'](?:reviewer|lead-writer|world|character|continuer|chief-editor)["']/
      );
      expect(src, `${rel} 里出现了按 id 硬判档`).not.toMatch(
        /["'](?:reviewer|lead-writer|world|character|continuer|chief-editor)["']\s*===?\s*\w+\.id/
      );
    }
  });
});

describe("三档写作规矩 · 真装配", () => {
  it("world 七段与两枚前言都不出现；对话口径与工具说明仍在", () => {
    const text = promptFor("world");
    for (const section of Object.values(SEVEN)) expect(text).not.toContain(section);
    expect(text).not.toContain(WRITE_CRAFT_LEAD);
    expect(text).not.toContain(REVISION_CRAFT_LEAD);
    expect(text).not.toContain(WRITE_LOOSENING_LINE);
    expect(text).toContain("对话回复口径");
    expect(text).toContain("write_doc");
  });

  it("lead-writer 拿到方法段与闸线，不拿结构清单与用笔处置", () => {
    const text = promptFor("lead-writer");
    expect(text.split(WRITE_CRAFT_LEAD).length - 1).toBe(1);
    expect(text).toContain(WRITE_GATE_LINE);
    expect(text).toContain(WRITE_STRUCTURE_FLOOR);
    expect(text).toContain(WRITE_LOOSENING_LINE);
    expect(text).toContain(WRITE_ENDING_FLOOR);
    for (const section of METHOD_SECTIONS) expect(text).toContain(section);
    expect(text).not.toContain(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION);
    expect(text).not.toContain(DETAIL_AND_BEAT_INSTRUCTION);
    expect(text).not.toContain(REVISION_CRAFT_LEAD);
    expect(text).toContain("对话回复口径");
    expect(text).toContain("write_doc");
  });

  it("reviewer 七段齐全且改稿前言恰好一次，不带写档前言与闸线", () => {
    const text = promptFor("reviewer");
    for (const section of Object.values(SEVEN)) expect(text).toContain(section);
    expect(text.split(REVISION_CRAFT_LEAD).length - 1).toBe(1);
    expect(text).not.toContain(WRITE_CRAFT_LEAD);
    expect(text).not.toContain(WRITE_GATE_LINE);
    expect(text).not.toContain(WRITE_STRUCTURE_FLOOR);
    expect(text).not.toContain(WRITE_LOOSENING_LINE);
    expect(text).toContain("对话回复口径");
    expect(text).toContain("write_doc");
  });
});

describe("三档写作规矩 · 写档例外", () => {
  it("闸线一行写全五条上限：破折号 / 明喻 / 贴引号「说」/ 复读句 / 升华对偶", () => {
    // 2026-12-05：补第五条——退稿闸会拦「不是A，是B」对偶，写档原先没写这条上限。
    for (const keyword of ["破折号", "明喻", "说", "复读", "升华对偶"]) {
      expect(WRITE_GATE_LINE, `闸线漏了「${keyword}」`).toContain(keyword);
    }
    expect((WRITE_GATE_LINE.match(/\d+/g) ?? []).length).toBeGreaterThanOrEqual(5);
    expect(WRITE_GATE_LINE).toContain("不用边写边数");
    expect(WRITE_GATE_LINE).toContain("写完扫一眼");
    // 只给数字，不搬解释与例句——多一行解释，模型就多一处可对照的清单。
    expect(WRITE_GATE_LINE.length).toBeLessThan(160);
  });

  it("章末四禁只回流一句：总结 / 升华 / 哲理 / 伏笔预告", () => {
    for (const keyword of ["总结", "升华", "哲理", "伏笔"]) {
      expect(WRITE_ENDING_FLOOR).toContain(keyword);
    }
    expect(WRITE_ENDING_FLOOR).toContain("别回头解释它");
    expect(WRITE_ENDING_FLOOR.length).toBeLessThan(70);
  });

  it("写档结构底线压住四样不进闸、却最像模板的句式", () => {
    for (const keyword of ["否定排比", "抽象名词当主语", "引号", "反差", "比喻"]) {
      expect(WRITE_STRUCTURE_FLOOR, `结构底线漏了「${keyword}」`).toContain(keyword);
    }
    // 只压一行：写档已经有词表与正向方法，结构清单整段仍归改稿档。
    expect(WRITE_STRUCTURE_FLOOR).toContain("别紧跟一句解释");
    expect(WRITE_STRUCTURE_FLOOR.length).toBeLessThan(140);
  });

  it("写档补一行留白许可：给「可以不写什么」，不与邻居重复", () => {
    // 2026-12-05：写档此前只有禁令与方法，没有一句「可以不写什么」。
    // 机器稿最像机器的地方是「什么都交代」——三个许可各管一处，邻居都管不着。
    expect(WRITE_LOOSENING_LINE).toContain("留白许可");
    // ① 场次动机要立得住，单个动作不必交代来由（人性化创作第 1 条只管场次）。
    expect(WRITE_LOOSENING_LINE).toContain("动机要立得住");
    expect(WRITE_LOOSENING_LINE).toContain("单个动作不必都交代来由");
    // ② 段末别点破（章末四禁只管章尾那一拍）。
    expect(WRITE_LOOSENING_LINE).toContain("段末别替读者收一下");
    expect(WRITE_LOOSENING_LINE).toContain("别把这段的意味点破");
    // ③ 换场别靠过渡词硬接（叙事手法第 4 条只管切过去要有过渡锚）。
    expect(WRITE_LOOSENING_LINE).toContain("过渡词");
    // 与闸线、结构底线同一把尺：一行说完，不许长成一段清单。
    expect(WRITE_LOOSENING_LINE.length).toBeLessThan(120);
  });

  it("写档前言给出写完自检的三个落点：开头第一句 / 最长的一段 / 章末最后一拍", () => {
    expect(WRITE_CRAFT_LEAD).toContain("开头第一句");
    expect(WRITE_CRAFT_LEAD).toContain("最长的一段");
    expect(WRITE_CRAFT_LEAD).toContain("章末最后一拍");
    // 只扫三处，不许又变成逐段过一遍。
    expect(WRITE_CRAFT_LEAD).toContain("挑最刺眼的一两处");
  });

  it("写档前言先管怎么落笔：别给每段派功能再填字", () => {
    // 2026-12-05：用户要「不要用 AI 的方法写作」——先派功能再填字是那套方法的根。
    expect(WRITE_CRAFT_LEAD).toContain("别先给每段派功能再填字");
    expect(WRITE_CRAFT_LEAD).toContain("跟着人物此刻注意到的东西");
  });

  it("写档前言给作者立场与粗糙许可：思想不靠清单，顺滑不是目标", () => {
    // 2026-12-05：七段全是手法，没有一处说「这一章你到底想说什么」。
    expect(WRITE_CRAFT_LEAD).toContain("真正想说的一件事");
    expect(WRITE_CRAFT_LEAD).toContain("别在文里说出来");
    expect(WRITE_CRAFT_LEAD).toContain("允许粗糙");
    expect(WRITE_CRAFT_LEAD).toContain("都比通篇顺滑更像人写的");
  });

  it("改稿前言把方向钉在「更像这个人写的」，不是更整齐", () => {
    // 2026-12-05：改顺、修匀、接平，都是改稿时最顺手、也最像机器的三件事。
    expect(REVISION_CRAFT_LEAD).toContain("更像这个人写的，不是更整齐");
    expect(REVISION_CRAFT_LEAD).toContain("把口语改顺");
    expect(REVISION_CRAFT_LEAD).toContain("往机器那边改");
  });

  it("改稿前言给固定优先级：先硬伤、再场次、最后文采", () => {
    expect(REVISION_CRAFT_LEAD).toContain("先补逻辑与视角的硬伤");
    expect(REVISION_CRAFT_LEAD).toContain("再看场次有没有事发生");
    expect(REVISION_CRAFT_LEAD).toContain("最后才动文采");
  });
});

describe("三档写作规矩 · 搬家不是删减", () => {
  it("七段常量在 revise 档里逐字全出现", () => {
    const revise = craftSectionsFor("revise").join("\n");
    for (const [name, text] of Object.entries(SEVEN)) {
      expect(revise, `revise 档漏了「${name}」`).toContain(text);
    }
  });
});

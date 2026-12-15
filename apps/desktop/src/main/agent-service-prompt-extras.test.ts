import { describe, expect, it } from "vitest";
import { findProfile, type DocRef } from "@mochen/contracts";
import { defaultPromptFor } from "./prompt-assembly.js";

/**
 * 章级任务单与作者范文的装配（2026-12-05）。
 * 从 agent-service-prompt.test.ts 拆出：那一份已贴 800 行预算，这一族又是独立的一层
 * （只验「写档吃到、非写档不吃、匹配不上不加」），单独成文件更好读。
 */
const CHAPTER: DocRef = { relPath: "chapters/01-开局.md", kind: "chapter", title: "开局" };
const OUTLINE = "## 第一章 开局\n- 视角：林晚\n- 目标：她必须上船\n- 钩子：舱里有人叫她";
const context = {
  items: [
    {
      kind: "outline" as const,
      relPath: "outline/第一卷.md",
      title: "第一卷",
      text: OUTLINE,
      chars: OUTLINE.length,
      active: false
    }
  ],
  chars: OUTLINE.length,
  approxTokens: OUTLINE.length
};
const base = {
  title: "深渊之下",
  stageName: "正文",
  chapter: { ...CHAPTER, title: "第一章 开局" },
  permissionLabel: "全开",
  workModeLabel: "直接动手",
  context,
  webSearchEnabled: false
};

describe("defaultPromptFor · 章级任务单与作者范文", () => {
  it("写档：当前章匹配上卷纲 ⇒ 任务单进提示；范文按段进提示", () => {
    const text = defaultPromptFor({
      ...base,
      profile: findProfile("lead-writer")!,
      styleSamples: [
        {
          id: "s1",
          kind: "narration",
          text: "雨落在瓦上，一层一层压下来。",
          sourceRelPath: "chapters/02.md",
          createdAt: "2026-12-05"
        }
      ]
    });
    expect(text).toContain("本章任务单");
    expect(text).toContain("目标：她必须上船");
    expect(text).toContain("作者亲手挑的范文");
    expect(text).toContain("雨落在瓦上");
  });

  it("非写档（世界观）不吃任务单与范文；匹配不上当前章也不加任务单", () => {
    const world = defaultPromptFor({
      ...base,
      profile: findProfile("world")!,
      styleSamples: [
        {
          id: "s1",
          kind: "narration",
          text: "雨落在瓦上。",
          sourceRelPath: "chapters/02.md",
          createdAt: "2026-12-05"
        }
      ]
    });
    expect(world).not.toContain("本章任务单");
    expect(world).not.toContain("作者亲手挑的范文");
    const mismatched = defaultPromptFor({
      ...base,
      chapter: { ...CHAPTER, title: "第三章 无名" },
      profile: findProfile("lead-writer")!
    });
    expect(mismatched).not.toContain("本章任务单");
  });

  it("上下文没带大纲时，用盘上补读的兜底大纲生成任务单", () => {
    const text = defaultPromptFor({
      ...base,
      context: { items: [], chars: 0, approxTokens: 0 },
      outlineTexts: [OUTLINE],
      profile: findProfile("lead-writer")!
    });
    expect(text).toContain("本章任务单");
    expect(text).toContain("目标：她必须上船");
  });
});

/**
 * 写后精修（2026-12-05）：审稿档拿到整章后只动三处，走既有 propose_patch。
 * 这里只验「谁吃得到」——三处怎么算、指令写成什么样，住在 prompt-polish.test.ts。
 */
const DRAFT_BODY = [
  "雨下了三天，码头上的缆绳都泡胀了。码头尽头的灯还亮着，照出一层细密的雨丝。林晚把箱子放下，先去看船。",
  "船老大蹲在跳板边上抽烟，烟头一亮一暗，眼睛却一直盯着她手里的箱子。她问什么时候能走，他说等潮。她不信，又问了一遍，他还是说等潮，顺手把烟头按在船帮上，站起来，拍了拍裤腿上的灰。她注意到他脚边有一只没系好的缆结，绳头泡在水里，一荡一荡地碰着船帮。她把箱子往身后挪了半步，没让他看见箱角上那道新划痕。",
  "她没再问，转身往舱里走。"
].join("\n");

function contextWithChapter(text: string) {
  return {
    items: [
      {
        kind: "chapter" as const,
        relPath: "chapters/01-开局.md",
        title: "开局",
        text,
        chars: text.length,
        active: true
      }
    ],
    chars: text.length,
    approxTokens: text.length
  };
}

describe("defaultPromptFor · 写后精修只给审稿档", () => {
  it("审稿档：当前章够长时摆出三处落点与 propose_patch", () => {
    const text = defaultPromptFor({
      ...base,
      context: contextWithChapter(DRAFT_BODY),
      profile: findProfile("reviewer")!
    });
    expect(text).toContain("写后精修");
    expect(text).toContain("开头第一句");
    expect(text).toContain("最长的一段");
    expect(text).toContain("章末最后一拍");
    expect(text).toContain("propose_patch");
  });

  it("写档不吃三处精修：那是审稿那一遍的事", () => {
    const text = defaultPromptFor({
      ...base,
      context: contextWithChapter(DRAFT_BODY),
      profile: findProfile("lead-writer")!
    });
    expect(text).not.toContain("写后精修");
  });

  it("当前章太短不摆：退回普通审稿，不制造不存在的落点", () => {
    const text = defaultPromptFor({
      ...base,
      context: contextWithChapter("雨下了三天。\n她走了。"),
      profile: findProfile("reviewer")!
    });
    expect(text).not.toContain("写后精修");
  });
});

import { describe, expect, it } from "vitest";
import {
  AGENT_EVENT_TYPES,
  AGENT_PROFILES,
  AGENT_TOOL_NAMES,
  BIBLE_PROPOSAL_TYPES,
  BIBLE_PROPOSAL_TYPE_LABELS,
  agentEventSchema,
  bibleProposalSchema,
  isWriteTool,
  normalizeBibleEntries
} from "../src/index.js";

const proposal = {
  id: "p1",
  threadKey: "chapters/01.md",
  turnId: "t1",
  type: "character" as const,
  title: "阿雾",
  content: "雾里的摆渡人。",
  why: "第七章要用她。",
  createdAt: "2026-11-20T08:00:00.000Z"
};

/** 落库那一条的最小形状（与 bible-shape 用例同一份口径）。 */
const BASE_ENTRY = {
  id: "b2",
  type: "character",
  title: "对权力的看法",
  content: "谁都在抢那把椅子，我只想写抢椅子的人怎么变成椅子。",
  createdAt: 3,
  updatedAt: 9
};

describe("设定提案（2026-11-20 propose_bible）", () => {
  it("四类各有中文标签，类型名与设定库同一份", () => {
    expect([...BIBLE_PROPOSAL_TYPES]).toEqual(["character", "location", "timeline", "stance"]);
    for (const type of BIBLE_PROPOSAL_TYPES) {
      expect(BIBLE_PROPOSAL_TYPE_LABELS[type]).not.toBe("");
    }
  });

  it("作者立场走同一条提案通道：能过 schema，批准后落成 stance 条目", () => {
    // 2026-12-05：整本书站在哪一边要能留下来。提案能提、事件能带，落库类型与设定库一致。
    const stance = { ...proposal, type: "stance" as const, title: "对权力的看法" };
    expect(bibleProposalSchema.safeParse(stance).success).toBe(true);
    expect(BIBLE_PROPOSAL_TYPE_LABELS.stance).toBe("作者立场");
    expect(
      agentEventSchema.safeParse({
        id: "e3",
        ts: "2026-11-20T08:00:00.000Z",
        turnId: "t1",
        type: "bible-written",
        proposalId: "p2",
        entryId: "b2",
        title: "对权力的看法",
        entryType: "stance"
      }).success
    ).toBe(true);
    expect(
      normalizeBibleEntries([{ ...BASE_ENTRY, type: "stance", title: "对权力的看法" }])
    ).toEqual([expect.objectContaining({ type: "stance", title: "对权力的看法" })]);
  });

  it("propose_bible 已在工具名册里，但不算「写」工具（它走另一条审批通路）", () => {
    expect((AGENT_TOOL_NAMES as readonly string[]).includes("propose_bible")).toBe(true);
    expect(isWriteTool("propose_bible")).toBe(false);
  });

  it("六档案都能提设定（只读的审稿档案也要能），没有哪一枚被漏掉", () => {
    for (const profile of AGENT_PROFILES) {
      expect(profile.tools.includes("propose_bible")).toBe(true);
    }
  });

  it("bible-proposal / bible-written 是白名单里的事件，形状过得了 schema", () => {
    expect((AGENT_EVENT_TYPES as readonly string[]).includes("bible-proposal")).toBe(true);
    expect((AGENT_EVENT_TYPES as readonly string[]).includes("bible-written")).toBe(true);
    expect(bibleProposalSchema.safeParse(proposal).success).toBe(true);
    expect(
      agentEventSchema.safeParse({
        id: "e1",
        ts: "2026-11-20T08:00:00.000Z",
        turnId: "t1",
        type: "bible-proposal",
        proposal
      }).success
    ).toBe(true);
    expect(
      agentEventSchema.safeParse({
        id: "e2",
        ts: "2026-11-20T08:00:00.000Z",
        turnId: "t1",
        type: "bible-written",
        proposalId: "p1",
        entryId: "b1",
        title: "阿雾",
        entryType: "character"
      }).success
    ).toBe(true);
  });

  it("类型不在四类里、标题或理由为空都过不了 schema", () => {
    expect(bibleProposalSchema.safeParse({ ...proposal, type: "item" }).success).toBe(false);
    expect(bibleProposalSchema.safeParse({ ...proposal, title: "" }).success).toBe(false);
    expect(bibleProposalSchema.safeParse({ ...proposal, why: "" }).success).toBe(false);
  });

  it("人物语言指纹两格可带可不带：老提案照旧过，带上就原样落成条目那两格", () => {
    // 2026-12-05：模型自己建的人物此前没有地方记「他怎么说话」，下一章就写成另一个人。
    const fingerprinted = {
      ...proposal,
      voice: "句子短，爱用「行」「再说」；急起来会打断人",
      taboo: "绝不会说「对不起」"
    };
    expect(bibleProposalSchema.safeParse(proposal).success).toBe(true);
    expect(bibleProposalSchema.safeParse(fingerprinted).success).toBe(true);
    // 提案事件也带得动（回放与审批卡读的是同一份形状）。
    expect(
      agentEventSchema.safeParse({
        id: "e4",
        ts: "2026-11-20T08:00:00.000Z",
        turnId: "t1",
        type: "bible-proposal",
        proposal: fingerprinted
      }).success
    ).toBe(true);
    // 落库那一条要能被设定库读回（normalizeBibleEntries 认 voice / taboo）。
    expect(
      normalizeBibleEntries([
        { ...BASE_ENTRY, title: "阿雾", voice: fingerprinted.voice, taboo: fingerprinted.taboo }
      ])
    ).toEqual([
      expect.objectContaining({ voice: fingerprinted.voice, taboo: fingerprinted.taboo })
    ]);
  });
});

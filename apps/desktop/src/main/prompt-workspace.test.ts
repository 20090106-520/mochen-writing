import { describe, expect, it } from "vitest";
import { defaultProfile, type DocRef } from "@mochen/contracts";
import { defaultPromptFor } from "./prompt-assembly.js";

/** 创作空间主智能体提示词接进 prompt 拼装的边界（2026-12-17，从 agent-service-prompt.test 拆出以守 800 行）。 */
const CHAPTER: DocRef = { relPath: "chapters/01-开局.md", kind: "chapter", title: "开局" };
const NO_CONTEXT = { items: [], chars: 0, approxTokens: 0 };
const base = {
  title: "深渊之下",
  stageName: "正文",
  chapter: CHAPTER,
  permissionLabel: "全开",
  workModeLabel: "直接动手",
  profile: defaultProfile(),
  context: NO_CONTEXT,
  webSearchEnabled: false
};

describe("defaultPromptFor · 创作空间主智能体提示词（2026-12-17）", () => {
  it("传了 workspacePrompt ⇒ 取代内置档案人设，只摆一份「你是谁」", () => {
    const custom = "你是用户自定义的短篇主创，只听这一份人设。";
    const text = defaultPromptFor({ ...base, workspacePrompt: custom });
    expect(text).toContain(custom);
    // 内置档案人设那句不再出现（避免两份人设打架）。
    expect(text).not.toContain(base.profile.prompt);
  });

  it("没传 / 空白 ⇒ 退回内置档案人设，与升级前逐字一致", () => {
    const plain = defaultPromptFor(base);
    expect(plain).toContain(base.profile.prompt);
    const blank = defaultPromptFor({ ...base, workspacePrompt: "   \n " });
    expect(blank).toContain(base.profile.prompt);
    expect(blank).toBe(plain);
  });

  it("自定义人设只换人设：工具边界 / 写盘 / 对象寻址那些段照常追加", () => {
    const text = defaultPromptFor({ ...base, workspacePrompt: "自定义人设" });
    expect(text).toContain("propose_patch");
    expect(text).toContain("write_doc");
    expect(text).toContain("权限档：全开");
  });
});

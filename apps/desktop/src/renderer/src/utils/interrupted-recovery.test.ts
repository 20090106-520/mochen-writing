/**
 * 打断后那一截正文的去处（2026-12-18）。
 *
 * 判据只有这一份：哪条消息算「写了一半被打断」（interruptedDraftOf），
 * 以及两枚恢复动作各自填什么字（recoveryTextOf）。
 */
import { describe, expect, it } from "vitest";
import {
  CONTINUE_WRITE_PROMPT,
  INTERRUPTED_RECOVERY_ACTIONS,
  interruptedDraftOf,
  recoveryTextOf
} from "./interrupted-recovery";

describe("interruptedDraftOf · 哪条算写了一半被打断的正文", () => {
  it("被打断的助手消息正文 ⇒ 原样交回（首尾空白不动，作者要的就是原稿）", () => {
    const text = "\n  夜把半张海图摊在湿木上。";
    expect(interruptedDraftOf({ kind: "message", interrupted: true, text })).toBe(text);
  });

  it("正常写完的助手消息不算", () => {
    expect(interruptedDraftOf({ kind: "message", interrupted: false, text: "写完了" })).toBeNull();
  });

  it("空正文 / 只有空白不算（没有可放进输入框的东西）", () => {
    expect(interruptedDraftOf({ kind: "message", interrupted: true, text: "" })).toBeNull();
    expect(interruptedDraftOf({ kind: "message", interrupted: true, text: "  \n\t " })).toBeNull();
  });

  it("别的块（思考 / 用户 / 时长行）都不算", () => {
    expect(
      interruptedDraftOf({ kind: "thinking", interrupted: true, text: "想了一半" })
    ).toBeNull();
    expect(interruptedDraftOf({ kind: "user", text: "自己写的话" })).toBeNull();
    expect(interruptedDraftOf({ kind: "elapsed" })).toBeNull();
  });
});

describe("恢复动作清单", () => {
  it("两枚动作：存为草稿、接着写", () => {
    expect(INTERRUPTED_RECOVERY_ACTIONS.map((action) => action.id)).toEqual([
      "keep-draft",
      "continue-write"
    ]);
    expect(INTERRUPTED_RECOVERY_ACTIONS.map((action) => action.label)).toEqual([
      "存为草稿",
      "接着写"
    ]);
    for (const action of INTERRUPTED_RECOVERY_ACTIONS) {
      expect(action.title.trim(), `${action.id} 缺悬停说明`).not.toBe("");
    }
  });

  it("存为草稿 ⇒ 原样那段正文；接着写 ⇒ 固定的续写指令（不重复贴原文）", () => {
    const draft = "夜把半张海图摊在湿木上，";
    expect(recoveryTextOf("keep-draft", draft)).toBe(draft);
    expect(recoveryTextOf("continue-write", draft)).toBe(CONTINUE_WRITE_PROMPT);
    expect(CONTINUE_WRITE_PROMPT.trim()).not.toBe("");
    expect(CONTINUE_WRITE_PROMPT).not.toContain(draft);
  });
});

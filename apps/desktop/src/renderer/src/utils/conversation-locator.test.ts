import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@mochen/contracts";
import { conversationLocatorEntries } from "./conversation-locator";

function items(list: Array<{ [key: string]: unknown }>) {
  return list as unknown as AgentEvent[];
}

describe("长对话定位：每轮一条，轮次与卡头同一份", () => {
  it("按用户原话折叠成「第 N 轮 · 那句话」，不带助手消息", () => {
    const entries = conversationLocatorEntries(
      items([
        { type: "user-message", id: "u1", turnId: "t1", text: "第一句" },
        { type: "message", id: "m1", turnId: "t1", text: "助手回复" },
        { type: "user-message", id: "u2", turnId: "t2", text: "第二句" }
      ])
    );
    expect(entries).toEqual([
      { id: "u1", turnId: "t1", label: "第 1 轮 · 第一句" },
      { id: "u2", turnId: "t2", label: "第 2 轮 · 第二句" }
    ]);
  });

  it("同一轮出现两条用户消息只留第一条；空正文仍是「第 N 轮」而不是空标签", () => {
    const entries = conversationLocatorEntries(
      items([
        { type: "user-message", id: "u1", turnId: "t1", text: "   " },
        { type: "user-message", id: "u2", turnId: "t1", text: "重复的那条" }
      ])
    );
    expect(entries).toEqual([{ id: "u1", turnId: "t1", label: "第 1 轮" }]);
  });
});

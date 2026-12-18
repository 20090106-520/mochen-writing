/**
 * 每一轮处理耗时的判据单测。
 *
 * 最容易错的两支：① 把正在处理、还没落 message 的轮也算进来（会和 ThinkingWindow 的
 * 实时态同时出现）；② 多轮对话里把 A 轮的起点配到 B 轮的终点。下面各自钉住。
 */
import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@mochen/contracts";
import { buildTurnElapsed, turnElapsedLabel } from "./turn-elapsed";

function event(
  type: string,
  turnId: string,
  ts: string,
  extra: Record<string, unknown> = {}
): AgentEvent {
  return {
    id: `${type}-${turnId}`,
    ts,
    turnId,
    type,
    ...extra
  } as unknown as AgentEvent;
}

const T0 = "2026-12-17T13:14:00.000Z";
const at = (seconds: number): string => new Date(Date.parse(T0) + seconds * 1000).toISOString();
const user = (turnId: string, ts = T0) => event("user-message", turnId, ts, { text: "q" });
const message = (turnId: string, ts: string) =>
  event("message", turnId, ts, { text: "a", interrupted: false });

describe("turnElapsedLabel", () => {
  it("一秒起算、不到一分用秒", () => {
    expect(turnElapsedLabel(0)).toBe("已处理 1秒");
    expect(turnElapsedLabel(2)).toBe("已处理 2秒");
    expect(turnElapsedLabel(59)).toBe("已处理 59秒");
  });

  it("整分不画 0 秒、零头才画", () => {
    expect(turnElapsedLabel(60)).toBe("已处理 1分");
    expect(turnElapsedLabel(65)).toBe("已处理 1分5秒");
  });
});

describe("buildTurnElapsed", () => {
  it("一轮 user→message 的差就是耗时，按 user 事件 id 索引", () => {
    const items = [user("t1"), message("t1", at(2))];
    expect(buildTurnElapsed(items)["user-message-t1"]).toEqual({ seconds: 2, label: "已处理 2秒" });
  });

  it(" reasoning / 工具卡不改变终点：耗时以 message 落盘那一刻为准", () => {
    const items = [
      user("t1"),
      event("reasoning", "t1", at(1), { text: "想", interrupted: false }),
      event("tool-call", "t1", at(2), { tool: "read_doc", ok: true, args: {}, resultText: "" }),
      message("t1", at(5))
    ];
    expect(buildTurnElapsed(items)["user-message-t1"]?.seconds).toBe(5);
  });

  it("没产出 message 的轮不画：正在处理 / 被打断交给别处", () => {
    const items = [user("t1"), event("reasoning", "t1", at(3), { text: "想", interrupted: false })];
    expect(buildTurnElapsed(items)["user-message-t1"]).toBeUndefined();
  });

  it("多轮各算各的：A 轮起点不配 B 轮终点", () => {
    const items = [
      user("t1", T0),
      message("t1", at(2)),
      user("t2", at(100)),
      message("t2", at(107))
    ];
    const table = buildTurnElapsed(items);
    expect(table["user-message-t1"]?.seconds).toBe(2);
    expect(table["user-message-t2"]?.seconds).toBe(7);
  });

  it("畸形 ts 不产生 NaN 秒数", () => {
    const items = [user("t1", "not-a-time"), message("t1", at(2))];
    expect(buildTurnElapsed(items)["user-message-t1"]).toBeUndefined();
  });

  it("无原型表：id 撞上 toString 也不会读到继承成员", () => {
    const poisoned = event("user-message", "t1", T0, { text: "q" });
    poisoned.id = "toString";
    const items = [poisoned, message("t1", at(2))];
    const value = buildTurnElapsed(items)["toString"];
    expect(value).toEqual({ seconds: 2, label: "已处理 2秒" });
  });
});

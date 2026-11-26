import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentEvent, SessionMeta } from "@mochen/contracts";
import {
  SESSION_ARCHIVE_DIR,
  appendAgentEvent,
  createSession,
  listSessions,
  readSession
} from "../src/rollout.js";

/**
 * 会话文件的就地修剪（2026-11-26）。
 *
 * 每条都断言盘上剩了什么：首行还是不是 meta、最后一条在不在、归档里有没有原件。
 * 只断言返回值的用例在「收缩把尾部也切了」时照样绿，而那种错正是这一层最贵的一种。
 */

let root = "";
const meta: SessionMeta = {
  type: "session-meta",
  sessionId: "s-compact",
  docRelPath: "chapters/01-长跑.md",
  stageId: "draft",
  model: "test-model",
  startedAt: "2026-11-26T00:00:00.000Z"
};

function textOf(index: number): string {
  return `第 ${index} 条：${"正".repeat(130)}`;
}

function eventOf(index: number): AgentEvent {
  return {
    id: `e-${index}`,
    ts: "2026-11-26T00:00:01.000Z",
    turnId: `t-${index}`,
    type: "user-message",
    // 每条 ~400 字节：几次 append 就能越过测试里的小上限。
    text: textOf(index)
  };
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-compact-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("appendAgentEvent 的体积修剪", () => {
  it("越过上限：就地收缩到上限以下，首行 meta 还在，最后一条一条不丢", async () => {
    const rel = await createSession(root, meta);
    const total = 40;
    for (let i = 1; i <= total; i += 1) {
      await appendAgentEvent(root, rel, eventOf(i), {
        maxBytes: 4_000,
        keepBytes: 1_200,
        keepMinEvents: 5,
        now: () => new Date("2026-11-26T01:00:00.000Z")
      });
    }

    const abs = path.join(root, ...rel.split("/"));
    const raw = await readFile(abs, "utf8");
    expect(Buffer.byteLength(raw, "utf8")).toBeLessThanOrEqual(4_000);
    const stored = await readSession(root, rel);
    expect(stored.meta.sessionId).toBe("s-compact");
    expect(stored.meta.prunedEvents).toBeGreaterThan(0);
    expect(stored.meta.archiveRelPath?.startsWith(`${SESSION_ARCHIVE_DIR}/`)).toBe(true);
    expect(stored.events.length).toBeLessThan(total);
    // 尾部必须完整：最后一条就是刚写进去的那条，不是被切掉半截的文本
    expect(stored.events.at(-1)).toMatchObject({ id: `e-${total}`, text: textOf(total) });
    expect(stored.droppedLines).toEqual([]);
  });

  it("归档里有原件，且归档不在会话面板里冒充一条新会话", async () => {
    const rel = await createSession(root, meta);
    for (let i = 1; i <= 30; i += 1) {
      await appendAgentEvent(root, rel, eventOf(i), {
        maxBytes: 4_000,
        keepBytes: 1_200,
        keepMinEvents: 5
      });
    }

    const stored = await readSession(root, rel);
    const archiveRel = stored.meta.archiveRelPath ?? "";
    expect(archiveRel).not.toBe("");
    const archiveRaw = await readFile(path.join(root, ...archiveRel.split("/")), "utf8");
    // 归档是收缩那一刻的整份原文：首行是 meta、后面是事件
    expect(archiveRaw.startsWith('{"type":"session-meta"')).toBe(true);
    expect(archiveRaw.split("\n").filter((line) => line !== "").length).toBeGreaterThan(5);
    // 会话列表只认 .mochen/sessions，归档目录在它之外 ⇒ 仍然只有一条
    expect(await listSessions(root)).toHaveLength(1);
  });

  it("没超上限就一个字节都不动，也不产生归档", async () => {
    const rel = await createSession(root, meta);
    await appendAgentEvent(root, rel, eventOf(1), { maxBytes: 1_000_000 });
    await appendAgentEvent(root, rel, eventOf(2), { maxBytes: 1_000_000 });

    const raw = await readFile(path.join(root, ...rel.split("/")), "utf8");
    expect(raw.split("\n").filter((line) => line !== "")).toHaveLength(3);
    const stored = await readSession(root, rel);
    expect(stored.meta.prunedEvents).toBeUndefined();
    await expect(readdir(path.join(root, ...SESSION_ARCHIVE_DIR.split("/")))).rejects.toThrow();
  });

  it("首行 meta 坏了：宁可让它坏着，也不拿一段正常尾巴盖掉", async () => {
    const rel = await createSession(root, meta);
    const abs = path.join(root, ...rel.split("/"));
    // 手写一份首行坏、体量超限的文件
    const lines = [
      "{ 这不是 meta",
      ...Array.from({ length: 30 }, (_, i) => JSON.stringify(eventOf(i)))
    ];
    await writeFile(abs, `${lines.join("\n")}\n`, "utf8");

    await appendAgentEvent(root, rel, eventOf(99), {
      maxBytes: 200,
      keepBytes: 60,
      keepMinEvents: 1
    });

    const raw = await readFile(abs, "utf8");
    expect(raw.startsWith("{ 这不是 meta")).toBe(true);
    // 没有收缩：31 行旧内容 + 刚 append 的 1 行
    expect(raw.split("\n").filter((line) => line !== "")).toHaveLength(32);
    await expect(readdir(path.join(root, ...SESSION_ARCHIVE_DIR.split("/")))).rejects.toThrow();
  });

  it("收缩后再 append 照常累加（同一份文件、同一个 sessionId）", async () => {
    const rel = await createSession(root, meta);
    for (let i = 1; i <= 12; i += 1) {
      await appendAgentEvent(root, rel, eventOf(i), {
        maxBytes: 1_500,
        keepBytes: 600,
        keepMinEvents: 2
      });
    }
    await appendAgentEvent(root, rel, eventOf(13), {
      maxBytes: 1_500,
      keepBytes: 600,
      keepMinEvents: 2
    });

    const stored = await readSession(root, rel);
    expect(stored.meta.sessionId).toBe("s-compact");
    expect(stored.events.at(-1)).toMatchObject({ id: "e-13" });
  });
});

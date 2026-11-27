import { describe, expect, it } from "vitest";
import type { BibleEntry } from "@mochen/contracts";
import { nameClashesOf, relationIssuesOf, relationRowsOf } from "./relations";
import {
  relationGraphOf,
  RELATION_NODE_LIMIT,
  RELATION_VIEW_H,
  RELATION_VIEW_W
} from "./relation-graph";

function entry(over: Partial<BibleEntry> & Pick<BibleEntry, "id" | "title">): BibleEntry {
  return { type: "character", content: "", createdAt: 0, updatedAt: 0, tags: [], ...over };
}

describe("人物关系：解名字与挑矛盾（2026-11-26）", () => {
  const 林夜 = entry({
    id: "c1",
    title: "林夜",
    aliases: ["夜哥"],
    relations: [
      { targetId: "c2", kind: "ally", known: false, change: "从同船到分道" },
      { targetId: "gone", kind: "rival", known: true }
    ]
  });
  const 苏晚 = entry({
    id: "c2",
    title: "苏晚",
    relations: [{ targetId: "c1", kind: "rival", known: true }]
  });
  const 夜莺 = entry({ id: "c3", title: "夜莺", aliases: ["夜哥"] });
  const all = [林夜, 苏晚, 夜莺];

  it("targetId 解成名字；找不到的对象留 null，图上写成未登记人物", () => {
    const rows = relationRowsOf(林夜, all);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.relation.targetId === "c2")?.target?.title).toBe("苏晚");
    expect(rows.find((row) => row.relation.targetId === "gone")?.target).toBeNull();
    expect(rows.find((row) => row.relation.targetId === "c2")?.label).toBe("盟友");
  });

  it("挑出这张卡上真会打架的地方：对象被删、两边类型不一致、称呼撞车", () => {
    const issues = relationIssuesOf(林夜, all).map((issue) => issue.text);
    expect(issues.some((text) => text.includes("找不到对象"))).toBe(true);
    expect(issues.some((text) => text.includes("盟友") && text.includes("对手"))).toBe(true);
    expect(issues.some((text) => text.includes("「夜哥」"))).toBe(true);
    // 同一段关系只写一次是本仓约定：苏晚没写回不算错，别把这条报出来。
    expect(issues.some((text) => text.includes("没写回"))).toBe(false);
  });

  it("同一目标写两种关系要报；指向自己也要报", () => {
    const 自作多情 = entry({
      id: "c4",
      title: "顾临",
      relations: [
        { targetId: "c2", kind: "ally", known: true },
        { targetId: "c2", kind: "rival", known: true },
        { targetId: "c4", kind: "family", known: true }
      ]
    });
    const issues = relationIssuesOf(自作多情, [自作多情, 苏晚]).map((issue) => issue.text);
    expect(issues.some((text) => text.includes("同时写了 2 种关系"))).toBe(true);
    expect(issues.some((text) => text.includes("指向自己"))).toBe(true);
  });

  it("当前章决定图上那条边：第 1 章起写对手，基础盟友不再抢镜", () => {
    const staged = entry({
      id: "c1",
      title: "林夜",
      relations: [
        {
          targetId: "c2",
          kind: "ally",
          known: true,
          stages: [{ chapter: "chapters/01.md", kind: "rival", known: false, note: "翻脸" }]
        }
      ]
    });
    const graph = relationGraphOf([staged, 苏晚], "c1", {
      active: "chapters/01.md",
      order: ["chapters/01.md", "chapters/02.md"]
    });
    expect(graph.edges[0]).toMatchObject({
      label: "对手",
      known: false,
      change: "翻脸",
      fromLabel: "从第1章起"
    });
    const before = relationGraphOf([staged, 苏晚], "c1", {
      active: "chapters/00.md",
      order: ["chapters/00.md", "chapters/01.md"]
    });
    expect(before.edges[0]).toMatchObject({ label: "盟友", known: true });
  });

  it("有按章变化就不拿基础值比对：第 1 章起已翻脸，对方写对手不是矛盾", () => {
    const staged = entry({
      id: "c1",
      title: "林夜",
      relations: [
        {
          targetId: "c2",
          kind: "ally",
          known: true,
          stages: [{ chapter: "chapters/01.md", kind: "rival", known: false, note: "翻脸" }]
        }
      ]
    });
    const issues = relationIssuesOf(staged, [staged, 苏晚]).map((issue) => issue.text);
    expect(issues.some((text) => text.includes("那边把这段写成"))).toBe(false);
  });

  it("关系行带当前章状态：基础仍记盟友，但第 1 章起已是翻脸的对手", () => {
    const staged = entry({
      id: "c1",
      title: "林夜",
      relations: [
        {
          targetId: "c2",
          kind: "ally",
          known: true,
          change: "从同船到分道",
          stages: [{ chapter: "chapters/01.md", kind: "rival", known: false, note: "翻脸" }]
        }
      ]
    });
    const rows = relationRowsOf(staged, [staged, 苏晚], {
      active: "chapters/01.md",
      order: ["chapters/01.md", "chapters/02.md"]
    });
    expect(rows[0]?.label).toBe("盟友");
    expect(rows[0]?.state).toEqual({
      kind: "rival",
      known: false,
      fromLabel: "从第1章起",
      note: "翻脸"
    });
    expect(relationRowsOf(staged, [staged, 苏晚])[0]?.state).toEqual({
      kind: "ally",
      known: true,
      note: "从同船到分道"
    });
  });

  it("称呼完全相同才算撞车；长名包含短名不算", () => {
    expect(nameClashesOf(林夜, all)).toEqual(["夜哥"]);
    const 林夜寒 = entry({ id: "c5", title: "林夜寒" });
    expect(nameClashesOf(林夜, [...all, 林夜寒])).toEqual(["夜哥"]);
  });
});

describe("关系图摆位：中心图与全 Cast 图（2026-11-26）", () => {
  const 林夜 = entry({
    id: "c1",
    title: "林夜",
    relations: [
      { targetId: "c2", kind: "ally", known: true },
      { targetId: "c3", kind: "rival", known: false }
    ]
  });
  const 苏晚 = entry({ id: "c2", title: "苏晚" });
  const 夜莺 = entry({ id: "c3", title: "夜莺", archived: true });

  it("中心图：焦点在正中，关系对象围一圈；归档对象仍在图上、可标虚线", () => {
    const graph = relationGraphOf([林夜, 苏晚, 夜莺], "c1");
    expect(graph.nodes).toHaveLength(3);
    expect(graph.nodes[0]).toMatchObject({ center: true, title: "林夜" });
    expect(graph.nodes[0]?.x).toBe(RELATION_VIEW_W / 2);
    expect(graph.nodes[0]?.y).toBe(RELATION_VIEW_H / 2 - 5);
    expect(graph.edges).toHaveLength(2);
    expect(graph.edges.find((edge) => edge.to === "c3")).toMatchObject({
      label: "对手",
      known: false,
      arrow: true
    });
    expect(graph.nodes.find((node) => node.key === "c3")?.archived).toBe(true);
  });

  it("超过节点上限：只画前八个，其余记进 hidden（不把图挤成毛线团）", () => {
    const 主角 = entry({
      id: "c1",
      title: "主角",
      relations: Array.from({ length: 10 }, (_, index) => ({
        targetId: `t${index}`,
        kind: "ally" as const,
        known: true
      }))
    });
    const targets = Array.from({ length: 10 }, (_, index) =>
      entry({ id: `t${index}`, title: `人${index}` })
    );
    const graph = relationGraphOf([主角, ...targets], "c1");
    expect(graph.nodes).toHaveLength(1 + RELATION_NODE_LIMIT);
    expect(graph.hidden).toBe(10 - RELATION_NODE_LIMIT);
  });

  it("没给焦点 ⇒ 全 Cast 图；两张卡之间的双向关系并成一条边，不画两遍", () => {
    const a = entry({
      id: "a",
      title: "甲",
      relations: [{ targetId: "b", kind: "ally", known: true }]
    });
    const b = entry({
      id: "b",
      title: "乙",
      relations: [{ targetId: "a", kind: "ally", known: false }]
    });
    const graph = relationGraphOf([a, b], null);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toMatchObject({ label: "盟友", known: false, arrow: false });
  });

  it("全 Cast 图里只写一边的关系保留方向：箭头从写字的人指向对象", () => {
    const a = entry({
      id: "a",
      title: "甲",
      relations: [{ targetId: "b", kind: "mentor", known: true }]
    });
    const b = entry({ id: "b", title: "乙" });
    const graph = relationGraphOf([a, b], null);
    expect(graph.edges[0]).toMatchObject({
      from: "a",
      to: "b",
      label: "师承",
      arrow: true
    });
  });

  it("一个人物都没有关系 ⇒ 空图，不造节点", () => {
    const graph = relationGraphOf([entry({ id: "c1", title: "林夜" })], null);
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
  });
});

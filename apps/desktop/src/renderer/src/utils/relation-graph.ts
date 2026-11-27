/**
 * 关系网的摆位（2026-11-26）：只算坐标与边，不碰 SVG，也不读 Vue。
 *
 * 两种视角：
 * - **以某个人物为中心**（详情里）：他在正中，关系对象围一圈；这是作者最常问的
 *   「这个人现在跟谁什么关系」。
 * - **全 Cast**（没选中条目时）：按关系条数取前十个围成一圈；再多就挤成毛线团，
 *   所以只画最相关的十个，其余用「另有 N 人」收住。
 */
import type { BibleEntry, BibleRelationKind, RelationChapter } from "@mochen/contracts";
import { BIBLE_RELATION_LABELS } from "@mochen/contracts";
import { relationRowsOf } from "./relations";

export const RELATION_VIEW_W = 320;
export const RELATION_VIEW_H = 210;
export const RELATION_NODE_LIMIT = 8;

export interface RelationNode {
  key: string;
  /** 可跳转的人物卡 id；「未登记人物」是 null。 */
  entryId: string | null;
  title: string;
  x: number;
  y: number;
  center: boolean;
  missing: boolean;
  archived: boolean;
}

export interface RelationEdge {
  from: string;
  to: string;
  kinds: BibleRelationKind[];
  label: string;
  /** 任一条写的是「对方不知情」⇒ 虚线。 */
  known: boolean;
  /** 单向关系画箭头；两边都写了的合并边不画，免得箭头自相矛盾。 */
  arrow?: boolean;
  change?: string;
  /** 阶段生效时给：「从第 3 章起」；图在标题里说清它不是基础写法。 */
  fromLabel?: string;
}

export interface RelationGraph {
  nodes: RelationNode[];
  edges: RelationEdge[];
  /** 因为超过节点上限没画出来的人数。 */
  hidden: number;
}

function shortEdgeLabel(kinds: readonly BibleRelationKind[]): string {
  return kinds.map((kind) => BIBLE_RELATION_LABELS[kind] ?? kind).join("·");
}

function placeAround(
  count: number,
  radius: number,
  cx: number,
  cy: number,
  index: number
): { x: number; y: number } {
  // 一个对象放右边，两个放左右；三个以上从正上方起均匀铺开。
  const start = count === 1 ? 0 : -Math.PI / 2;
  const angle = start + (index * Math.PI * 2) / Math.max(count, 1);
  return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
}

function graphOfCharacter(
  focus: BibleEntry,
  all: readonly BibleEntry[],
  chapter?: RelationChapter
): RelationGraph {
  const rows = relationRowsOf(focus, all, chapter);
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.target?.id ?? `missing:${row.relation.targetId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const targets = [...groups.entries()].slice(0, RELATION_NODE_LIMIT);
  const count = targets.length;
  const nodes: RelationNode[] = [
    {
      key: focus.id,
      entryId: focus.id,
      title: focus.title,
      x: RELATION_VIEW_W / 2,
      y: RELATION_VIEW_H / 2 - 5,
      center: true,
      missing: false,
      archived: false
    }
  ];
  const edges: RelationEdge[] = [];
  targets.forEach(([key, rowsOfTarget], index) => {
    const first = rowsOfTarget[0]!;
    const at = placeAround(count, 76, RELATION_VIEW_W / 2, RELATION_VIEW_H / 2 - 5, index);
    nodes.push({
      key,
      entryId: first.target?.id ?? null,
      title: first.target?.title.trim() || "未登记人物",
      x: at.x,
      y: at.y,
      center: false,
      missing: first.target === null,
      archived: first.archived
    });
    const kinds = [...new Set(rowsOfTarget.map((row) => row.state.kind))];
    const change = rowsOfTarget.find((row) => row.state.note !== undefined)?.state.note;
    const fromLabel = rowsOfTarget.find((row) => row.state.fromLabel !== undefined)?.state
      .fromLabel;
    edges.push({
      from: focus.id,
      to: key,
      kinds,
      label: shortEdgeLabel(kinds),
      known: rowsOfTarget.every((row) => row.state.known),
      arrow: true,
      ...(change === undefined ? {} : { change }),
      ...(fromLabel === undefined ? {} : { fromLabel })
    });
  });
  return { nodes, edges, hidden: groups.size - targets.length };
}

function graphOfCast(all: readonly BibleEntry[], chapter?: RelationChapter): RelationGraph {
  const characters = all.filter((entry) => entry.type === "character" && !entry.archived);
  const degree = new Map<string, number>();
  const pairs = new Map<
    string,
    {
      a: string;
      b: string;
      kinds: Set<BibleRelationKind>;
      known: boolean;
      /** 第一次看到这条关系是谁写的、写给谁：全 Cast 图的箭头要按这个方向画。 */
      fromId: string;
      toId: string;
      /** 两边都写了（A→B 与 B→A 都在盘上）：合并成无向边，不再挑一边当箭头。 */
      bothWays: boolean;
      change?: string;
      fromLabel?: string;
    }
  >();
  for (const entry of characters) {
    for (const row of relationRowsOf(entry, all, chapter)) {
      const target = row.target;
      if (target === null || target.archived) continue;
      degree.set(entry.id, (degree.get(entry.id) ?? 0) + 1);
      degree.set(target.id, (degree.get(target.id) ?? 0) + 1);
      const ordered = [entry.id, target.id].sort();
      const key = ordered.join(">");
      const pair = pairs.get(key) ?? {
        a: ordered[0]!,
        b: ordered[1]!,
        kinds: new Set(),
        known: true,
        fromId: entry.id,
        toId: target.id,
        bothWays: false
      };
      if (pair.fromId === target.id && pair.toId === entry.id) pair.bothWays = true;
      pair.kinds.add(row.state.kind);
      pair.known = pair.known && row.state.known;
      if (pair.change === undefined && row.state.note !== undefined) {
        pair.change = row.state.note;
      }
      if (pair.fromLabel === undefined && row.state.fromLabel !== undefined) {
        pair.fromLabel = row.state.fromLabel;
      }
      pairs.set(key, pair);
    }
  }
  const picked = characters
    .filter((entry) => degree.has(entry.id))
    .sort(
      (a, b) =>
        (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.title.localeCompare(b.title, "zh-CN")
    )
    .slice(0, RELATION_NODE_LIMIT);
  const count = picked.length;
  const nodes: RelationNode[] = picked.map((entry, index) => {
    const at = placeAround(count, 72, RELATION_VIEW_W / 2, RELATION_VIEW_H / 2 - 6, index);
    return {
      key: entry.id,
      entryId: entry.id,
      title: entry.title,
      x: at.x,
      y: at.y,
      center: false,
      missing: false,
      archived: false
    };
  });
  const keys = new Set(nodes.map((node) => node.key));
  const edges: RelationEdge[] = [...pairs.values()]
    .filter((pair) => keys.has(pair.a) && keys.has(pair.b))
    .map((pair) => ({
      // 单向关系按「谁写的」画箭头；两边都写了就回到无向边。
      from: pair.bothWays ? pair.a : pair.fromId,
      to: pair.bothWays ? pair.b : pair.toId,
      kinds: [...pair.kinds],
      label: shortEdgeLabel([...pair.kinds]),
      known: pair.known,
      arrow: !pair.bothWays,
      ...(pair.change === undefined ? {} : { change: pair.change }),
      ...(pair.fromLabel === undefined ? {} : { fromLabel: pair.fromLabel })
    }));
  return { nodes, edges, hidden: degree.size - count };
}

/** `focusId` 给了且找得到人物 ⇒ 中心图；否则全 Cast 图（开面板、还没选条目时用）。 */
export function relationGraphOf(
  all: readonly BibleEntry[],
  focusId?: string | null,
  chapter?: RelationChapter
): RelationGraph {
  const focus =
    focusId === undefined || focusId === null
      ? undefined
      : all.find((entry) => entry.id === focusId && entry.type === "character");
  if (focus !== undefined) return graphOfCharacter(focus, all, chapter);
  return graphOfCast(all, chapter);
}

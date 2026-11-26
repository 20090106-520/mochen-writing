/**
 * 全书关系体检（2026-11-26）：把每张人物卡自己的关系问题汇总成一份可扫的清单。
 *
 * 单卡详情里的提示最多四条，看的是「这一张卡」；这里看的是全书：
 * 谁的哪条关系指空了、两边写反了、两个人共用一个称呼、谁一条关系都没有。
 * 判据仍是 relations.ts 那一套（名字解析、类型标签），不另造第二份读法。
 */
import type { BibleEntry, BibleRelationKind } from "@mochen/contracts";
import { relationLabelOf } from "./relations";

export type RelationAuditKind =
  "self" | "missing" | "archived" | "duplicate" | "mismatch" | "name" | "stage" | "stage-duplicate";

export const RELATION_AUDIT_LABELS: Record<RelationAuditKind, string> = {
  self: "指向自己",
  missing: "对象已删",
  archived: "对象归档",
  duplicate: "关系重复",
  mismatch: "两边不一致",
  name: "称呼撞车",
  stage: "章节已删",
  "stage-duplicate": "同章重复"
};

/** 体检要知道「现在书里还有哪些章」，才认得出阶段指向的章节已经没了。 */
export interface RelationChapterRef {
  relPath: string;
  title?: string;
  kind?: string;
}

export interface RelationAuditIssue {
  key: string;
  kind: RelationAuditKind;
  /** 这条问题该回哪张人物卡去改。 */
  ownerId: string;
  ownerTitle: string;
  text: string;
}

export interface RelationAuditReport {
  /** 在场人物（不含已归档）。 */
  characters: number;
  relationCount: number;
  issues: RelationAuditIssue[];
  /** 既没有写出关系、也没有被任何在场人物指向的人。 */
  isolated: BibleEntry[];
}

function isCharacter(entry: BibleEntry): boolean {
  return entry.type === "character";
}

function isActive(entry: BibleEntry): boolean {
  return isCharacter(entry) && entry.archived !== true;
}

function namesOf(entry: BibleEntry): string[] {
  return [entry.title, ...(entry.aliases ?? [])]
    .map((one) => one.trim())
    .filter((one) => one !== "");
}

function chapterPathKey(relPath: string): string {
  return relPath.trim().replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
}

/**
 * 全书体检。只查在场人物：归档的人不再是正文里会撞见的角色，留着他的旧关系只作历史。
 * 但「一条关系指向归档的人」仍然要报——那条关系还在装配判断里被跳过，作者该知道。
 *
 * `chapters` 不传就不查阶段（纯条目判据的单测不必造一本书）；传了就按现在书里的章节
 * 认「从第几章起」还找不找得到那一章。空数组是「书里确实没有章」，不是「不知道」。
 */
export function relationAuditOf(
  entries: readonly BibleEntry[],
  chapters?: readonly RelationChapterRef[]
): RelationAuditReport {
  const active = entries.filter(isActive);
  const characters = entries.filter(isCharacter);
  const byId = new Map(characters.map((entry) => [entry.id, entry]));
  const chapterPaths =
    chapters === undefined
      ? null
      : new Set(
          chapters
            .filter((doc) => doc.kind === undefined || doc.kind === "chapter")
            .map((doc) => chapterPathKey(doc.relPath))
            .filter((path) => path !== "")
        );
  const inbound = new Map<string, number>();
  const issues: RelationAuditIssue[] = [];
  let relationCount = 0;

  for (const owner of active) {
    for (const relation of owner.relations ?? []) {
      relationCount += 1;
      if (relation.targetId !== owner.id) {
        inbound.set(relation.targetId, (inbound.get(relation.targetId) ?? 0) + 1);
      }
    }
  }

  for (const owner of active) {
    const groups = new Map<string, { kind: BibleRelationKind; label: string }[]>();
    for (const relation of owner.relations ?? []) {
      groups.set(relation.targetId, [
        ...(groups.get(relation.targetId) ?? []),
        { kind: relation.kind, label: relationLabelOf(relation.kind) }
      ]);
    }

    for (const [targetId, group] of groups) {
      const target = byId.get(targetId) ?? null;
      const first = group[0]!;
      if (targetId === owner.id) {
        issues.push({
          key: `self:${owner.id}`,
          kind: "self",
          ownerId: owner.id,
          ownerTitle: owner.title,
          text: "有一条关系指向自己，删掉或改成真正的关系对象。"
        });
        continue;
      }
      if (target === null) {
        issues.push({
          key: `missing:${owner.id}:${targetId}`,
          kind: "missing",
          ownerId: owner.id,
          ownerTitle: owner.title,
          text: "有一条关系找不到对象，那张人物卡可能被删了；补一个人或删掉这条。"
        });
        continue;
      }
      if (target.archived === true) {
        issues.push({
          key: `archived:${owner.id}:${targetId}`,
          kind: "archived",
          ownerId: owner.id,
          ownerTitle: owner.title,
          text: `关系对象「${target.title}」已归档，正文装配不会带它。`
        });
      }
      if (group.length > 1) {
        const labels = [...new Set(group.map((one) => one.label))].join(" / ");
        issues.push({
          key: `duplicate:${owner.id}:${targetId}`,
          kind: "duplicate",
          ownerId: owner.id,
          ownerTitle: owner.title,
          text: `和「${target.title}」同时写了 ${group.length} 种关系（${labels}），挑一种或写清变化。`
        });
      }
      // 按章变化只认还在书里的章；同一章写了两条也要报——装配只取其中一条，另一条是哑的。
      if (chapterPaths !== null) {
        for (const relation of owner.relations ?? []) {
          if (relation.targetId !== targetId) continue;
          const perChapter = new Map<string, { chapter: string; count: number }>();
          for (const stage of relation.stages ?? []) {
            const path = chapterPathKey(stage.chapter);
            if (path === "") continue;
            const entry = perChapter.get(path);
            perChapter.set(path, {
              chapter: entry?.chapter ?? stage.chapter,
              count: (entry?.count ?? 0) + 1
            });
          }
          for (const [path, one] of perChapter) {
            if (!chapterPaths.has(path)) {
              issues.push({
                key: `stage:${owner.id}:${targetId}:${path}`,
                kind: "stage",
                ownerId: owner.id,
                ownerTitle: owner.title,
                text: `和「${target.title}」的关系有一段从「${one.chapter}」起的变化，但那一章已经不在书里了；改起始章或删掉这段。`
              });
            } else if (one.count > 1) {
              issues.push({
                key: `stage-dup:${owner.id}:${targetId}:${path}`,
                kind: "stage-duplicate",
                ownerId: owner.id,
                ownerTitle: owner.title,
                text: `和「${target.title}」的关系在「${one.chapter}」写了两条变化；正文现在按后写的那条生效，删掉多余的一条。`
              });
            }
          }
        }
      }
      const back = target.relations?.find((one) => one.targetId === owner.id);
      // 与详情同一条口径：任一边有按章变化，就不拿基础值互相比对。
      const staged =
        (owner.relations ?? []).some(
          (one) => one.targetId === targetId && (one.stages?.length ?? 0) > 0
        ) || (back?.stages?.length ?? 0) > 0;
      if (back !== undefined && !staged && back.kind !== first.kind) {
        issues.push({
          key: `mismatch:${owner.id}:${targetId}`,
          kind: "mismatch",
          ownerId: owner.id,
          ownerTitle: owner.title,
          text: `你这边写「${first.label}」，「${target.title}」那边写「${relationLabelOf(back.kind)}」。`
        });
      }
    }
  }

  // 称呼撞车只在两个人之间报一次：两人都报会让同一句话在清单里出现两遍。
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const left = active[i]!;
      const right = active[j]!;
      const shared = namesOf(left).filter((name) => namesOf(right).includes(name));
      if (shared.length === 0) continue;
      const [idA, idB] = [left.id, right.id].sort();
      issues.push({
        key: `name:${idA}:${idB}:${shared.join("、")}`,
        kind: "name",
        ownerId: left.id,
        ownerTitle: left.title,
        text: `「${left.title}」与「${right.title}」共用称呼「${shared.join("、")}」，正文里分不清。`
      });
    }
  }

  const isolated = active.filter(
    (entry) => (entry.relations?.length ?? 0) === 0 && (inbound.get(entry.id) ?? 0) === 0
  );

  return {
    characters: active.length,
    relationCount,
    issues: issues.sort((a, b) => a.ownerTitle.localeCompare(b.ownerTitle, "zh-CN")),
    isolated
  };
}

/** 体检清单按「去哪张卡改」分组，面板里一眼能看出同一个人有几处。 */
export interface RelationAuditGroup {
  ownerId: string;
  ownerTitle: string;
  issues: RelationAuditIssue[];
}

export function relationAuditGroupsOf(report: RelationAuditReport): RelationAuditGroup[] {
  const groups = new Map<string, RelationAuditGroup>();
  for (const issue of report.issues) {
    const group = groups.get(issue.ownerId);
    if (group === undefined) {
      groups.set(issue.ownerId, {
        ownerId: issue.ownerId,
        ownerTitle: issue.ownerTitle,
        issues: [issue]
      });
    } else {
      group.issues.push(issue);
    }
  }
  return [...groups.values()];
}

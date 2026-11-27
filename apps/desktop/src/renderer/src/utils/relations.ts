/**
 * 人物关系（2026-11-26）的读法：把条目里存的 `targetId` 解成名字、把关系网摆成坐标、
 * 把「这张卡自己和自己打架」的地方挑出来。
 *
 * 【为什么 targetId 要在这里解】盘上存 id 是为了改名不指错人；但图上、列表里、提示里
 * 都得说人话。解析只住这一处，编辑器、详情、关系图与上下文装配各读同一份判据。
 */
import type {
  BibleEntry,
  BibleRelation,
  BibleRelationKind,
  RelationChapter,
  RelationState
} from "@mochen/contracts";
import { BIBLE_RELATION_KINDS, BIBLE_RELATION_LABELS, relationStateAt } from "@mochen/contracts";

export interface RelationKindOption {
  value: BibleRelationKind;
  label: string;
}

export const RELATION_KIND_OPTIONS: readonly RelationKindOption[] = BIBLE_RELATION_KINDS.map(
  (kind) => ({ value: kind, label: BIBLE_RELATION_LABELS[kind] })
);

export function relationLabelOf(kind: BibleRelationKind): string {
  return BIBLE_RELATION_LABELS[kind] ?? kind;
}

export interface RelationRow {
  relation: BibleRelation;
  /** 目标人物卡；id 找不到时是 null（卡被删了，关系本身仍留在盘上）。 */
  target: BibleEntry | null;
  /** 基础写法的标签（不看章）；详情与图要看当前章时用 `state`。 */
  label: string;
  /** 当前章实际生效的样子；没有章上下文时就是基础关系。 */
  state: RelationState;
  /** 目标已归档：关系仍成立，但正文装配不会装它，图上要标出来。 */
  archived: boolean;
}

/** 一张人物卡的关系清单，按「目标名字」排序，不按录入顺序（图上位置才稳定）。 */
export function relationRowsOf(
  entry: BibleEntry,
  all: readonly BibleEntry[],
  chapter?: RelationChapter
): RelationRow[] {
  if (entry.type !== "character" || entry.relations === undefined) return [];
  const rows = entry.relations.map((relation) => {
    const target =
      all.find((one) => one.id === relation.targetId && one.type === "character") ?? null;
    return {
      relation,
      target,
      label: relationLabelOf(relation.kind),
      state: relationStateAt(relation, chapter),
      archived: target?.archived === true
    };
  });
  return rows.sort((a, b) => {
    const left = a.target?.title.trim() ?? "未登记人物";
    const right = b.target?.title.trim() ?? "未登记人物";
    return left.localeCompare(right, "zh-CN");
  });
}

export interface RelationIssue {
  /** 只用来给列表做 key；文案同一条可能命中多个目标。 */
  key: string;
  text: string;
  targetId?: string;
}

function namesOf(entry: BibleEntry): string[] {
  if (entry.type !== "character") return [];
  return [entry.title, ...(entry.aliases ?? [])]
    .map((one) => one.trim())
    .filter((one) => one !== "");
}

/**
 * 称呼撞车（2026-11-26）：两张人物卡共用一个名字/别名时，正文里「阿夜」到底指谁
 * 就只能靠读者猜——这也是模型最容易把两个人写成一个人的地方。只在**完全相同**时报，
 * 不做「林夜 / 林夜寒」这类包含判断：长名包含短名是正常称呼，不是冲突。
 */
export function nameClashesOf(entry: BibleEntry, all: readonly BibleEntry[]): string[] {
  if (entry.type !== "character") return [];
  const mine = namesOf(entry);
  const clashes: string[] = [];
  for (const other of all) {
    if (other.id === entry.id || other.type !== "character") continue;
    for (const name of mine) {
      if (namesOf(other).includes(name) && !clashes.includes(name)) clashes.push(name);
    }
  }
  return clashes;
}

/**
 * 这张卡上值得提醒的几件事，最多四条（再多就把详情挤满，作者会整块跳过）：
 * ① 指向自己；② 目标卡被删了；③ 目标已归档；④ 同一目标写了两种关系；
 * ⑤ 两边写的类型不一样；⑥ 称呼撞车。
 *
 * 【为什么不要求「关系两边都写」】同一段关系只写一次是本仓的约定（编辑器也不逼你
 * 去对方卡上补一条），所以「对方没写回」不是问题。真正的问题是**两边都写了却写得不一样**，
 * 那才说明其中一张卡过时了。
 */
export function relationIssuesOf(entry: BibleEntry, all: readonly BibleEntry[]): RelationIssue[] {
  if (entry.type !== "character") return [];
  const issues: RelationIssue[] = [];
  const rows = relationRowsOf(entry, all);
  const byTarget = new Map<string, RelationRow[]>();
  for (const row of rows) {
    const key = row.relation.targetId;
    byTarget.set(key, [...(byTarget.get(key) ?? []), row]);
  }

  for (const [targetId, group] of byTarget) {
    const target = group[0]?.target ?? null;
    if (targetId === entry.id) {
      issues.push({ key: `self:${targetId}`, text: "有一条关系指向自己，图上会画成一个回环。" });
      continue;
    }
    if (target === null) {
      issues.push({
        key: `missing:${targetId}`,
        text: "有一条关系找不到对象（那张人物卡可能被删了），补一个人或删掉这条。",
        targetId
      });
      continue;
    }
    if (target.archived) {
      issues.push({
        key: `archived:${targetId}`,
        text: `关系对象「${target.title}」已归档，正文装配不会带它。`,
        targetId
      });
    }
    if (group.length > 1) {
      const labels = [...new Set(group.map((row) => row.label))].join(" / ");
      issues.push({
        key: `dup:${targetId}`,
        text: `和「${target.title}」同时写了 ${group.length} 种关系（${labels}），挑一种或写清变化。`,
        targetId
      });
    }
    const back = target.relations?.find((one) => one.targetId === entry.id);
    // 有「章节变化」的先不做两边比对：两条时间线各自演进，基础值代表的不是同一时刻，
    // 拿它一比就会在「第 1 章起已经翻脸、对方写对手」时误报。时间线各看各的。
    const staged =
      group.some((row) => (row.relation.stages?.length ?? 0) > 0) ||
      (back?.stages?.length ?? 0) > 0;
    if (back !== undefined && !staged && back.kind !== group[0]!.relation.kind) {
      issues.push({
        key: `mismatch:${targetId}`,
        text: `「${target.title}」那边把这段写成「${relationLabelOf(back.kind)}」，这边写「${group[0]!.label}」。`,
        targetId
      });
    }
  }

  for (const name of nameClashesOf(entry, all)) {
    issues.push({
      key: `name:${name}`,
      text: `「${name}」也是另一张人物卡的称呼，正文里容易混——改一个别名或统一叫法。`
    });
  }
  return issues.slice(0, 4);
}

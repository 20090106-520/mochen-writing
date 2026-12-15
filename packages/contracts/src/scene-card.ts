export interface SceneCard {
  id: string;
  chapter: string;
  title: string;
  viewpoint: string;
  location: string;
  want: string;
  obstacle: string;
  hiddenInfo: string;
  change: string;
  consequence: string;
  carryIn: string;
  knownFacts: string;
  unresolved: string;
  newConsequences: string;
  entryState: string;
  exitState: string;
  consequenceItems: SceneConsequence[];
  functionTags: SceneFunctionTag[];
  status: "planned" | "writing" | "done" | "check";
  bodyStartLine?: number;
  bodyEndLine?: number;
  createdAt: number;
  updatedAt: number;
  sortOrder: number;
}

export interface SceneConsequence {
  id: string;
  text: string;
  status: "pending" | "done" | "deferred" | "dropped";
}

export type SceneFunctionTag =
  "conflict" | "action" | "reveal" | "emotion" | "turn" | "foreshadow" | "payoff" | "transition";

export function normalizeSceneCards(value: unknown): SceneCard[] | null {
  if (!Array.isArray(value)) return null;
  const cards: SceneCard[] = [];
  const ids = new Set<string>();
  const fields = [
    "chapter",
    "title",
    "viewpoint",
    "location",
    "want",
    "obstacle",
    "hiddenInfo",
    "change",
    "consequence",
    "carryIn",
    "knownFacts",
    "unresolved",
    "newConsequences"
  ] as const;
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== "string" || item.id === "" || ids.has(item.id)) return null;
    if (!fields.every((field) => typeof item[field] === "string")) return null;
    if (typeof item.createdAt !== "number" || typeof item.updatedAt !== "number") return null;
    ids.add(item.id);
    const consequenceItems = Array.isArray(item.consequenceItems)
      ? item.consequenceItems.flatMap((raw) => {
          if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
          const entry = raw as Record<string, unknown>;
          if (typeof entry.id !== "string" || typeof entry.text !== "string") return [];
          const status = entry.status;
          return [
            {
              id: entry.id,
              text: entry.text,
              status:
                status === "done" || status === "deferred" || status === "dropped"
                  ? status
                  : "pending"
            } as SceneConsequence
          ];
        })
      : [];
    cards.push({
      ...(item as unknown as SceneCard),
      entryState: typeof item.entryState === "string" ? item.entryState : "",
      exitState: typeof item.exitState === "string" ? item.exitState : "",
      consequenceItems,
      functionTags: Array.isArray(item.functionTags)
        ? item.functionTags.filter((tag): tag is SceneFunctionTag =>
            [
              "conflict",
              "action",
              "reveal",
              "emotion",
              "turn",
              "foreshadow",
              "payoff",
              "transition"
            ].includes(tag as SceneFunctionTag)
          )
        : [],
      sortOrder: typeof item.sortOrder === "number" ? item.sortOrder : cards.length,
      status:
        item.status === "planned" ||
        item.status === "writing" ||
        item.status === "done" ||
        item.status === "check"
          ? item.status
          : "planned",
      ...(typeof item.bodyStartLine === "number" &&
      Number.isInteger(item.bodyStartLine) &&
      item.bodyStartLine > 0
        ? { bodyStartLine: item.bodyStartLine }
        : {}),
      ...(typeof item.bodyEndLine === "number" &&
      Number.isInteger(item.bodyEndLine) &&
      item.bodyEndLine > 0
        ? { bodyEndLine: item.bodyEndLine }
        : {})
    });
  }
  return cards;
}

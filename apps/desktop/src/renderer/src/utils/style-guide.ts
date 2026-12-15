/**
 * 用语规范（2026-12-15）：把「这本书该怎么说话」从模型记忆里搬回作者手里。
 *
 * 对应 siweina/dsh-novel-writer 的「开写前取齐 · 用语规范」。
 * 六格都是自由文本，上限一致；按书保存（localStorage 键带书 id），
 * 不进 book.json——老书无需迁移，换书时各归各的。
 */

export const STYLE_GUIDE_FIELDS = [
  {
    key: "person",
    label: "人称与视角",
    placeholder: "例：第三人称限知，只跟女主走，不写她不在场的戏"
  },
  {
    key: "tense",
    label: "时态与语距",
    placeholder: "例：过去时叙述；心理活动直接写，不加「他想」"
  },
  {
    key: "address",
    label: "称呼规范",
    placeholder: "例：林晚在外人面前叫「沈先生」，私下叫「阿彻」"
  },
  {
    key: "voice",
    label: "叙述口癖",
    placeholder: "例：短句多；少用形容词；比喻只取生活里的东西"
  },
  {
    key: "taboo",
    label: "禁词 / 避用",
    placeholder: "例：不用「仿佛」「似乎」「命运的齿轮」；不写网络热词"
  },
  {
    key: "extra",
    label: "其他约定",
    placeholder: "例：地名一律用旧称；每章结尾必须留一个动作悬念"
  }
] as const;

export type StyleGuideField = (typeof STYLE_GUIDE_FIELDS)[number]["key"];

export type StyleGuide = Record<StyleGuideField, string>;

export const STYLE_GUIDE_MAX_CHARS = 300;

export const EMPTY_STYLE_GUIDE: StyleGuide = {
  person: "",
  tense: "",
  address: "",
  voice: "",
  taboo: "",
  extra: ""
};

export function styleGuideStorageKey(bookKey: string): string {
  return `mochen.style-guide:${bookKey}`;
}

export function styleGuidePreferenceStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 逐格收成字符串并截断；认不出的形状按空格处理，不整体丢弃。 */
export function sanitizeStyleGuide(raw: unknown): StyleGuide {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...EMPTY_STYLE_GUIDE };
  }
  const record = raw as Record<string, unknown>;
  const out = { ...EMPTY_STYLE_GUIDE };
  for (const field of STYLE_GUIDE_FIELDS) {
    const value = record[field.key];
    if (typeof value === "string") out[field.key] = value.slice(0, STYLE_GUIDE_MAX_CHARS);
  }
  return out;
}

export function readStyleGuide(
  storage: Pick<Storage, "getItem"> | null,
  bookKey: string
): StyleGuide {
  try {
    const text = storage?.getItem(styleGuideStorageKey(bookKey));
    if (text === null || text === undefined || text.trim() === "") {
      return { ...EMPTY_STYLE_GUIDE };
    }
    return sanitizeStyleGuide(JSON.parse(text) as unknown);
  } catch {
    return { ...EMPTY_STYLE_GUIDE };
  }
}

export function writeStyleGuide(
  storage: Pick<Storage, "setItem"> | null,
  bookKey: string,
  guide: StyleGuide
): void {
  try {
    storage?.setItem(styleGuideStorageKey(bookKey), JSON.stringify(sanitizeStyleGuide(guide)));
  } catch {
    // 配额满或隐私模式：这次不落盘，界面照旧。
  }
}

export function styleGuideIsEmpty(guide: StyleGuide): boolean {
  return STYLE_GUIDE_FIELDS.every((field) => guide[field.key].trim() === "");
}

/** 只取写了的那几格，按固定顺序——提示词里不摆「人称：（未填）」的空壳。 */
export function styleGuideLines(guide: StyleGuide): { label: string; value: string }[] {
  return STYLE_GUIDE_FIELDS.flatMap((field) => {
    const value = guide[field.key].trim();
    return value === "" ? [] : [{ label: field.label, value }];
  });
}

/** 提示词里那一段；全空时返回空串，调用方整段不加。 */
export function styleGuideBrief(guide: StyleGuide): string {
  const lines = styleGuideLines(guide);
  if (lines.length === 0) return "";
  return ["用语规范：", ...lines.map((line) => `- ${line.label}：${line.value}`)].join("\n");
}

/**
 * SkillHub 技能的 frontmatter 整理（2026-12-15）。
 *
 * 上游 SKILL.md 常用 YAML 折叠块（`description: >-` 接缩进行）和竖线块，
 * 而墨宸的 parseFrontmatter 只认单行 `key: 值`——直接落盘会看见「说明：>-」。
 * 这里只做一件事：把会用到的四格（name / description / stage / appliesTo）宽松读出来，
 * 再用 composeSkillMd 重写成单行；正文不动。判定留在纯函数里，主进程服务只负责取与写。
 */
import { composeSkillMd, type SkillHubTarget } from "@mochen/contracts";

/* ── 下面都是纯函数：不碰网络也不碰盘，便于单测 ── */

export interface HubExtras {
  files: { relPath: string; text: string }[];
  skipped: number;
}

export interface HubNormalizeMeta {
  slug: string;
  detailName: string;
  detailSummary: string;
}

export interface HubNormalized {
  skillMd: string;
  displayName: string;
  description: string;
  stages: string[];
  appliesTo: string[];
  synthesized: boolean;
  notice: string;
}

export function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

export function strOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** SkillHub 技能接口的命名空间参数：地址里带了作者就按 `@handle` 查，不带就不传。 */
export function hubQuery(target: SkillHubTarget): string {
  return target.handle === "" ? "" : `?namespace=${encodeURIComponent(`@${target.handle}`)}`;
}

export interface LooseSkillFields {
  values: Record<string, string | string[]>;
  body: string;
  hadFence: boolean;
  blockScalar: boolean;
}

/**
 * 宽松解析 SKILL.md 的 frontmatter（只管墨宸真会读的四格所需的形态）。
 *
 * SkillHub 上游的技能多用 YAML 折叠块（`description: >-` 后接缩进行）与竖线块；
 * `fs-store` 的 parseFrontmatter 只认单行 `key: 值`，直接喂进去说明会变成 `>-`。
 * 这里把折叠/竖线块、缩进列表与内联列表都收成字符串或字符串数组，未知键略过。
 */
export function parseLooseFrontmatter(raw: string): LooseSkillFields {
  const text = raw.replace(/\r\n?/g, "\n");
  if (!/^---[ \t]*\n/.test(text)) {
    return { values: {}, body: text, hadFence: false, blockScalar: false };
  }
  const rest = text.slice(text.indexOf("\n") + 1);
  const close = /\n---[ \t]*(?:\n|$)/.exec(rest);
  if (close === null) return { values: {}, body: text, hadFence: false, blockScalar: false };
  const block = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length);
  const values: Record<string, string | string[]> = {};
  let blockScalar = false;
  const lines = block.split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    index++;
    if (line.trim() === "" || /^\s*#/.test(line)) continue;
    const pair = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/.exec(line);
    if (pair === null) continue;
    const key = pair[1] ?? "";
    const inline = (pair[2] ?? "").trim();
    if (inline !== "" && !/^[>|][0-9+-]*$/.test(inline)) {
      if (inline.startsWith("[") && inline.endsWith("]")) {
        values[key] = inline
          .slice(1, -1)
          .split(",")
          .map((one) => stripYamlQuotes(one.trim()))
          .filter((one) => one !== "");
      } else {
        values[key] = stripYamlQuotes(inline);
      }
      continue;
    }
    const collected: string[] = [];
    const items: string[] = [];
    let sawList = false;
    while (index < lines.length) {
      const nextLine = lines[index] ?? "";
      if (nextLine.trim() !== "" && !/^\s/.test(nextLine)) break;
      index++;
      if (nextLine.trim() === "") {
        collected.push("");
        continue;
      }
      const item = /^\s*-\s+(.*)$/.exec(nextLine);
      if (inline === "" && item !== null) {
        sawList = true;
        items.push(stripYamlQuotes((item[1] ?? "").trim()));
      } else if (!sawList) {
        collected.push(nextLine.trim());
      }
    }
    if (sawList) {
      values[key] = items;
      continue;
    }
    while (collected.length > 0 && collected[collected.length - 1] === "") collected.pop();
    if (inline === "") {
      if (collected.length > 0) {
        values[key] = collected.join(" ").replace(/\s+/g, " ").trim();
        blockScalar = true;
      } else {
        values[key] = "";
      }
      continue;
    }
    blockScalar = true;
    values[key] = inline.startsWith("|")
      ? collected.join("\n").trim()
      : collected.join(" ").replace(/\s+/g, " ").trim();
  }
  return { values, body, hadFence: true, blockScalar };
}

export function stripYamlQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

export function hubField(
  values: Record<string, string | string[]>,
  keys: readonly string[]
): string {
  for (const key of keys) {
    const value = values[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (Array.isArray(value)) {
      const joined = value.join(" ").trim();
      if (joined !== "") return joined;
    }
  }
  return "";
}

export function hubList(
  values: Record<string, string | string[]>,
  keys: readonly string[]
): string[] {
  for (const key of keys) {
    const value = values[key];
    if (Array.isArray(value)) {
      return value.map((one) => one.trim()).filter((one) => one !== "");
    }
    if (typeof value === "string" && value.trim() !== "") {
      return value
        .split(/[、,，]/)
        .map((one) => one.trim())
        .filter((one) => one !== "");
    }
  }
  return [];
}

/** 压成一行：去换行与多余空白；中文之间的折叠空格直接去掉（符 YAML folded 的中文习惯）。 */
export function clipInline(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/([^\u0020-\u007E])\s+(?=[^\u0020-\u007E])/g, "$1")
    .trim();
}

export function clipChars(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * 把 SkillHub 的 SKILL.md 规范成墨宸读得懂的四格 frontmatter：
 * name（优先中文展示名）/ description / stage / appliesTo，正文原样保留。
 */
export function normalizeSkillHubMd(raw: string, meta: HubNormalizeMeta): HubNormalized {
  const parsed = parseLooseFrontmatter(raw);
  const values = parsed.values;
  const displayName =
    clipInline(
      hubField(values, ["displayName", "display_name"]) ||
        meta.detailName ||
        hubField(values, ["name"]) ||
        meta.slug
    ) || meta.slug;
  const description = clipChars(
    clipInline(hubField(values, ["description"]) || meta.detailSummary || displayName),
    280
  );
  const stages = hubList(values, ["stage", "stages"]);
  const appliesTo = hubList(values, ["appliesTo", "applies_to"]);
  const skillMd = composeSkillMd({
    displayName,
    description,
    stages,
    appliesTo,
    body: parsed.body
  });
  const synthesized = !parsed.hadFence;
  const notice = synthesized
    ? "上游这份没有 frontmatter，按 SkillHub 上的名字与说明补了一层（正文原样保留）。"
    : "已把 SkillHub 的 frontmatter 整理成墨宸读得懂的四格（名字 / 说明 / 阶段 / 适用文稿），正文原样保留。";
  return { skillMd, displayName, description, stages, appliesTo, synthesized, notice };
}

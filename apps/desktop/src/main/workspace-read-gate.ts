import {
  WORKSPACE_MATERIAL_KIND_OPTIONS,
  WORKSPACE_SKILL_KIND_OPTIONS,
  workspaceDocReadable,
  workspaceMaterialKindOf,
  workspaceSkillKindOf,
  workspaceSkillReadable,
  type DocRef,
  type SkillRef,
  type WorkspaceAgentReadAccess
} from "@mochen/contracts";

/**
 * 创作空间「读取范围」的运行时闸门（2026-12-17）。
 *
 * 读取范围不是文案：它管两件事——素材库按 frontmatter `category` 分五类、
 * 技能库按 frontmatter `category` 分四类；没勾上的那一类，模型列不出来、读不到、
 * 也不会被装配进这一轮上下文。判定住在 contracts 的 `workspaceDocReadable` /
 * `workspaceSkillReadable`，这里只把「拒绝时怎么跟模型说」和技能源的包装收在一处。
 *
 * 不放进 `workspace-agent-prompt-store.ts`：那份管落盘与缓存，这里管读取闸；
 * 也方便装配层（index.ts 贴着 800 行预算）只多一行调用。
 */

/** 拒绝理由的公共后半句：去哪放开、怎么放开。素材与技能共用，免得两处措辞各自漂移。 */
const UNBLOCK_HINT =
  "不在当前智能体的读取范围内，这一轮读不到。要放开：设置 → 创作空间 → 读取范围，勾上这一类并保存。";

/** 选项表里按 id 取中文名；`fallback` 只在选项表缺项时兜底（正常走不到）。 */
function labelOf<T extends string>(
  options: readonly { id: T; label: string }[],
  id: T,
  fallback: string
): string {
  return options.find((option) => option.id === id)?.label ?? fallback;
}

function materialLabelOf(category: string | undefined): string {
  return labelOf(WORKSPACE_MATERIAL_KIND_OPTIONS, workspaceMaterialKindOf(category), "其他素材");
}

function skillLabelOf(category: string | undefined): string {
  return labelOf(WORKSPACE_SKILL_KIND_OPTIONS, workspaceSkillKindOf(category), "其他技能");
}

/**
 * 被读取范围挡下时的专用错误：技能工具靠它把「被范围挡下」和「读不到（坏技能 / 路径不对）」
 * 分开——前者回一句可操作的中文，后者仍走既有的「认一认是哪一份」。
 */
export class WorkspaceReadBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceReadBlockedError";
  }
}

export function isWorkspaceReadBlocked(error: unknown): error is WorkspaceReadBlockedError {
  return error instanceof WorkspaceReadBlockedError;
}

/** 文稿可读判定（给 turn-context 的装配过滤与工具列表过滤共用）。 */
export function docReadableOf(getAccess: () => WorkspaceAgentReadAccess): (doc: DocRef) => boolean {
  return (doc) => workspaceDocReadable(getAccess(), doc);
}

/**
 * `read_doc` 直读时的拒绝理由：按 relPath 找回文稿，不在读取范围内就回一句中文，否则 null。
 * 拿不到文稿（不是书内已知文稿）时回 null，交给上层原有的「读不到」处理。
 */
export function docReadBlockedOf(
  getAccess: () => WorkspaceAgentReadAccess,
  docs: () => readonly DocRef[]
): (relPath: string) => string | null {
  return (relPath) => {
    const hit = docs().find((doc) => doc.relPath === relPath);
    if (hit === undefined || workspaceDocReadable(getAccess(), hit)) return null;
    return `素材「${hit.title}」属于「${materialLabelOf(hit.category)}」，${UNBLOCK_HINT}`;
  };
}

export interface SkillGateSources {
  listSkills: () => Promise<SkillRef[]>;
  readSkill: (id: string) => Promise<{ title: string; text: string }>;
  listSkillFiles: (id: string) => Promise<string[]>;
  readSkillFile: (id: string, relPath: string) => Promise<{ text: string; truncated: boolean }>;
}

export interface SkillGate {
  /** 只列勾选分类里的技能。 */
  listSkills: () => Promise<SkillRef[]>;
  /** 被读取范围挡下时抛 `WorkspaceReadBlockedError`（带中文理由）。 */
  readSkill: (id: string) => Promise<{ title: string; text: string }>;
  /**
   * 附属文件**清单**透传：只是一串文件名、不含内容，且唯一调用方（`use_skill`）拿到它之前
   * 正文已经过闸。不在这里再扫一遍技能目录，省掉每次工具调用多一轮全库扫描。
   */
  listSkillFiles: (id: string) => Promise<string[]>;
  /** 被读取范围挡下时抛 `WorkspaceReadBlockedError`（带中文理由）。 */
  readSkillFile: (id: string, relPath: string) => Promise<{ text: string; truncated: boolean }>;
}

/** 把技能源整套包上读取范围闸：清单过滤、正文与附属文件按 id 拒读。 */
export function gateSkillSources(
  sources: SkillGateSources,
  getAccess: () => WorkspaceAgentReadAccess
): SkillGate {
  /** 这一次技能读的拒绝理由：不在已读清单里（id 写错）不算被挡，交给源自己报「读不到」。 */
  async function blockedMessageOf(id: string): Promise<string | null> {
    const all = await sources.listSkills().catch(() => []);
    const hit = all.find((ref) => ref.id === id);
    if (hit === undefined || workspaceSkillReadable(getAccess(), hit)) return null;
    return `技能「${hit.displayName}」属于「${skillLabelOf(hit.category)}」，${UNBLOCK_HINT}`;
  }
  async function assertReadable(id: string): Promise<void> {
    const blocked = await blockedMessageOf(id);
    if (blocked !== null) throw new WorkspaceReadBlockedError(blocked);
  }
  return {
    listSkills: async () =>
      (await sources.listSkills()).filter((ref) => workspaceSkillReadable(getAccess(), ref)),
    readSkill: async (id) => {
      await assertReadable(id);
      return sources.readSkill(id);
    },
    listSkillFiles: (id) => sources.listSkillFiles(id),
    readSkillFile: async (id, relPath) => {
      await assertReadable(id);
      return sources.readSkillFile(id, relPath);
    }
  };
}

/** 装配层一口气拿齐：技能四枚 + 文稿可读判定 + read_doc 拒绝理由。 */
export type WorkspaceReadGate = SkillGate & {
  docReadable: (doc: DocRef) => boolean;
  docReadBlocked: (relPath: string) => string | null;
};

export function workspaceReadGate(
  skills: SkillGateSources,
  runtime: { readAccess(): WorkspaceAgentReadAccess },
  book: { current(): { docs: readonly DocRef[] } | null }
): WorkspaceReadGate {
  const getAccess = () => runtime.readAccess();
  return {
    ...gateSkillSources(skills, getAccess),
    docReadable: docReadableOf(getAccess),
    docReadBlocked: docReadBlockedOf(getAccess, () => book.current()?.docs ?? [])
  };
}

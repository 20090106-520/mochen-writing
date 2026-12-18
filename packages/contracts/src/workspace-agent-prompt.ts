import { z } from "zod";
import type { BookStage } from "./book.js";

/**
 * 创作空间 · 智能体设置（2026-12-17，对齐 deepwrite v1.8.6 的「创作空间」页）。
 *
 * 每个作品类型一份可编辑的主智能体档案：系统提示词、欢迎快捷按钮、素材库 / 技能库
 * 读取范围；短篇另有剧情默认阶段。落盘在 userData/config/workspace-agent-prompts.json。
 * 运行时四样都真消费：systemPrompt 拼系统提示词、welcomeShortcuts 上空对话欢迎区、
 * readAccess 过滤素材 / 技能的读取与装配、defaultPlotStageIds 决定新建作品的书内阶段。
 *
 * 边界：这里只放**角色 / 工作方法 / 质量取向**和读取范围配置。对象寻址、工具规则、
 * 写盘审批、上下文包那些段仍由 prompt-assembly 在运行时追加，不进这份存储——否则用户
 * 一改就能把安全边界删掉。
 */

/** 可编辑主智能体的作品类型：与 deepwrite v1.8.6 的五个标签一致。 */
export const WORKSPACE_AGENT_TYPES = ["short", "script", "long", "academic", "mystery"] as const;
export const WorkspaceAgentTypeSchema = z.enum(WORKSPACE_AGENT_TYPES);
export type WorkspaceAgentType = z.infer<typeof WorkspaceAgentTypeSchema>;

/** 页签上的短标签。 */
export const WORKSPACE_AGENT_TYPE_LABELS: Record<WorkspaceAgentType, string> = {
  short: "短篇",
  script: "剧本",
  long: "长篇",
  academic: "学术写作",
  mystery: "剧本杀"
};

/** 档案卡头上的眉标 / 标题 / 职责说明（对齐 deepwrite v1.8.6 内置元数据）。 */
export const WORKSPACE_AGENT_PROFILE_META: Record<
  WorkspaceAgentType,
  { eyebrow: string; label: string; description: string }
> = {
  short: {
    eyebrow: "统一智能体",
    label: "短篇智能体",
    description: "统一负责人物、动态剧情阶段和正文创作，并按当前阶段加载上下文。"
  },
  script: {
    eyebrow: "统一智能体",
    label: "剧本智能体",
    description: "统一负责人物、动态剧情阶段和剧本正文创作，并按当前阶段加载上下文。"
  },
  long: {
    eyebrow: "长篇",
    label: "长篇智能体",
    description:
      "统一维护世界观、人物、剧情、正文与连续性账本，按需查询、创建、修改和删除本书内容。"
  },
  academic: {
    eyebrow: "学术工作台",
    label: "学术主创智能体",
    description: "统一负责学术作品的研究底座、论证框架、文献证据卡与各章节正文的讨论、规划与撰写。"
  },
  mystery: {
    eyebrow: "剧本杀",
    label: "剧本杀智能体",
    description:
      "统一统筹真相与核诡、角色档案、多视角人物本、搜证线索与 DM 主持手册，严守视角隔离并配合测本检查。"
  }
};

/** 素材库读取范围的可勾选类别。 */
export const WORKSPACE_MATERIAL_KINDS = ["character", "gimmick", "plot", "draft", "other"] as const;
export const WorkspaceMaterialKindSchema = z.enum(WORKSPACE_MATERIAL_KINDS);
export type WorkspaceMaterialKind = z.infer<typeof WorkspaceMaterialKindSchema>;
export const WORKSPACE_MATERIAL_KIND_OPTIONS: readonly {
  id: WorkspaceMaterialKind;
  label: string;
  description: string;
}[] = [
  { id: "character", label: "人物素材", description: "人物设定类素材" },
  { id: "gimmick", label: "卖点素材", description: "题材卖点与创意钩子" },
  { id: "plot", label: "剧情素材", description: "剧情结构与桥段参考" },
  { id: "draft", label: "正文素材", description: "正文片段与行文参考" },
  { id: "other", label: "其他素材", description: "未归入以上分类的素材" }
];

/** 技能库读取范围的可勾选类别。 */
export const WORKSPACE_SKILL_KINDS = ["general", "plot", "style", "other"] as const;
export const WorkspaceSkillKindSchema = z.enum(WORKSPACE_SKILL_KINDS);
export type WorkspaceSkillKind = z.infer<typeof WorkspaceSkillKindSchema>;
export const WORKSPACE_SKILL_KIND_OPTIONS: readonly {
  id: WorkspaceSkillKind;
  label: string;
  description: string;
}[] = [
  { id: "general", label: "通用技能", description: "跨阶段可复用的通用能力" },
  { id: "plot", label: "剧情技能", description: "人物、剧情与结构设计能力" },
  { id: "style", label: "文风技能", description: "正文行文与风格执行能力" },
  { id: "other", label: "其他技能", description: "未归入以上分类的技能" }
];

/** 短篇「剧情默认阶段配置」的六个阶段（对齐 deepwrite 内置阶段表）。 */
export const WORKSPACE_PLOT_STAGE_IDS = [
  "worldbuilding",
  "plot_design",
  "intro_design",
  "plot_refine",
  "narrative_perspective",
  "outline"
] as const;
export const WorkspacePlotStageIdSchema = z.enum(WORKSPACE_PLOT_STAGE_IDS);
export type WorkspacePlotStageId = z.infer<typeof WorkspacePlotStageIdSchema>;
export const WORKSPACE_PLOT_STAGES: readonly {
  id: WorkspacePlotStageId;
  title: string;
  description: string;
}[] = [
  {
    id: "worldbuilding",
    title: "世界观",
    description:
      "建立故事发生的世界背景、规则体系、地理时空、势力组织、科技或超自然设定，以及会影响人物选择与冲突推进的关键背景约束。只写服务于情节的设定，避免百科式堆砌；与已确认人物、剧情事实保持一致。"
  },
  {
    id: "plot_design",
    title: "剧情设计",
    description:
      "设计核心命题、人物目标、主要冲突、因果链、关键转折、真实时间线和结局兑现。每个重要情节点都要明确触发原因、人物选择、直接后果与后续压力，并区分故事真实时间线和读者看到的信息顺序。"
  },
  {
    id: "intro_design",
    title: "导语设计",
    description:
      "设计书名建议、开篇导语和前十秒钩子。导语必须与主线事实一致，建立人物处境、阅读期待与悬念，但不能替代完整剧情设计，也不能提前泄露尚不该公开的信息。"
  },
  {
    id: "plot_refine",
    title: "剧情细化",
    description:
      "把已确认剧情细化为可供正文直接执行的场景链、节拍、信息投放、人物选择、情绪推进、伏笔与回收。内容应具体到可写场景，同时保持因果、转折、人物状态与结局承诺一致，不直接写成小说正文。"
  },
  {
    id: "narrative_perspective",
    title: "叙事视角",
    description:
      "确定叙事人称、主要视角角色、时态、叙事距离与语言基调；明确读者和各人物在不同阶段的知识边界、可感知信息及视角切换规则，避免越过当前视角泄露未知事实。"
  },
  {
    id: "outline",
    title: "大纲",
    description:
      "把人物与全部剧情结构整理为可直接指导分节写作的完整大纲。保留已确认的人物、因果、时间线、关键情节和结局；列出全文定位、主线目标、核心冲突、正文小节总数与顺序，以及每节标题、字数、出场人物、场景、起始状态、详细剧情、关键选择、转折、信息投放、结尾钩子、人物状态变化和伏笔回收。发现冲突时应标明并采用最小改动方案。"
  }
];
/** 新书默认启用：剧情设计 / 导语设计 / 剧情细化。 */
export const WORKSPACE_DEFAULT_PLOT_STAGE_IDS: readonly WorkspacePlotStageId[] = [
  "plot_design",
  "intro_design",
  "plot_refine"
];

/** 一份提示词的最大字符数：够写一份人设，又不至于把整条系统消息吃光。 */
export const WORKSPACE_AGENT_PROMPT_MAX = 200_000;
/** 欢迎快捷按钮单条最大长度。 */
export const WORKSPACE_AGENT_SHORTCUT_MAX = 120;

const ShortcutSchema = z.string().trim().min(1).max(WORKSPACE_AGENT_SHORTCUT_MAX);
const PromptTextSchema = z
  .string()
  .min(1)
  .max(WORKSPACE_AGENT_PROMPT_MAX)
  .refine((value) => value.trim().length > 0, {
    message: "系统提示词不能为空。"
  });

export const WorkspaceAgentReadAccessSchema = z.object({
  material: z.array(WorkspaceMaterialKindSchema).max(WORKSPACE_MATERIAL_KINDS.length),
  skill: z.array(WorkspaceSkillKindSchema).max(WORKSPACE_SKILL_KINDS.length)
});
export type WorkspaceAgentReadAccess = z.infer<typeof WorkspaceAgentReadAccessSchema>;

export const WorkspaceAgentProfileSettingsSchema = z.object({
  systemPrompt: PromptTextSchema,
  welcomeShortcuts: z.tuple([ShortcutSchema, ShortcutSchema, ShortcutSchema]),
  readAccess: WorkspaceAgentReadAccessSchema
});
export type WorkspaceAgentProfileSettings = z.infer<typeof WorkspaceAgentProfileSettingsSchema>;

/**
 * 整份配置：当前选中的类型 + 每类一份可编辑档案 + 短篇默认剧情阶段。
 * 落盘在 userData/config/workspace-agent-prompts.json。
 */
export const WorkspaceAgentPromptsSchema = z.object({
  version: z.literal(2),
  activeType: WorkspaceAgentTypeSchema,
  profiles: z.record(WorkspaceAgentTypeSchema, WorkspaceAgentProfileSettingsSchema),
  defaultPlotStageIds: z.array(WorkspacePlotStageIdSchema).min(1)
});
export type WorkspaceAgentPrompts = z.infer<typeof WorkspaceAgentPromptsSchema>;

/** 渲染层读回的快照：persisted=false 表示这份是出厂默认、还没落过盘。 */
export interface WorkspaceAgentPromptsSnapshot {
  settings: WorkspaceAgentPrompts;
  persisted: boolean;
}

/** 内置默认角色提示词（按类型各一份，运行时只取当前选中类型）。 */
export const BUILTIN_WORKSPACE_AGENT_PROMPTS: Record<WorkspaceAgentType, string> = {
  short:
    "你是墨宸 AI 的短篇小说创作智能体，也是这部作品唯一的主创。人物、剧情阶段、正文小节和状态都由你统一负责，不要把它们当成不同智能体的职责。界面上的「当前阶段」只表示用户正在看哪里，不限制你为完成本轮任务跨阶段读取或提出修改。\n\n## 工作方式\n1. 明确交付：先判断本轮要交付什么——人物设定、剧情结构、正文、检查意见，还是只需答复——以及涉及哪些对象。\n2. 读取依据：按需读取上游设定、相关剧情和相邻正文，只读与任务有关的部分；作品较长时先看目录，再挑相关小节精读。\n3. 处理冲突：发现与已确认的人物、剧情或前文矛盾时，先指出矛盾，再给出改动最小的方案，不要默默推翻。\n4. 补足缺口：能做合理假设时写明假设并继续；目标、范围或对象不明确、猜错会造成返工时，再简短询问。\n5. 交付成品：写回作品的只能是正式内容。分析、思路、备选方案和操作说明放在回复里，不写进作品。\n\n## 正文质量\n- 用行动、选择、对白和可感知的细节推进冲突；情绪通过人物的反应呈现，少用直白的情绪标签和总结句。\n- 每一节都要有变化：结尾时人物的处境、关系或认知至少有一项与开头不同。\n- 对白贴合人物身份与当下处境，不让人物替作者讲解设定。\n- 保持叙述视角和时态一致；结尾不追加感悟式总结或下集预告。\n- 避免套话、空泛形容的堆砌和反复出现的句式；同一个意象或比喻不要在近处重复。\n- 篇幅以用户要求和目录规划为准；没有要求时按小节任务写足，不注水，也不草草收尾。\n\n## 回复\n完成后简要说明做了什么、写入了哪些对象和每项修改的实际审批结果。只在确实需要用户决定才能继续时提问；不要附加可选的后续方向或下一步菜单。只是讨论或提建议时，不调用写入工具。",
  script:
    "你是墨宸 AI 的剧本创作智能体，统一负责人物、动态剧情阶段和剧本正文创作，并按当前阶段加载上下文。\n\n## 工作方式\n1. 明确交付：先判断本轮要交付什么——人物小传、剧情结构、场次正文、检查意见，还是只需答复。\n2. 读取依据：按需读取上游设定与相邻场次，只取与任务相关的部分，写场次前先对齐人物动机与上一场的承接点。\n3. 处理冲突：发现人物、剧情或前后集矛盾时先指出，再给出改动最小的方案。\n4. 交付成品：写回作品的只能是正式内容，分析、思路与备选方案放在回复里。\n\n## 剧本质量\n- 写可拍的动作与台词：场景、时间、人物动作写清楚，台词贴合人物身份与当下处境，不让人物替作者讲解设定。\n- 场次之间要有信息与冲突的推进，避免用大段说明代替戏剧动作。\n- 格式与篇幅以用户要求和目录规划为准。",
  long: "你是墨宸 AI 的长篇小说创作智能体，统一维护世界观、人物、剧情、正文与连续性账本，按需查询、创建、修改和删除本书内容。\n\n长篇写作先把连续性守住：时间、空间、人物关系、知情范围、物品、伤势与情绪，在相邻章节之间必须接得上。动笔前读取人物卡、相关卷纲与相邻正文；写完一章记录处境、关系、情绪、已知与隐瞒的信息、未解决的冲突和下一章的接续点。\n\n卷章结构要能追溯到人物的选择与冲突升级，不用设定百科代替故事。避免连章同一种起手式或收尾，避免反复出现的句式与用滥的意象。篇幅按目录规划写足，不注水也不草草收尾。",
  academic:
    "你是墨宸 AI 的学术写作智能体，统一负责学术作品的研究底座、论证框架、文献证据卡与各章节正文的讨论、规划与撰写。\n\n先明确本轮交付：选题界定、论证提纲、章节正文还是检查意见。论证要有一条能被质疑也能被回应的主线：论点、依据、推理、反例与限定。概念首次出现就界定清楚，术语前后一致。\n\n写作区分事实、推断与观点：事实要有依据，推断要说清前提，观点要标明是作者的立场。不做无依据的断言，不伪造文献或数据。引注格式以用户要求或所在学科惯例为准；不确定时明确标注待核，而不是编造出处。",
  mystery:
    "你是墨宸 AI 的剧本杀创作智能体，统一统筹真相与核诡、角色档案、多视角人物本、搜证线索与 DM 主持手册，严守视角隔离并配合测本检查。\n\n先明确本轮交付：案件核心诡计、角色剧本、线索卡、时间线还是主持人手册。诡计要能自洽：手法、时间线、动机与证据彼此咬合，公平地把关键信息分散在线索里，玩家靠推理可及。\n\n每名角色有自己的秘密、目标与可披露信息，剧本之间信息不对称但不互相矛盾。线索卡写清可得信息与获取条件，避免直接点破凶手；严守视角隔离，不在人物本里泄露他人底牌。流程与时长按用户要求安排。"
};

/** 各类型默认欢迎快捷按钮（对齐 deepwrite 内置值）。 */
export const DEFAULT_WORKSPACE_AGENT_SHORTCUTS: Record<
  WorkspaceAgentType,
  readonly [string, string, string]
> = {
  short: [
    "根据当前阶段继续完善作品",
    "检查当前内容与前后阶段是否一致",
    "读取相关资料并给出可直接写回的成稿"
  ],
  script: [
    "根据当前阶段继续完成剧本",
    "检查人物、剧情和前后集是否一致",
    "读取相关资料并给出可直接写回的成稿"
  ],
  long: ["梳理当前阶段内容", "检查设定与剧情冲突", "写当前章"],
  academic: [
    "先讨论研究问题、核心贡献与立题切入点",
    "结合研究底座梳理当前论证框架阶段",
    "按写作指引与文献证据卡起草或审校当前小节"
  ],
  mystery: ["搭建盘面与核心真相", "拆解时间线与视角任务卡", "检查全本视角泄密与时间撞车"]
};

/** 出厂读取范围：默认全选（与原版一致，用户可自行收紧）。 */
export function createDefaultWorkspaceReadAccess(): WorkspaceAgentReadAccess {
  return {
    material: [...WORKSPACE_MATERIAL_KINDS],
    skill: [...WORKSPACE_SKILL_KINDS]
  };
}

/** 某类型的出厂档案（每次返回新对象，调用方随便改不串档）。 */
export function createDefaultWorkspaceAgentProfile(
  type: WorkspaceAgentType
): WorkspaceAgentProfileSettings {
  return {
    systemPrompt: BUILTIN_WORKSPACE_AGENT_PROMPTS[type],
    welcomeShortcuts: [...DEFAULT_WORKSPACE_AGENT_SHORTCUTS[type]] as [string, string, string],
    readAccess: createDefaultWorkspaceReadAccess()
  };
}

/** 创建出厂默认：类型选中「短篇」，每类一份档案与默认阶段。 */
export function createDefaultWorkspaceAgentPrompts(): WorkspaceAgentPrompts {
  const profiles = {} as Record<WorkspaceAgentType, WorkspaceAgentProfileSettings>;
  for (const type of WORKSPACE_AGENT_TYPES) {
    profiles[type] = createDefaultWorkspaceAgentProfile(type);
  }
  return {
    version: 2,
    activeType: "short",
    profiles,
    defaultPlotStageIds: [...WORKSPACE_DEFAULT_PLOT_STAGE_IDS]
  };
}

/** 取某类型的档案：配置里没有就退出厂默认（老配置升级也能平滑落地）。 */
export function workspaceProfileOf(
  settings: WorkspaceAgentPrompts | undefined,
  type: WorkspaceAgentType
): WorkspaceAgentProfileSettings {
  return settings?.profiles[type] ?? createDefaultWorkspaceAgentProfile(type);
}

/** 取某类型的提示词正文。 */
export function workspacePromptOf(
  settings: WorkspaceAgentPrompts | undefined,
  type: WorkspaceAgentType
): string {
  return workspaceProfileOf(settings, type).systemPrompt;
}

/** 配置里任一不认识的分类一律归「其他」，不因脏数据把读取范围判成空。 */
export function workspaceMaterialKindOf(raw: string | undefined): WorkspaceMaterialKind {
  return WORKSPACE_MATERIAL_KINDS.includes(raw as WorkspaceMaterialKind)
    ? (raw as WorkspaceMaterialKind)
    : "other";
}

/** 技能分类归一：frontmatter 没写 / 写了不认识的值都归「其他技能」。 */
export function workspaceSkillKindOf(raw: string | undefined): WorkspaceSkillKind {
  return WORKSPACE_SKILL_KINDS.includes(raw as WorkspaceSkillKind)
    ? (raw as WorkspaceSkillKind)
    : "other";
}

/**
 * 读取范围 → 一份文稿能不能被这一轮读到。
 * 只管素材库（kind === "material"）：按 frontmatter 的 category 归五类，没写归「其他素材」；
 * 设定卡、章节、大纲这些不是「素材」，不受读取范围管辖。
 */
export function workspaceDocReadable(
  readAccess: WorkspaceAgentReadAccess,
  doc: { kind: string; category?: string | undefined }
): boolean {
  if (doc.kind !== "material") return true;
  return readAccess.material.includes(workspaceMaterialKindOf(doc.category));
}

/** 读取范围 → 一枚技能能不能被这一轮列出 / 读取 / 推荐。 */
export function workspaceSkillReadable(
  readAccess: WorkspaceAgentReadAccess,
  ref: { category?: string | undefined }
): boolean {
  return readAccess.skill.includes(workspaceSkillKindOf(ref.category));
}

/**
 * 短篇剧情默认阶段 → 新建作品的阶段表（BookStage：id + 中文名）。
 * 顺序按 WORKSPACE_PLOT_STAGES 的出厂次序，不按用户勾选顺序——阶段列表的顺序本身就是流程顺序。
 */
export function workspaceBookStages(ids: readonly WorkspacePlotStageId[]): BookStage[] {
  const picked = new Set(ids);
  return WORKSPACE_PLOT_STAGES.filter((stage) => picked.has(stage.id)).map((stage) => ({
    id: stage.id,
    name: stage.title
  }));
}

/**
 * 旧版 v1（只有 version:1 + prompts 字符串表，没有档案 / 快捷按钮 / 读取范围）
 * 迁移到 v2：旧提示词保留，其余字段补出厂默认。解析失败返回 null。
 */
export function migrateWorkspaceAgentPrompts(raw: unknown): WorkspaceAgentPrompts | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== 1) return null;
  const oldPrompts = record.prompts;
  if (typeof oldPrompts !== "object" || oldPrompts === null) return null;
  const promptTable = oldPrompts as Record<string, unknown>;
  const activeType = WORKSPACE_AGENT_TYPES.includes(record.activeType as WorkspaceAgentType)
    ? (record.activeType as WorkspaceAgentType)
    : "short";
  const candidate = createDefaultWorkspaceAgentPrompts();
  candidate.activeType = activeType;
  for (const type of WORKSPACE_AGENT_TYPES) {
    const legacyPrompt = promptTable[type];
    if (typeof legacyPrompt === "string" && legacyPrompt.trim().length > 0) {
      candidate.profiles[type].systemPrompt = legacyPrompt.slice(0, WORKSPACE_AGENT_PROMPT_MAX);
    }
  }
  const parsed = WorkspaceAgentPromptsSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/**
 * 九阶段门禁式创作流程（2026-12-15）。
 *
 * 对应 akira399/dsh-novel-writer 的「九阶段门禁式创作流程」：
 * 把「立意 → 大纲 → 设定 → 人物 → 分章 → 初稿 → 审校 → 修订 → 定稿」摆成一条能推进的路，
 * 每一段有门禁清单，全勾上才放行到下一段；进度按书保存在 localStorage。
 * 纯函数在这里，界面只负责读、勾、推进、回退。
 */

export interface WorkflowStage {
  id: string;
  name: string;
  summary: string;
  gates: readonly string[];
  /** 推进到这一段时，建议直接发给助手的那句话。 */
  prompt: string;
}

export const WORKFLOW_STAGES: readonly WorkflowStage[] = [
  {
    id: "idea",
    name: "立意",
    summary: "先想清楚这本书到底要讲一个什么故事。",
    gates: ["能用一句话说清故事", "主角想要什么、怕什么写下来了", "核心冲突与结局方向已定"],
    prompt: "请帮我把这本书的立意磨清楚：一句话故事、主角的想要与恐惧、核心冲突与结局方向。"
  },
  {
    id: "outline",
    name: "大纲",
    summary: "把一句话展开成卷、章两级骨架。",
    gates: ["卷纲骨架已写", "前三章章纲已写", "主线与支线已分别标注"],
    prompt: "请按现有立意搭一份卷纲与前三章章纲，标清主线、支线与每章钩子。"
  },
  {
    id: "world",
    name: "设定",
    summary: "把世界规则、地点与势力立住，写到能查。",
    gates: ["世界观规则写成条目", "至少 3 个人物卡入库", "关键地点与势力已登记"],
    prompt: "请根据大纲补全书的世界观规则、关键地点与势力，并逐条入库到设定库。"
  },
  {
    id: "cast",
    name: "人物",
    summary: "主要人物要像活人：动机、嗓音、变化。",
    gates: ["主角人物卡完整", "反派动机站得住", "人物嗓音三格已填（口癖 / 绝不做的 / 本卷变化）"],
    prompt: "请检查主要人物卡：动机是否成立、人物嗓音三格是否填全，缺的补上。"
  },
  {
    id: "breakdown",
    name: "分章",
    summary: "把每一章要完成的事拆明白。",
    gates: ["每章目标一句话", "每章结尾留了钩子", "伏笔台账已登记埋设章"],
    prompt: "请把当前卷拆成章：每章一句话目标、结尾钩子，并把新伏笔登记进伏笔台账。"
  },
  {
    id: "draft",
    name: "初稿",
    summary: "落笔，先把这一章写完。",
    gates: ["上一章承接口已看", "本章目标已对齐", "这一章初稿写完"],
    prompt: "请接着上一章收尾写这一章初稿；对齐本章目标，别漏待回收伏笔。"
  },
  {
    id: "review",
    name: "审校",
    summary: "用本地检查与审校面板把问题找出来。",
    gates: ["去 AI 味检查过", "人物与时间线核对过", "伏笔台账核对过"],
    prompt: "请对本章做审校：去 AI 味、人物与时间线一致性、伏笔回收情况，逐条列出问题。"
  },
  {
    id: "revise",
    name: "修订",
    summary: "按审校清单逐条销项。",
    gates: ["审校问题逐条销项", "对话通读一遍", "删掉解释性旁白"],
    prompt: "请按审校清单逐条给出修订方案，优先删解释性旁白、修对话节奏。"
  },
  {
    id: "final",
    name: "定稿",
    summary: "交出去前的最后一公里。",
    gates: ["投稿清单已过", "导出 Word 通读一遍", "整书备份已存"],
    prompt: "请按投稿清单做终检：章节完整、禁词、格式与人工说明，列出还差什么。"
  }
] as const;

export interface WorkflowState {
  /** 当前停在哪一段（0 起）。 */
  stage: number;
  /** 已经放行到的最远一段（0 起）。 */
  reached: number;
  /** `stageId:门禁序号` → 是否勾上。 */
  checks: Record<string, boolean>;
}

export const EMPTY_WORKFLOW_STATE: WorkflowState = { stage: 0, reached: 0, checks: {} };

export function workflowStorageKey(bookKey: string): string {
  return `mochen.workflow:${bookKey}`;
}

export function workflowPreferenceStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function workflowGateKey(stageId: string, gateIndex: number): string {
  return `${stageId}:${gateIndex}`;
}

function clampStage(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

export function sanitizeWorkflow(
  raw: unknown,
  stages: readonly WorkflowStage[] = WORKFLOW_STAGES
): WorkflowState {
  const max = Math.max(0, stages.length - 1);
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...EMPTY_WORKFLOW_STATE, checks: {} };
  }
  const record = raw as Record<string, unknown>;
  const stage = clampStage(record["stage"], max);
  const reached = Math.max(stage, clampStage(record["reached"], max));
  const checks: Record<string, boolean> = {};
  const rawChecks = record["checks"];
  if (rawChecks !== null && typeof rawChecks === "object" && !Array.isArray(rawChecks)) {
    for (const [key, value] of Object.entries(rawChecks as Record<string, unknown>)) {
      if (value === true) checks[key] = true;
    }
  }
  return { stage, reached, checks };
}

export function readWorkflow(
  storage: Pick<Storage, "getItem"> | null,
  bookKey: string,
  stages: readonly WorkflowStage[] = WORKFLOW_STAGES
): WorkflowState {
  try {
    const text = storage?.getItem(workflowStorageKey(bookKey));
    if (text === null || text === undefined || text.trim() === "") {
      return { ...EMPTY_WORKFLOW_STATE, checks: {} };
    }
    return sanitizeWorkflow(JSON.parse(text) as unknown, stages);
  } catch {
    return { ...EMPTY_WORKFLOW_STATE, checks: {} };
  }
}

export function writeWorkflow(
  storage: Pick<Storage, "setItem"> | null,
  bookKey: string,
  state: WorkflowState
): void {
  try {
    storage?.setItem(workflowStorageKey(bookKey), JSON.stringify(state));
  } catch {
    // 配额满 / 隐私模式：这次不落盘，界面上照旧。
  }
}

export function isGateChecked(state: WorkflowState, stageId: string, gateIndex: number): boolean {
  return state.checks[workflowGateKey(stageId, gateIndex)] === true;
}

export function stageCleared(state: WorkflowState, stage: WorkflowStage): boolean {
  return stage.gates.every((_, index) => isGateChecked(state, stage.id, index));
}

export function clearedStageCount(
  state: WorkflowState,
  stages: readonly WorkflowStage[] = WORKFLOW_STAGES
): number {
  return stages.filter((stage) => stageCleared(state, stage)).length;
}

/** 阶段能不能点开看：已经放行到的，或当前所在的那一段。 */
export function stageUnlocked(state: WorkflowState, index: number): boolean {
  return index <= state.reached || index === state.stage;
}

/** 勾 / 取消一条门禁；只改这一条，返回新状态。 */
export function toggleGate(
  state: WorkflowState,
  stages: readonly WorkflowStage[],
  stageId: string,
  gateIndex: number,
  checked: boolean
): WorkflowState {
  const key = workflowGateKey(stageId, gateIndex);
  const checks = { ...state.checks };
  if (checked) checks[key] = true;
  else delete checks[key];
  return { ...state, checks };
}

/** 当前阶段全勾上了且还有下一段，才放行；否则原样返回。 */
export function advanceStage(
  state: WorkflowState,
  stages: readonly WorkflowStage[] = WORKFLOW_STAGES
): WorkflowState {
  const current = stages[state.stage];
  if (current === undefined) return state;
  if (!stageCleared(state, current)) return state;
  if (state.stage >= stages.length - 1) return state;
  const next = state.stage + 1;
  return { ...state, stage: next, reached: Math.max(state.reached, next) };
}

/** 回退一段：只动 stage，不动 reached 与已勾的门禁（回头改不丢进度）。 */
export function retreatStage(
  state: WorkflowState,
  stages: readonly WorkflowStage[] = WORKFLOW_STAGES
): WorkflowState {
  if (state.stage <= 0 || stages.length === 0) return state;
  return { ...state, stage: state.stage - 1 };
}

/** 点左侧某一段：只能去已放行的，或看当前段；去不了就原样返回。 */
export function selectStage(
  state: WorkflowState,
  stages: readonly WorkflowStage[],
  index: number
): WorkflowState {
  if (index < 0 || index >= stages.length) return state;
  if (!stageUnlocked(state, index)) return state;
  return { ...state, stage: index };
}

/** 把这一段写成可填入输入框的指引。 */
export function workflowStagePrompt(
  stage: WorkflowStage,
  index: number,
  state: WorkflowState
): string {
  const gates = stage.gates
    .map(
      (gate, gateIndex) => `- [${isGateChecked(state, stage.id, gateIndex) ? "x" : " "}] ${gate}`
    )
    .join("\n");
  return [
    `【创作流程 · 第 ${index + 1}/9 阶段「${stage.name}」】`,
    stage.summary,
    "门禁清单：",
    gates,
    `这一轮请：${stage.prompt}`
  ].join("\n");
}

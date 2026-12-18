import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  WorkspaceAgentPromptsSchema,
  createDefaultWorkspaceAgentPrompts,
  migrateWorkspaceAgentPrompts,
  workspaceBookStages,
  type BookStage,
  type WorkspaceAgentPrompts,
  type WorkspaceAgentPromptsSnapshot,
  type WorkspaceAgentReadAccess
} from "@mochen/contracts";
import { defaultAtomicFs, writeFileAtomic, type AtomicWriteFs } from "@mochen/fs-store";
import { defaultPromptFor } from "./prompt-assembly.js";
import type { PromptContext } from "./prompt-assembly.js";
import type { ReadTextFile } from "./credential-store.js";
import { handleTrusted } from "./ipc-guard.js";

type Handler = (channel: string, fn: (...args: unknown[]) => void) => void;

export interface WorkspaceAgentPromptStore {
  read(): Promise<WorkspaceAgentPromptsSnapshot>;
  save(settings: WorkspaceAgentPrompts): Promise<void>;
  reset(): Promise<WorkspaceAgentPrompts>;
}

/**
 * 创作空间主智能体提示词的落盘真身（userData/config/workspace-agent-prompts.json）。
 *
 * 与 appearance-store 同一套容错：文件不存在 / 空 / 坏 JSON / 过不了 zod ⇒ 退出厂默认，
 * persisted:false 告诉渲染层「这份是内置默认，还没落过盘」。一份人设文字不值得挡在启动路上。
 */
export function createWorkspaceAgentPromptStore(deps: {
  dir: string;
  readFile?: ReadTextFile;
  fs?: AtomicWriteFs;
}): WorkspaceAgentPromptStore {
  const configFile = path.join(deps.dir, "config", "workspace-agent-prompts.json");
  const readText: ReadTextFile = deps.readFile ?? ((p) => readFile(p, "utf8"));
  const writeFs: AtomicWriteFs = deps.fs ?? defaultAtomicFs;

  async function read(): Promise<WorkspaceAgentPromptsSnapshot> {
    const fallback = createDefaultWorkspaceAgentPrompts();
    let raw: string;
    try {
      raw = await readText(configFile);
    } catch {
      return { persisted: false, settings: fallback };
    }
    if (raw.trim() === "") return { persisted: false, settings: fallback };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { persisted: false, settings: fallback };
    }
    const result = WorkspaceAgentPromptsSchema.safeParse(parsed);
    if (result.success) return { persisted: true, settings: result.data };
    const migrated = migrateWorkspaceAgentPrompts(parsed);
    if (migrated) return { persisted: true, settings: migrated };
    return { persisted: false, settings: fallback };
  }

  async function save(settings: WorkspaceAgentPrompts): Promise<void> {
    const parsed = WorkspaceAgentPromptsSchema.safeParse(settings);
    if (!parsed.success) {
      throw new Error("主智能体提示词没有保存：内容不合法。");
    }
    await writeFileAtomic(configFile, `${JSON.stringify(parsed.data, null, 2)}\n`, writeFs);
  }

  async function reset(): Promise<WorkspaceAgentPrompts> {
    const fresh = createDefaultWorkspaceAgentPrompts();
    await writeFileAtomic(configFile, `${JSON.stringify(fresh, null, 2)}\n`, writeFs);
    return fresh;
  }

  return { read, save, reset };
}

/**
 * 装配创作空间提示词的一整条：启动读一次、缓存当前选中类型的那份（给运行时拼 prompt），
 * 注册三条 trusted 通道，保存/复位后刷新缓存。index.ts 只调这一处，不在这里散落状态。
 */
export interface WorkspacePromptRuntime {
  current(): string;
  promptFor(context: PromptContext): string;
  /** 当前选中类型的读取范围（素材 / 技能四类），运行时过滤素材与技能的真身。 */
  readAccess(): WorkspaceAgentReadAccess;
  /** 新建作品要用的阶段（当前类型是短篇时按 defaultPlotStageIds；否则 null ⇒ 默认阶段）。 */
  newBookStages(): readonly BookStage[] | null;
}

export async function mountWorkspaceAgentPrompt(
  handle: Handler,
  dir: string
): Promise<WorkspacePromptRuntime> {
  const store = createWorkspaceAgentPromptStore({ dir });
  let settings = (await store.read()).settings;
  registerWorkspaceAgentPromptIpc(handle, store, (next) => {
    settings = next;
  });
  const current = () => settings.profiles[settings.activeType].systemPrompt;
  // 把当前人设塞进 PromptContext 再交给原有的拼装器——index.ts 只需把这一枚传给 agent，
  // 不必在 deps 里另开一格，也不动 agent-service 的既有链路。
  return {
    current,
    promptFor: (context: PromptContext) =>
      defaultPromptFor({ ...context, workspacePrompt: current() }),
    readAccess: () => settings.profiles[settings.activeType].readAccess,
    newBookStages: () =>
      settings.activeType === "short" ? workspaceBookStages(settings.defaultPlotStageIds) : null
  };
}

/** 三条通道：读（带 persisted）/ 整份写回 / 恢复出厂。 */
export function registerWorkspaceAgentPromptIpc(
  handle: Handler,
  store: WorkspaceAgentPromptStore,
  onChanged?: (next: WorkspaceAgentPrompts) => void
): void {
  handleTrusted(handle, IPC_CHANNELS.workspaceAgentPromptsGet, () => store.read());
  handleTrusted(handle, IPC_CHANNELS.workspaceAgentPromptsSave, async (_event, settings) => {
    const next = settings as WorkspaceAgentPrompts;
    await store.save(next);
    onChanged?.(next);
  });
  handleTrusted(handle, IPC_CHANNELS.workspaceAgentPromptsReset, async () => {
    const next = await store.reset();
    onChanged?.(next);
    return next;
  });
}

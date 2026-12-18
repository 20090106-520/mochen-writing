import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createDefaultWorkspaceAgentPrompts,
  IPC_CHANNELS,
  type WorkspaceAgentPrompts
} from "@mochen/contracts";
import { mountWorkspaceAgentPrompt } from "./workspace-agent-prompt-store.js";
import { trustedRendererEvent } from "./ipc-trust-fixture.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mochen-workspace-runtime-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function mount() {
  const registry = new Map<string, (...a: unknown[]) => unknown>();
  const runtime = await mountWorkspaceAgentPrompt((channel, fn) => registry.set(channel, fn), dir);
  const save = registry.get(IPC_CHANNELS.workspaceAgentPromptsSave)!;
  const ev = trustedRendererEvent();
  return { runtime, save, ev };
}

describe("mountWorkspaceAgentPrompt 运行时真消费四样配置", () => {
  it("readAccess 默认全选；newBookStages 用短篇默认三阶段（id + 中文名）", async () => {
    const { runtime } = await mount();
    expect(runtime.readAccess().material).toHaveLength(5);
    expect(runtime.readAccess().skill).toEqual(["general", "plot", "style", "other"]);
    expect(runtime.newBookStages()).toEqual([
      { id: "plot_design", name: "剧情设计" },
      { id: "intro_design", name: "导语设计" },
      { id: "plot_refine", name: "剧情细化" }
    ]);
  });

  it("保存后当场生效：改活跃类型 / 读取范围 / 默认阶段，运行时读到的都是新值", async () => {
    const { runtime, save, ev } = await mount();
    const next: WorkspaceAgentPrompts = createDefaultWorkspaceAgentPrompts();
    next.activeType = "script";
    next.profiles.script = {
      ...next.profiles.script,
      systemPrompt: "剧本专属人设",
      readAccess: { material: ["plot"], skill: ["style"] }
    };
    next.defaultPlotStageIds = ["outline"];
    await save(ev, next);
    expect(runtime.current()).toBe("剧本专属人设");
    expect(runtime.readAccess()).toEqual({ material: ["plot"], skill: ["style"] });
    // 非短篇类型：默认阶段配置是短篇专属，不回写新书阶段（交给默认阶段）。
    expect(runtime.newBookStages()).toBeNull();
  });

  it("仍是短篇但改了默认阶段：新书阶段按勾选顺序之外的出厂流程序给出", async () => {
    const { runtime, save, ev } = await mount();
    const next = createDefaultWorkspaceAgentPrompts();
    next.defaultPlotStageIds = ["outline", "worldbuilding"];
    await save(ev, next);
    expect(runtime.newBookStages()).toEqual([
      { id: "worldbuilding", name: "世界观" },
      { id: "outline", name: "大纲" }
    ]);
  });
});

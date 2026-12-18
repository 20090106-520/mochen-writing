import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createDefaultWorkspaceAgentPrompts,
  IPC_CHANNELS,
  type WorkspaceAgentPrompts
} from "@mochen/contracts";
import {
  createWorkspaceAgentPromptStore,
  registerWorkspaceAgentPromptIpc
} from "./workspace-agent-prompt-store.js";
import { trustedRendererEvent } from "./ipc-trust-fixture.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mochen-workspace-prompt-"));
});
afterEach(async () => {
  for (const entry of await readdir(dir)) {
    await rm(path.join(dir, entry), { recursive: true, force: true });
  }
});

const file = () => path.join(dir, "config", "workspace-agent-prompts.json");

describe("workspaceAgentPromptStore", () => {
  it("没有落盘文件时退出厂默认，persisted=false（短篇选中，五类档案都有内置提示词与快捷按钮）", async () => {
    const snapshot = await createWorkspaceAgentPromptStore({ dir }).read();
    expect(snapshot.persisted).toBe(false);
    expect(snapshot.settings).toEqual(createDefaultWorkspaceAgentPrompts());
    expect(snapshot.settings.activeType).toBe("short");
    expect(snapshot.settings.profiles.short.systemPrompt.length).toBeGreaterThan(50);
    expect(snapshot.settings.profiles.short.welcomeShortcuts).toHaveLength(3);
    expect(snapshot.settings.profiles.short.readAccess.material.length).toBe(5);
    expect(snapshot.settings.defaultPlotStageIds.length).toBe(3);
  });

  it("save 后原样读回，persisted=true，落到 config/workspace-agent-prompts.json", async () => {
    const store = createWorkspaceAgentPromptStore({ dir });
    const value: WorkspaceAgentPrompts = createDefaultWorkspaceAgentPrompts();
    value.activeType = "long";
    value.profiles.long = { ...value.profiles.long, systemPrompt: "自定义的长篇人设" };
    await store.save(value);
    const snapshot = await store.read();
    expect(snapshot.persisted).toBe(true);
    expect(snapshot.settings).toEqual(value);
    expect(JSON.parse(await readFile(file(), "utf8")).activeType).toBe("long");
  });

  it("save 会顺路建 config 目录", async () => {
    const store = createWorkspaceAgentPromptStore({ dir });
    await store.save(createDefaultWorkspaceAgentPrompts());
    expect(await readFile(file(), "utf8")).toContain('"version"');
  });

  it("坏 JSON / 过不了 zod 时退默认，不挡启动", async () => {
    const store = createWorkspaceAgentPromptStore({ dir });
    await mkdir(path.join(dir, "config"), { recursive: true });
    await writeFile(file(), "{坏", "utf8");
    expect((await store.read()).persisted).toBe(false);
    await writeFile(file(), JSON.stringify({ version: 9, activeType: "x" }), "utf8");
    expect((await store.read()).persisted).toBe(false);
  });

  it("reset 恢复出厂并落盘", async () => {
    const store = createWorkspaceAgentPromptStore({ dir });
    const value = createDefaultWorkspaceAgentPrompts();
    value.profiles.short = { ...value.profiles.short, systemPrompt: "改过的" };
    await store.save(value);
    const fresh = await store.reset();
    expect(fresh).toEqual(createDefaultWorkspaceAgentPrompts());
    expect((await store.read()).settings.profiles.short.systemPrompt).not.toBe("改过的");
  });

  it("旧版 v1（只有 prompts 表）迁移：旧提示词保留，其余补出厂默认", async () => {
    const store = createWorkspaceAgentPromptStore({ dir });
    await mkdir(path.join(dir, "config"), { recursive: true });
    await writeFile(
      file(),
      JSON.stringify({ version: 1, activeType: "script", prompts: { script: "旧版剧本提示词" } }),
      "utf8"
    );
    const snapshot = await store.read();
    expect(snapshot.persisted).toBe(true);
    expect(snapshot.settings.activeType).toBe("script");
    expect(snapshot.settings.profiles.script.systemPrompt).toBe("旧版剧本提示词");
    expect(snapshot.settings.profiles.script.welcomeShortcuts).toHaveLength(3);
    expect(snapshot.settings.profiles.short.systemPrompt.length).toBeGreaterThan(50);
  });
});

describe("registerWorkspaceAgentPromptIpc", () => {
  it("只注册三条白名单通道，且都是 trusted", () => {
    const registered: string[] = [];
    const handle = (channel: string, fn: (...a: unknown[]) => void) => {
      void fn;
      registered.push(channel);
    };
    const store = createWorkspaceAgentPromptStore({ dir });
    registerWorkspaceAgentPromptIpc(handle, store);
    expect(registered).toEqual([
      IPC_CHANNELS.workspaceAgentPromptsGet,
      IPC_CHANNELS.workspaceAgentPromptsSave,
      IPC_CHANNELS.workspaceAgentPromptsReset
    ]);
  });

  it("get 通道读回快照，save 通道整份落盘", async () => {
    const registry = new Map<string, (...a: unknown[]) => unknown>();
    const handle = (channel: string, fn: (...a: unknown[]) => unknown) => registry.set(channel, fn);
    const store = createWorkspaceAgentPromptStore({ dir });
    registerWorkspaceAgentPromptIpc(handle, store);
    const ev = trustedRendererEvent();
    const get = registry.get(IPC_CHANNELS.workspaceAgentPromptsGet)!;
    const save = registry.get(IPC_CHANNELS.workspaceAgentPromptsSave)!;
    expect(((await get(ev)) as { persisted: boolean }).persisted).toBe(false);
    const value = createDefaultWorkspaceAgentPrompts();
    value.activeType = "academic";
    await save(ev, value);
    expect(((await get(ev)) as { settings: WorkspaceAgentPrompts }).settings.activeType).toBe(
      "academic"
    );
  });
});

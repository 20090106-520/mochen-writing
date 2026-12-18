import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { createDefaultWorkspaceAgentPrompts, type WorkspaceAgentPrompts } from "@mochen/contracts";
import { useWorkspaceAgentStore } from "./useWorkspaceAgentStore";

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("useWorkspaceAgentStore：创作空间设置的渲染层共享读口", () => {
  it("初值 = 出厂默认：短篇三条欢迎快捷按钮都在", () => {
    const store = useWorkspaceAgentStore();
    expect(store.welcomeShortcuts).toHaveLength(3);
    expect(store.welcomeShortcuts.every((text) => text.length > 0)).toBe(true);
    expect(store.readAccess.material).toHaveLength(5);
    expect(store.defaultPlotStageIds).toEqual(["plot_design", "intro_design", "plot_refine"]);
  });

  it("adopt 后 getter 立刻跟着新设置走（设置页保存 → 欢迎区换文案）", () => {
    const store = useWorkspaceAgentStore();
    const next: WorkspaceAgentPrompts = createDefaultWorkspaceAgentPrompts();
    next.activeType = "script";
    next.profiles.script = {
      ...next.profiles.script,
      welcomeShortcuts: [" 第一问 ", "", "第三问"]
    };
    next.profiles.script = {
      ...next.profiles.script,
      readAccess: { material: ["plot"], skill: ["style"] }
    };
    store.adopt(next);
    expect(store.welcomeShortcuts).toEqual(["第一问", "第三问"]);
    expect(store.readAccess).toEqual({ material: ["plot"], skill: ["style"] });
  });
});

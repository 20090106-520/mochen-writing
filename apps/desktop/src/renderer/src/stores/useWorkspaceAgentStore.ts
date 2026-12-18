import { defineStore } from "pinia";
import {
  createDefaultWorkspaceAgentPrompts,
  workspaceProfileOf,
  type WorkspaceAgentProfileSettings,
  type WorkspaceAgentPrompts
} from "@mochen/contracts";

/**
 * 创作空间设置（主智能体档案）在渲染层的共享读口（2026-12-17）。
 *
 * 主进程那份是落盘真身（workspace-agent-prompts.json）；渲染层不止设置页要用它：
 * 空对话欢迎区要摆当前类型的三条欢迎快捷按钮。所以这里存一份最近一次读回的设置——
 * 设置页加载 / 保存 / 恢复默认都 `adopt` 进来，其它组件只读 getter，不各自再拉一次 IPC。
 *
 * 初值用出厂默认：还没加载完时欢迎区就按出厂三条显示，不会先空一块再跳出来。
 */
export const useWorkspaceAgentStore = defineStore("workspaceAgent", {
  state: () => ({
    settings: createDefaultWorkspaceAgentPrompts() as WorkspaceAgentPrompts,
    loaded: false,
    loading: false
  }),

  getters: {
    activeProfile(state): WorkspaceAgentProfileSettings {
      return workspaceProfileOf(state.settings, state.settings.activeType);
    },
    /** 空对话欢迎区的快捷提问：去空白、丢空条，最多三条（档案本身是定长三元组）。 */
    welcomeShortcuts(): string[] {
      return this.activeProfile.welcomeShortcuts
        .map((text) => text.trim())
        .filter((text) => text !== "");
    },
    readAccess(): WorkspaceAgentProfileSettings["readAccess"] {
      return this.activeProfile.readAccess;
    },
    defaultPlotStageIds(): WorkspaceAgentPrompts["defaultPlotStageIds"] {
      return this.settings.defaultPlotStageIds;
    }
  },

  actions: {
    /** 把一份设置收为当前值（设置页加载 / 保存后调；也供测试直接注入）。 */
    adopt(next: WorkspaceAgentPrompts): void {
      this.settings = next;
      this.loaded = true;
    },
    /** 首次需要时读一次主进程；读不到就保留出厂默认，不把设置故障变成界面空白。 */
    async ensureLoaded(): Promise<void> {
      if (this.loaded || this.loading) return;
      this.loading = true;
      try {
        const snapshot = await window.mochen.workspaceAgentPromptsGet();
        this.adopt(snapshot.settings);
      } catch {
        // 保留默认：欢迎区照常可用；设置页自己有错误提示。
      } finally {
        this.loading = false;
      }
    }
  }
});

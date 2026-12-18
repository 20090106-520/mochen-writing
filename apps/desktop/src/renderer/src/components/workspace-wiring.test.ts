import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, typeScriptSource } from "../utils/vue-source-reader";

/**
 * 三项「创作空间配置 → 真实界面 / 运行时」的接线守卫（2026-12-17）。
 * 配置落盘不等于功能存在：这里钉住读取方是否真的接上了。
 */
const centerScript = scriptSource("components/CenterColumn.vue");
const centerTpl = templateSource("components/CenterColumn.vue");
const shortcutsVue = templateSource("components/AgentWelcomeShortcuts.vue");
const shortcutsScript = scriptSource("components/AgentWelcomeShortcuts.vue");
const panelScript = scriptSource("components/CreationSpacePanel.vue");
const materialScript = scriptSource("components/MaterialPanel.vue");
const materialTpl = templateSource("components/MaterialPanel.vue");

describe("欢迎快捷按钮：设置 → 空对话欢迎区", () => {
  it("CenterColumn 读共享 store，并把三条按钮挂在空对话区域", () => {
    expect(centerScript).toContain("useWorkspaceAgentStore");
    expect(centerScript).toContain("workspace.ensureLoaded()");
    expect(centerScript).toContain("workspace.welcomeShortcuts");
    expect(centerTpl).toContain("<AgentWelcomeShortcuts");
    expect(centerTpl).toContain(':shortcuts="welcomeShortcuts"');
    // 点一下走既有预填通路（填进输入框、可改后再发），不绕过用户的发送权。
    expect(centerTpl).toContain('@pick="onPrefillFromTimeline"');
  });

  it("快捷按钮组件：只渲染非空条目，点击 emit pick", () => {
    expect(shortcutsVue).toContain('v-if="shortcuts.length > 0"');
    expect(shortcutsVue).toContain("agent-welcome-shortcut");
    expect(shortcutsVue).toContain("emit('pick', text)");
    expect(shortcutsScript).toContain("shortcuts: string[]");
  });

  it("设置页加载 / 保存都同步进共享 store（保存后欢迎区立刻换新文案）", () => {
    expect(panelScript).toContain("useWorkspaceAgentStore");
    expect(panelScript).toContain("workspace.adopt(snapshot.settings)");
    expect(panelScript).toContain("workspace.adopt(next)");
  });
});

describe("读取范围：素材库可分类，运行时真过滤", () => {
  it("素材库每篇可改分类，走既有 readDoc / writeDoc 通道并刷新清单", () => {
    expect(materialTpl).toContain("material-category-select");
    expect(materialTpl).toContain("WORKSPACE_MATERIAL_KIND_OPTIONS");
    expect(materialTpl).toContain("workspaceMaterialKindOf(doc.category)");
    expect(materialScript).toContain("setMaterialCategoryInContent");
    expect(materialScript).toContain("window.mochen.readDoc");
    expect(materialScript).toContain("window.mochen.writeDoc");
    expect(materialScript).toContain("book.refreshDocs()");
  });

  it("主进程装配 readGate 并交给 agent 服务（提示词装配 / 工具列表 / 直读都过闸）", () => {
    const index = typeScriptSource("../../main/index.ts");
    const service = typeScriptSource("../../main/agent-service.ts");
    const turn = typeScriptSource("../../main/turn-context.ts");
    const host = typeScriptSource("../../main/doc-tools-host.ts");
    const skillTools = typeScriptSource("../../main/doc-tools-skill.ts");
    expect(index).toContain("workspaceReadGate(skillFiles, workPrompt, service)");
    expect(index).toContain("readGate,");
    expect(service).toContain("docReadable: readGate?.docReadable");
    expect(service).toContain("docReadBlocked: readGate?.docReadBlocked");
    expect(service).toContain("visibleDocs(deps.book.current()?.docs ?? [])");
    expect(service).toContain("bookCountsOf(visibleDocs(current.docs))");
    expect(turn).toContain("deps.docReadable");
    expect(host).toContain("docReadBlocked");
    // 技能被范围挡下只走一道闸：闸门在 readSkill / readSkillFile 里抛专用错误，工具层认它回中文理由；
    // 不再另挂「先问被不被挡、再读一次」的预检查（每次工具调用会多扫一遍技能库）。
    expect(skillTools).toContain("isWorkspaceReadBlocked");
    expect(skillTools).not.toContain("skillReadBlocked");
    expect(host).not.toContain("skillReadBlocked");
    expect(service).not.toContain("skillReadBlocked");
  });

  it("技能工坊自己写的技能可选读取范围分类并写进 frontmatter", () => {
    const workshop = templateSource("components/SkillWorkshop.vue");
    const author = typeScriptSource("stores/useSkillAuthorStore.ts");
    const service = typeScriptSource("../../main/skill-author-service.ts");
    expect(workshop).toContain("author.draft.category");
    expect(workshop).toContain("WORKSPACE_SKILL_KIND_OPTIONS");
    expect(author).toContain("category: this.draft.category");
    expect(service).toContain("category: draft.category");
  });
});

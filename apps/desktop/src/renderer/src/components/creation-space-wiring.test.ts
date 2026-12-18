import { describe, expect, it } from "vitest";
import {
  scriptSource,
  styleSource,
  templateSource,
  typeScriptSource,
  vueSource
} from "../utils/vue-source-reader";

/**
 * 创作空间面板的接线契约（2026-12-17；同日按用户「不要和原来一模一样」做本仓化增强）。
 * .vue 不进类型程序也不进单测，数据流只能靠源码断言钉住。
 */
const panelScript = scriptSource("components/CreationSpacePanel.vue");
const panelTpl = templateSource("components/CreationSpacePanel.vue");
const pageTpl = templateSource("components/SettingsPage.vue");
const pageScript = scriptSource("components/SettingsPage.vue");
const util = typeScriptSource("utils/creation-space.ts");
const storeContract = typeScriptSource("../../../../../packages/contracts/src/ipc.ts");
const css = styleSource("settings-page.css");

describe("数据流：IPC 真接上，判定下沉", () => {
  it("组件只调 util 纯函数，不自己数字数 / 判脏 / 拼字数限制", () => {
    expect(panelScript).toContain("creationTabs()");
    expect(panelScript).toContain("activeProfile(");
    expect(panelScript).toContain("promptCountState(");
    expect(panelScript).toContain("saveBlockReasonAll(");
    expect(panelScript).toContain("hasUnsavedEdits(");
    expect(panelScript).toContain("isTypeDirty(");
    expect(panelScript).toContain("buildSaveSettings(");
    // 判定下沉：模板里不许出现字面数字数运算 / 上限常量。
    expect(panelTpl).not.toContain(".length");
    expect(panelTpl).not.toContain("200000");
  });

  it("IPC 从 window.mochen 走，save 后刷新 settings 并清草稿", () => {
    expect(panelScript).toContain("window.mochen.workspaceAgentPromptsGet()");
    expect(panelScript).toContain("window.mochen.workspaceAgentPromptsSave(next)");
    expect(panelScript).toContain("settings.value = next");
    expect(panelScript).toContain("drafts.value = {}");
    expect(panelScript).toContain("stageDraft.value = undefined");
  });

  it("契约层：RendererApi 声明了三条，IPC 通道表里也有三条", () => {
    expect(storeContract).toContain(
      "workspaceAgentPromptsGet(): Promise<WorkspaceAgentPromptsSnapshot>"
    );
    expect(storeContract).toContain("workspaceAgentPromptsSave(settings: WorkspaceAgentPrompts)");
    expect(storeContract).toContain("workspaceAgentPromptsReset(): Promise<WorkspaceAgentPrompts>");
  });
});

describe("界面：deepwrite 创作空间的全部要素（已按本仓习惯改造）", () => {
  it("头部是图标块 + 标题 + 说明 + 快捷键提示；「创作空间」大标题由设置页侧栏承担", () => {
    expect(pageScript).toContain('label: "创作空间"');
    expect(panelTpl).toContain("creation-hero-icon");
    expect(panelTpl).toContain("智能体设置");
    expect(panelTpl).toContain("配置主智能体提示词、欢迎快捷按钮，以及素材库和技能库读取范围。");
    expect(panelTpl).toContain("Ctrl / ⌘ + S 保存");
    expect(panelTpl).not.toContain("creation-eyebrow");
  });

  it("五类标签等宽可切换、当前类高亮，并带未保存脏点", () => {
    expect(panelTpl).toContain('v-for="tab in tabs"');
    expect(panelTpl).toContain("selectType(tab.type)");
    expect(panelTpl).toContain("is-active");
    expect(panelTpl).toContain("typeIsDirty(tab.type)");
    expect(panelTpl).toContain("creation-tab-dot");
    expect(panelScript).toContain("function typeIsDirty");
  });

  it("档案卡头（眉标 / 名称 / 职责）来自契约元数据", () => {
    expect(panelTpl).toContain("{{ meta.eyebrow }}");
    expect(panelTpl).toContain("{{ meta.label }}");
    expect(panelTpl).toContain("{{ meta.description }}");
    expect(panelScript).toContain("WORKSPACE_AGENT_PROFILE_META");
  });

  it("系统提示词卡有字符数状态、编辑框、保存与恢复默认", () => {
    expect(panelTpl).toContain("系统提示词");
    expect(panelTpl).toContain("{{ countState.label }}");
    expect(panelTpl).toContain("'is-over': countState.tone === 'over'");
    expect(panelTpl).toContain("'is-invalid': countState.tone === 'over'");
    expect(panelTpl).toContain("creation-prompt-input");
    expect(panelTpl).toContain('@input="onPromptInput"');
    expect(panelTpl).toContain("保存设置");
    expect(panelTpl).toContain("恢复默认");
  });

  it("往下翻的四块：欢迎快捷按钮 / 读取范围（素材库+技能库）/ 剧情默认阶段 / 操作条", () => {
    expect(panelTpl).toContain("欢迎快捷按钮");
    expect(panelTpl).toContain("空对话欢迎区显示的三个快捷提问。");
    expect(panelTpl).toContain("onShortcutInput(index, $event)");
    expect(panelTpl).toContain("creation-shortcut-index");
    expect(panelTpl).toContain("读取范围");
    expect(panelTpl).toContain("素材库");
    expect(panelTpl).toContain("技能库");
    expect(panelTpl).toContain("onAccessChange('material', option.id, $event)");
    expect(panelTpl).toContain("onAccessChange('skill', option.id, $event)");
    expect(panelTpl).toContain("onToggleAllAccess('material')");
    expect(panelTpl).toContain("onToggleAllAccess('skill')");
    expect(panelTpl).toContain("materialSelected");
    expect(panelTpl).toContain("skillSelected");
    expect(panelTpl).toContain("剧情默认阶段配置");
    expect(panelTpl).toContain("stageSummary");
    expect(panelTpl).toContain("onStageChange(stage.id, $event)");
    expect(panelTpl).toContain("creation-actions");
    expect(panelTpl).toContain("creation-card-index");
    expect(panelTpl).toContain('@click="reset"');
    expect(panelTpl).toContain('@click="discard"');
    expect(panelTpl).toContain('@click="save"');
  });

  it("本仓化增强：脏点 / 放弃修改 / 整库全选 / 跨类型保存 / 快捷键", () => {
    expect(panelScript).toContain("isAllAccessSelected(");
    expect(panelScript).toContain("setAllAccess(");
    expect(panelScript).toContain("accessSelectionCount(");
    expect(panelScript).toContain("accessTotals()");
    expect(panelScript).toContain("plotStageSummary(");
    expect(panelScript).toContain("function discard");
    expect(panelScript).toContain("drafts.value = {}");
    expect(panelScript).toContain('window.addEventListener("keydown", onKeydown)');
    expect(panelScript).toContain('window.removeEventListener("keydown", onKeydown)');
    expect(panelScript).toContain("event.ctrlKey || event.metaKey");
    expect(panelScript).toContain("drafts.value");
    expect(util).toContain("export function saveBlockReasonAll");
    expect(util).toContain("export function isTypeDirty");
    expect(util).toContain("export function setAllAccess");
  });

  it("保存按钮的可用性来自 util 的整份校验，不自己判", () => {
    expect(panelTpl).toContain(':disabled="!canSave || disabled"');
    expect(panelScript).toContain("const canSave = computed");
    expect(panelScript).toContain("saveBlockReasonAll(");
    expect(util).toContain("export function saveBlockReasonAll");
  });

  it("短篇才显示剧情默认阶段卡，读取范围与快捷按钮各类型都在", () => {
    expect(panelTpl).toContain("v-if=\"activeType === 'short'\"");
    expect(panelTpl).toContain("stageOptions");
    expect(panelScript).toContain("WORKSPACE_MATERIAL_KIND_OPTIONS");
    expect(panelScript).toContain("WORKSPACE_SKILL_KIND_OPTIONS");
  });
});

describe("接线：设置页挂上新页签", () => {
  it("SettingsPage 引入并挂载 CreationSpacePanel，且只在 creation 页签出现", () => {
    expect(pageScript).toContain('import CreationSpacePanel from "./CreationSpacePanel.vue"');
    expect(pageTpl).toContain("settingsTab === 'creation'");
    expect(pageTpl).toContain("<CreationSpacePanel");
  });

  it("样式落在 settings-page.css，组件里不写 <style>", () => {
    expect(vueSource("components/CreationSpacePanel.vue")).not.toContain("<style");
    expect(styleSource("settings-page.css")).toContain(".creation-prompt-input");
    expect(css).toContain(".creation-hero");
    expect(css).toContain(".creation-tab-dot");
    expect(css).toContain(".creation-tabs");
    expect(css).toContain(".creation-option-grid");
    expect(css).toContain(".creation-access-toggle");
    expect(css).toContain(".creation-switch");
    expect(css).toContain(".creation-actions");
    expect(css).toMatch(/\.creation-actions\s*\{[^}]*position:\s*sticky/s);
    // 吸附条要贴住滚动视口真底边：设置页容器原有 80px 底距会把 sticky 条顶高 80px，
    // 让条下面露出穿过去的内容——创作空间把这 80px 底距挪进自身。
    expect(css).toMatch(/\.settings-content:has\(\.creation-space\)\s*\{[^}]*padding-bottom:\s*0/s);
    expect(css).toMatch(/\.creation-space\s*\{[^}]*padding-bottom:\s*80px/s);
  });
});

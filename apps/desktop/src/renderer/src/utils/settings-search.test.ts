/**
 * 设置项搜索（2026-12-03）：从「只能过滤分类」升到「能按行名找到设置项」。
 *
 * 【钉两件事】
 * ① 搜索行为：同义词能命中，空查询不出结果，上限生效；
 * ② 索引与屏幕不许漂移：每条 title 必须能在对应面板源码里逐字找到——
 *    改标题忘了改索引，用户点进去会落到「找不到那一行」的静默失败。
 */
import { describe, expect, it } from "vitest";
import { vueSource } from "../utils/vue-source-reader";
import { SETTINGS_SEARCH_ENTRIES, searchSettings, settingEntryMatches } from "./settings-search";
import type { SettingsTab } from "../stores/layoutStore";

const PANEL_FILES: Record<SettingsTab, string> = {
  model: "components/ProviderSettings.vue",
  creation: "components/CreationSpacePanel.vue",
  agent: "components/AgentSettingsPanel.vue",
  memory: "components/MemoryPanel.vue",
  writing: "components/WritingPanel.vue",
  appearance: "components/AppearancePanel.vue",
  shortcuts: "components/HotkeysPanel.vue",
  goals: "components/WritingGoalSettingsPanel.vue",
  projects: "components/ProjectSettingsPanel.vue",
  webdav: "components/WebdavPanel.vue",
  backup: "components/SettingsTransferPanel.vue",
  about: "components/AboutPanel.vue"
};

describe("settingsSearch · 命中规则", () => {
  it("空查询不出结果（搜索框空着时侧栏仍是完整分类）", () => {
    expect(searchSettings("")).toEqual([]);
    expect(searchSettings("   ")).toEqual([]);
  });

  it("按用户记得住的名字命中：深色 → 显示模式，行距 → 编辑器行距，web_search → 联网", () => {
    expect(searchSettings("深色").map((entry) => entry.title)).toContain("显示模式");
    expect(searchSettings("行距").map((entry) => entry.title)).toContain("编辑器行距");
    expect(
      searchSettings("web_search").some((entry) => entry.tab === "agent"),
      "用户按参数名搜不到联网搜索"
    ).toBe(true);
  });

  it("行级名词也认：记住思考档、密码、后台杂活模型", () => {
    expect(searchSettings("记住思考").map((entry) => entry.title)).toContain("记住思考档");
    expect(searchSettings("密码").map((entry) => entry.title)).toContain("密码");
    expect(searchSettings("杂活").map((entry) => entry.title)).toContain("后台杂活模型");
  });

  it("一条都不沾的查询返回空，不拿分类关键词冒充结果", () => {
    expect(searchSettings("温度")).toEqual([]);
    expect(
      settingEntryMatches({ tab: "appearance", title: "显示模式", keywords: ["深色"] }, "温度")
    ).toBe(false);
  });

  it("结果有上限，不把侧栏撑爆", () => {
    expect(searchSettings("号").length).toBeLessThanOrEqual(8);
  });
});

describe("settingsSearch · 索引与面板不许漂移", () => {
  it("每一条 title 都能在对应面板源码里逐字找到", () => {
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      const source = vueSource(PANEL_FILES[entry.tab]);
      expect(source, `${entry.tab} · ${entry.title} 在面板里不存在`).toContain(entry.title);
    }
  });

  it("同一分类里没有重名条目（重名会永远只跳到第一行）", () => {
    const seen = new Set<string>();
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      const key = `${entry.tab}/${entry.title}`;
      expect(seen.has(key), `重复索引：${key}`).toBe(false);
      seen.add(key);
    }
  });
});

describe("SettingsPage · 结果列表与跳转接线", () => {
  const page = vueSource("components/SettingsPage.vue");

  it("查询非空时列结果，点一条切页 + 清空查询 + 找到那行", () => {
    expect(page).toContain('class="settings-find-results"');
    expect(page).toContain("goToResult(result)");
    expect(page).toContain('searchQuery.value = ""');
    expect(page).toContain("revealSetting(entry.title)");
  });

  it("选中分类也清空查询（修掉筛选残留）；回车开第一条、Esc 只清查询不关页", () => {
    expect(page).toMatch(/function selectCategory[\s\S]*?searchQuery\.value = ""/);
    // 2026-12-03：不用模板修饰符 .prevent（无条件执行会吃掉输入法选词那一键），
    // 单一入口里先过 imeOwnsKey 再 preventDefault。
    expect(page).toContain('@keydown="onSearchKeydown"');
    expect(page).toMatch(/function onSearchKeydown[\s\S]{0,220}imeOwnsKey\(event\)/);
    expect(page).toMatch(/event\.key === "Enter"[\s\S]{0,120}openFirstResult\(\)/);
    expect(page).toMatch(/event\.key === "Escape"[\s\S]{0,160}stopPropagation\(\)/);
  });

  it("找到的那一行要有落点：滚动到中间并短暂高亮", () => {
    expect(page).toContain('scrollIntoView({ block: "center" })');
    expect(page).toContain("settings-search-hit");
  });
});

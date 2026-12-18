<!-- 整页设置中心：骨架（侧栏分组导航 + 搜索过滤 + 内容区大标题）取自 deepwrite
     的 SettingsPage.vue，规模裁到本仓真实功能。
     页签真身仍是 layout.settingsTab（左栏入口 / Ctrl+, / /model 决定打开哪一页），
     关闭真身是 layout.showWorkspace（Esc 裁决链的 close-overlay 派到这里）。
  面板：模型 ProviderSettings / 智能体 AgentSettingsPanel / 外观 AppearancePanel /
  写作 WritingPanel / 快捷键 HotkeysPanel / 关于 AboutPanel。 -->
<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import AppIcon from "./AppIcon.vue";
import AgentSettingsPanel from "./AgentSettingsPanel.vue";
import CreationSpacePanel from "./CreationSpacePanel.vue";
import AppearancePanel from "./AppearancePanel.vue";
import HotkeysPanel from "./HotkeysPanel.vue";
import AboutPanel from "./AboutPanel.vue";
import ProviderSettings from "./ProviderSettings.vue";
import WritingPanel from "./WritingPanel.vue";
import WritingGoalSettingsPanel from "./WritingGoalSettingsPanel.vue";
import ProjectSettingsPanel from "./ProjectSettingsPanel.vue";
import MemoryPanel from "./MemoryPanel.vue";
import { useLayoutStore, type SettingsTab } from "../stores/layoutStore";
import { useSettingsDraftStore } from "../stores/useSettingsDraftStore";
import type { IconName } from "../types/icons";
import { showsSectionLabel } from "../utils/settings-nav";
import {
  SETTINGS_SEARCH_ENTRIES,
  searchSettings,
  settingEntryMatches,
  type SettingsSearchEntry
} from "../utils/settings-search";
import WebdavPanel from "./WebdavPanel.vue";
import SettingsTransferPanel from "./SettingsTransferPanel.vue";
import { imeOwnsKey } from "../utils/slash-commands";

const layout = useLayoutStore();
const { settingsTab } = storeToRefs(layout);
/** 会话草稿：只服务「这一次设置会话」，离开设置页整份清掉（见 store 顶部注释）。 */
const settingsDraft = useSettingsDraftStore();
/** 内容区是滚动容器（`.settings-content` 的 overflow-y: auto），切分类要回到顶部。 */
const contentEl = ref<HTMLElement>();

interface SettingsCategory {
  id: SettingsTab;
  label: string;
  icon: IconName;
  /** 搜索命中的补充关键词：只服务侧栏过滤，不与任何 store 文案重复。 */
  keywords: string;
}

interface SettingsSection {
  id: string;
  label: string;
  categories: SettingsCategory[];
}

const SECTIONS: SettingsSection[] = [
  {
    id: "preferences",
    label: "偏好",
    categories: [
      { id: "model", label: "模型配置", icon: "model", keywords: "baseURL 模型名 密钥 API 接口" },
      {
        id: "creation",
        label: "创作空间",
        icon: "pen",
        keywords: "智能体设置 系统提示词 短篇 剧本 长篇 学术写作 剧本杀 角色人设 主智能体"
      },
      {
        id: "agent",
        label: "智能体",
        icon: "bot",
        keywords:
          "权限档 写盘 只读 审批 提案 联网 搜索 web_search 默认 思考档 记忆 发送键 回车 Ctrl+Enter 换行"
      },
      {
        id: "memory",
        label: "AI 记忆",
        icon: "bot",
        keywords: "记忆 摘要 前情 人物状态 digest recap 全书 上下文"
      },
      {
        id: "writing",
        label: "写作",
        icon: "pen",
        keywords:
          "自动保存 静默窗 保存 间隔 落盘 手动 行距 编辑器 正文 疏朗 紧凑 字号 特大 拼写检查 波浪线 列宽 每行字数 宽 窄 自动行为 清空 输入框 送出 批准 提案"
      },
      {
        id: "appearance",
        label: "外观",
        icon: "sparkles",
        keywords: "主题 字体 浅色 深色 跟随系统 界面字号 代码字号 半透明 侧栏 毛玻璃 减少动效 动画"
      },
      {
        id: "shortcuts",
        label: "快捷键",
        icon: "keyboard",
        keywords: "键位 Esc Ctrl 发送 审批 改键 自定义"
      },
      {
        id: "goals",
        label: "写作目标",
        icon: "chart",
        keywords: "每日字数 每日时长 全书字数 连续天数 目标 进度 字数统计 写作目标环"
      },
      {
        id: "projects",
        label: "项目管理",
        icon: "folder",
        keywords: "多作品 切换 最近 项目 书架"
      },
      {
        id: "webdav",
        label: "远程备份",
        icon: "save",
        keywords: "WebDAV NAS 坚果云 Nextcloud 远程 备份 推送 整书"
      },
      {
        id: "backup",
        label: "设置备份",
        icon: "archive",
        keywords: "导出 导入 设置包 JSON 换机器 重装 偏好 迁移"
      }
    ]
  },
  {
    id: "about",
    label: "关于",
    categories: [
      { id: "about", label: "关于", icon: "archive", keywords: "版本 归属 许可 密钥存储" }
    ]
  }
];

const searchQuery = ref("");
const searching = computed(() => searchQuery.value.trim() !== "");
/** 设置项级结果（标题 + 同义词命中）；分类级过滤另算，两者叠加。 */
const searchResults = computed(() => searchSettings(searchQuery.value));

const CATEGORY_LABELS = new Map<SettingsTab, string>(
  SECTIONS.flatMap((section) =>
    section.categories.map((category) => [category.id, category.label] as const)
  )
);

function categoryLabel(id: SettingsTab): string {
  return CATEGORY_LABELS.get(id) ?? "设置";
}

/**
 * 侧栏过滤（2026-12-03 升级）：
 * 分类命中原先只看「标签 + keywords」；现在还要认「这个分类里有设置项命中索引」。
 * 于是搜「行距」时侧栏仍会留下写作页——结果列表点进去，页面也真的在那一页。
 */
const visibleSections = computed(() => {
  const query = searchQuery.value.trim();
  if (!query) return SECTIONS;
  const lower = query.toLocaleLowerCase();
  const hitTabs = new Set(
    SETTINGS_SEARCH_ENTRIES.filter((entry) => settingEntryMatches(entry, query)).map(
      (entry) => entry.tab
    )
  );
  return SECTIONS.map((section) => ({
    ...section,
    categories: section.categories.filter(
      (category) =>
        hitTabs.has(category.id) ||
        `${category.label} ${category.keywords}`.toLocaleLowerCase().includes(lower)
    )
  })).filter((section) => section.categories.length > 0);
});

const activeLabel = computed(() => categoryLabel(settingsTab.value));

function selectCategory(id: SettingsTab): void {
  // 选中分类即清空查询（2026-12-03）：原先前一次搜索留下的筛选会继续压着侧栏，
  // 点进来的那一页甚至可能不在列表里，返回时像「设置页坏了一半」。
  searchQuery.value = "";
  settingsTab.value = id;
}

/**
 * 搜索跳转：先切分类，等面板挂载后再按**文字**找到那一行，滚到中间并短暂高亮。
 *
 * 【为什么按文字找而不是给每一行挂 id】十个面板里几十行，逐行加锚点是一次大改，
 * 且新增行时容易忘记加；而标题本来就是屏幕上的真身，索引里也是它。
 * 找不到就什么都不做——不假装「已定位」。
 */
const SEARCH_HIT_CLASS = "settings-search-hit";
let hitTimer: number | null = null;

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function revealSetting(title: string): void {
  const root = contentEl.value;
  if (root === undefined) return;
  const candidates = root.querySelectorAll<HTMLElement>(
    "h1, h2, h3, strong, .appearance-field-label, .provider-utility-label"
  );
  const match = [...candidates].find((node) => normalizeText(node.textContent ?? "") === title);
  if (match === undefined) return;
  const host =
    match.closest<HTMLElement>(
      ".settings-item, .appearance-field, .provider-utility, .settings-card"
    ) ?? match;
  root
    .querySelectorAll<HTMLElement>(`.${SEARCH_HIT_CLASS}`)
    .forEach((node) => node.classList.remove(SEARCH_HIT_CLASS));
  if (hitTimer !== null) window.clearTimeout(hitTimer);
  host.classList.add(SEARCH_HIT_CLASS);
  host.scrollIntoView({ block: "center" });
  hitTimer = window.setTimeout(() => host.classList.remove(SEARCH_HIT_CLASS), 1800);
}

async function goToResult(entry: SettingsSearchEntry): Promise<void> {
  settingsTab.value = entry.tab;
  searchQuery.value = "";
  await nextTick();
  revealSetting(entry.title);
}

function openFirstResult(): void {
  const first = searchResults.value[0];
  if (first !== undefined) void goToResult(first);
}

/**
 * 搜索框的键（2026-12-03）：Enter 开第一条、Esc 只清查询。
 *
 * 【病灶】起初写成模板修饰符 `@keydown.enter.prevent` / `@keydown.esc.stop.prevent`——
 * `.prevent` 无条件执行，输入法正在选词时按回车选词会被吞掉（判据见 ime-guard-wiring）。
 *
 * 【判据】单一入口、先让输入法：`imeOwnsKey` 为真就整键放行；只有真按下才
 * preventDefault。Esc 仍然 stopPropagation——它只清查询，不该冒到「Esc 关设置页」那条链。
 */
function onSearchKeydown(event: KeyboardEvent): void {
  if (imeOwnsKey(event)) return;
  if (event.key === "Enter") {
    event.preventDefault();
    openFirstResult();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    searchQuery.value = "";
  }
}

/**
 * 切分类回到顶部（2026-12-03）。
 *
 * 【病灶】内容区 `.settings-content` 是滚动容器（`overflow-y: auto`），而分类切换只改了
 * `settingsTab`：从「模型配置」「远程备份」滚到底再切到「关于」，页面会停在半空，
 * 短的那一页甚至只剩空白——看上去像设置页没加载出来。
 *
 * 【判据】换分类 = 换一页，滚动位置跟着这一页从头开始；同一页内滚到哪儿不动
 * （watch 只在 settingsTab 变化时跑）。
 */
watch(settingsTab, () => {
  if (contentEl.value) contentEl.value.scrollTop = 0;
});

/** 离开设置页把会话草稿一起清掉：这里只做「关灯」，draft 的真身说明在 store 顶部。 */
onUnmounted(() => {
  settingsDraft.reset();
  if (hitTimer !== null) window.clearTimeout(hitTimer);
});
</script>

<template>
  <div class="settings-page" data-testid="settings-page">
    <aside class="settings-sidebar">
      <button
        class="settings-back"
        type="button"
        aria-label="返回工作台"
        @click="layout.showWorkspace()"
      >
        <AppIcon name="chevron" :size="14" />
        <span>返回工作台</span>
      </button>

      <div class="settings-search">
        <AppIcon name="search" :size="14" />
        <input
          v-model="searchQuery"
          type="search"
          placeholder="搜索设置"
          aria-label="搜索设置"
          @keydown="onSearchKeydown"
        />
      </div>

      <!-- 设置项级结果（2026-12-03）：点一条就切到那一页、滚到那一行并高亮一下。
           结果行清空查询后会收起，避免和下面过滤后的分类列表抢注意力。 -->
      <div
        v-if="searching && searchResults.length > 0"
        class="settings-find-results"
        aria-label="命中的设置项"
      >
        <button
          v-for="result in searchResults"
          :key="`${result.tab}-${result.title}`"
          class="settings-find-result"
          type="button"
          @click="goToResult(result)"
        >
          <span class="settings-find-result-title">{{ result.title }}</span>
          <span class="settings-find-result-tab">{{ categoryLabel(result.tab) }}</span>
        </button>
      </div>

      <nav class="settings-nav" aria-label="设置分类">
        <div v-for="section in visibleSections" :key="section.id" class="settings-section">
          <!-- 「关于」分组里只有一项、且也叫「关于」：再画一行同名标题，侧栏就读成了两层。
               判据在 utils/settings-nav.ts（纯函数，守卫可钉），这里只接线。 -->
          <strong v-if="showsSectionLabel(section)" class="settings-section-label">{{
            section.label
          }}</strong>
          <button
            v-for="category in section.categories"
            :key="category.id"
            class="settings-category"
            :class="{ 'is-active': settingsTab === category.id }"
            type="button"
            @click="selectCategory(category.id)"
          >
            <AppIcon :name="category.icon" :size="15" />
            <span>{{ category.label }}</span>
          </button>
        </div>
        <p v-if="visibleSections.length === 0" class="settings-search-empty">没有匹配的设置项</p>
      </nav>
    </aside>

    <main ref="contentEl" class="settings-content">
      <div class="settings-content-inner">
        <h1 class="settings-title">{{ activeLabel }}</h1>

        <ProviderSettings v-if="settingsTab === 'model'" />
        <CreationSpacePanel v-else-if="settingsTab === 'creation'" />
        <AgentSettingsPanel v-else-if="settingsTab === 'agent'" />
        <MemoryPanel v-else-if="settingsTab === 'memory'" />
        <WritingPanel v-else-if="settingsTab === 'writing'" />
        <AppearancePanel v-else-if="settingsTab === 'appearance'" />
        <HotkeysPanel v-else-if="settingsTab === 'shortcuts'" />
        <WritingGoalSettingsPanel v-else-if="settingsTab === 'goals'" />
        <ProjectSettingsPanel v-else-if="settingsTab === 'projects'" />
        <WebdavPanel v-else-if="settingsTab === 'webdav'" />
        <SettingsTransferPanel v-else-if="settingsTab === 'backup'" />
        <AboutPanel v-else-if="settingsTab === 'about'" />
      </div>
    </main>
  </div>
</template>

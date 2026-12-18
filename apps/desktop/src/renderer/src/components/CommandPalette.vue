<!-- 命令面板（2026-12-01）：Ctrl+K / 命令列表里的一枚入口。
     结构只有三层：搜索框、结果列表、空态。判定全在 utils/command-palette（模糊 + 高亮区间），
     动作都落到既有 store 方法上——面板自己不实现任何「跳转 / 换肤 / 导出」。 -->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { appearanceSkins } from "../composables/appearanceSkins";
import { patchSettingsWithSkin } from "../composables/appearanceSkinPreview";
import { useAppearanceStore } from "../stores/useAppearanceStore";
import { useBookStore } from "../stores/useBookStore";
import { useLayoutStore } from "../stores/layoutStore";
import { useMaterialStore } from "../stores/useMaterialStore";
import { BOOK_KIND_LABELS } from "../utils/book-kinds";
import { filterPalette, type PaletteEntry } from "../utils/command-palette";
import { pinyinKeywords } from "../utils/pinyin-keywords";

const emit = defineEmits<{ close: [] }>();

interface Entry extends PaletteEntry {
  run(): void;
}

const book = useBookStore();
const layout = useLayoutStore();
const appearance = useAppearanceStore();
const material = useMaterialStore();

const root = ref<HTMLElement>();
useModalFocus({ root, close: () => emit("close") });

const query = ref("");
const activeIndex = ref(0);
const searchInput = ref<HTMLInputElement | null>(null);

/** 命令：全部落在 store 已有的真动作上，没有一条是「点了没反应」的占位。 */
const commands: Entry[] = [
  {
    id: "cmd:settings",
    label: "打开设置",
    hint: "设置中心",
    group: "命令",
    keywords: "settings 偏好",
    run: () => layout.showSettings()
  },
  {
    id: "cmd:appearance",
    label: "外观设置",
    hint: "字号 · 皮肤 · 密度",
    group: "命令",
    keywords: "appearance 外观",
    run: () => layout.showSettings("appearance")
  },
  {
    id: "cmd:shortcuts",
    label: "快捷键指南",
    hint: "按键速查",
    group: "命令",
    keywords: "hotkeys 快捷键",
    run: () => layout.showSettings("shortcuts")
  },
  {
    id: "cmd:workspace",
    label: "回到工作台",
    hint: "对话 / 写作",
    group: "命令",
    keywords: "workspace 工作台",
    run: () => layout.showWorkspace()
  },
  {
    id: "cmd:skills",
    label: "技能库",
    hint: "中栏整页",
    group: "命令",
    keywords: "skills",
    run: () => layout.showCenter("skills")
  },
  {
    id: "cmd:plugins",
    label: "插件",
    hint: "中栏整页",
    group: "命令",
    keywords: "plugins",
    run: () => layout.showCenter("plugins")
  },
  {
    id: "cmd:skins",
    label: "皮肤广场",
    hint: "换一套配色",
    group: "命令",
    keywords: "skins 皮肤",
    run: () => layout.showCenter("skins")
  },
  {
    id: "cmd:immersive",
    label: layout.immersive ? "退出沉浸模式" : "进入沉浸模式",
    hint: "收起导航与中栏，只留正文",
    group: "命令",
    keywords: "immersive 专注 沉浸",
    run: () => layout.toggleImmersive()
  },
  {
    id: "cmd:left-pane",
    label: layout.leftCollapsed ? "展开左栏" : "收起左栏",
    hint: "导航与文稿树",
    group: "命令",
    keywords: "sidebar 左栏",
    run: () => layout.togglePane("left")
  },
  {
    id: "cmd:right-pane",
    label: layout.rightCollapsed ? "展开右栏" : "收起右栏",
    hint: "正文 / 浏览 / 资料",
    group: "命令",
    keywords: "sidebar 右栏",
    run: () => layout.togglePane("right")
  },
  {
    id: "cmd:export",
    label: "导出作品",
    hint: "Markdown / HTML / EPUB",
    group: "命令",
    keywords: "export 导出",
    run: () => layout.openExport()
  },
  {
    id: "cmd:word-count",
    label: "字数统计",
    hint: "整本字数面板",
    group: "命令",
    keywords: "word count 字数",
    run: () => layout.openWordCount()
  },
  {
    id: "cmd:chapter-status",
    label: "章节状态",
    hint: "存稿仪表",
    group: "命令",
    keywords: "chapter status 存稿",
    run: () => layout.openChapterStatus()
  },
  {
    id: "cmd:trash",
    label: "回收站",
    hint: "找回误删的章节与设定",
    group: "命令",
    keywords: "trash 回收站 删除 恢复",
    run: () => layout.openTrash()
  },
  {
    id: "cmd:story-bible",
    label: "设定库",
    hint: "人物 · 势力 · 地点",
    group: "命令",
    keywords: "bible 设定",
    run: () => layout.requestStoryBible()
  },
  {
    id: "cmd:materials",
    label: "素材库面板",
    hint: "在右栏打开素材",
    group: "命令",
    keywords: "materials 素材",
    run: () => {
      layout.showWorkspace();
      layout.setPaneCollapsed("right", false);
      material.toggle();
    }
  },
  {
    // 灵感卡（2026-12-15）：入口在左栏「更多」组，这里给键盘留一条近路（Ctrl+K →「灵感」）。
    // 走的是同一条事件通路，App.vue 那头只认 `mochen:open-inspiration-cards` 一个写者。
    id: "cmd:inspiration-cards",
    label: "灵感卡",
    hint: "描写卡 · 桥段卡：挑一张填进输入框",
    group: "命令",
    keywords: "inspiration cards 灵感 描写 桥段",
    run: () => window.dispatchEvent(new Event("mochen:open-inspiration-cards"))
  },
  {
    id: "cmd:free-model",
    label: "免费模型",
    hint: "开关：用免费模型 / 切回别的模型",
    group: "命令",
    keywords: "free model 免费 模型 网关 toggle 开关",
    run: () => window.dispatchEvent(new Event("mochen:open-free-model"))
  },
  {
    id: "cmd:prewrite",
    label: "开写前取齐",
    hint: "承接口 · 伏笔 · 人物卡 · 用语规范",
    group: "命令",
    keywords: "prewrite 开写前 取齐 承接口 用语规范",
    run: () => window.dispatchEvent(new Event("mochen:open-prewrite"))
  },
  {
    id: "cmd:workflow",
    label: "九阶段创作流程",
    hint: "门禁式推进：立意 → 定稿",
    group: "命令",
    keywords: "workflow 流程 九阶段 门禁 大纲",
    run: () => window.dispatchEvent(new Event("mochen:open-workflow"))
  },
  {
    id: "cmd:critique",
    label: "审校 · 考据",
    hint: "本地读数 · 去 AI 味 · 待考线索",
    group: "命令",
    keywords: "critique review 审校 考据 校对 考据清单",
    run: () => window.dispatchEvent(new Event("mochen:open-critique"))
  },
  {
    id: "cmd:setting-memory",
    label: "设定记忆复核",
    hint: "久未出场 / 从未出现的设定",
    group: "命令",
    keywords: "memory setting 记忆 设定 遗忘 出场 复核",
    run: () => window.dispatchEvent(new Event("mochen:open-setting-memory"))
  },
  {
    id: "cmd:import-chat",
    label: "导入聊天记录",
    hint: "旧对话 → 素材库",
    group: "命令",
    keywords: "chat import 聊天 对话 导入 微信 qq json",
    run: () => window.dispatchEvent(new Event("mochen:open-chat-import"))
  },
  {
    id: "cmd:ocr-import",
    label: "参考图转设定",
    hint: "参考图 OCR → 设定描述",
    group: "命令",
    keywords: "ocr image 截图 识图 识别 参考图 设定",
    run: () => window.dispatchEvent(new Event("mochen:open-ocr-import"))
  }
];

const allEntries = computed<Entry[]>(() => {
  const chapters: Entry[] = book.docs
    .filter((doc) => doc.kind === "chapter")
    .map((doc) => ({
      id: `doc:${doc.relPath}`,
      label: doc.title,
      hint: `${BOOK_KIND_LABELS.chapter} · ${doc.relPath}`,
      group: "章节",
      // 2026-12-02：中文标题补上全拼与首字母，打「chaosheng」也能摸到「潮声」（pinyin-pro）。
      keywords: `${doc.relPath} ${pinyinKeywords(doc.title)}`,
      run: () => {
        layout.showWorkspace();
        layout.setPaneCollapsed("right", false);
        void book.openDocTab(doc.relPath);
      }
    }));
  const materials: Entry[] = book.docs
    .filter((doc) => doc.kind === "material")
    .map((doc) => ({
      id: `material:${doc.relPath}`,
      label: doc.title,
      hint: "素材 · 打开浏览",
      group: "素材",
      // 2026-12-02：中文标题补上全拼与首字母，打「chaosheng」也能摸到「潮声」（pinyin-pro）。
      keywords: `${doc.relPath} ${pinyinKeywords(doc.title)}`,
      run: () => {
        layout.showWorkspace();
        layout.setPaneCollapsed("right", false);
        book.browse(doc);
      }
    }));
  const skins: Entry[] = appearanceSkins.map((skin) => ({
    id: `skin:${skin.id}`,
    label: skin.label,
    hint: skin.tagline,
    group: "皮肤",
    keywords: `${skin.origin} ${skin.id}`,
    run: () => {
      void appearance.update(patchSettingsWithSkin(appearance.settings, skin));
    }
  }));
  return [...commands, ...chapters, ...materials, ...skins];
});

const matches = computed(() => filterPalette(allEntries.value, query.value, 60));

watch(matches, (list) => {
  if (activeIndex.value > list.length - 1) activeIndex.value = Math.max(0, list.length - 1);
});

function move(delta: number): void {
  const count = matches.value.length;
  if (count === 0) return;
  activeIndex.value = (activeIndex.value + delta + count) % count;
}

function run(index: number): void {
  const match = matches.value[index];
  if (!match) return;
  // 先关面板再跑动作：动作可能把焦点搬走（打开设置页 / 换纸面），
  // 反过来会让 useModalFocus 的「焦点还给开它的人」把焦点又拽回已经关掉的面板里。
  emit("close");
  match.entry.run();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    move(1);
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    move(-1);
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    run(activeIndex.value);
  }
}

interface Segment {
  text: string;
  hit: boolean;
}

function segmentsOf(match: { entry: PaletteEntry; ranges: number[] }): Segment[] {
  const chars = Array.from(match.entry.label);
  if (match.ranges.length === 0) return [{ text: match.entry.label, hit: false }];
  const hits = new Set(match.ranges);
  const out: Segment[] = [];
  chars.forEach((char, index) => {
    const hit = hits.has(index);
    const last = out.at(-1);
    if (last && last.hit === hit) last.text += char;
    else out.push({ text: char, hit });
  });
  return out;
}

function focusInput(): void {
  searchInput.value?.focus();
}

defineExpose({ focusInput });
</script>

<template>
  <div class="command-palette-overlay" @mousedown.self="emit('close')">
    <div
      ref="root"
      class="command-palette"
      role="dialog"
      aria-modal="true"
      aria-label="命令面板"
      tabindex="-1"
    >
      <div class="command-palette-search">
        <AppIcon name="search" :size="16" />
        <input
          ref="searchInput"
          v-model="query"
          type="text"
          class="command-palette-input"
          placeholder="搜索章节、素材、皮肤或命令…"
          aria-label="搜索命令"
          autocomplete="off"
          spellcheck="false"
          @keydown="onKeydown"
        />
        <kbd class="command-palette-kbd">Esc</kbd>
      </div>

      <ul v-if="matches.length > 0" class="command-palette-list" role="listbox">
        <li v-for="(match, index) in matches" :key="match.entry.id" class="command-palette-item">
          <button
            class="command-palette-row"
            :class="{ 'is-active': index === activeIndex }"
            type="button"
            role="option"
            :aria-selected="index === activeIndex"
            @mouseenter="activeIndex = index"
            @mousedown.prevent
            @click="run(index)"
          >
            <span class="command-palette-label">
              <span
                v-for="(segment, segmentIndex) in segmentsOf(match)"
                :key="segmentIndex"
                :class="{ 'is-hit': segment.hit }"
                >{{ segment.text }}</span
              >
            </span>
            <span class="command-palette-hint">{{ match.entry.hint }}</span>
            <span class="command-palette-group">{{ match.entry.group }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="command-palette-empty">没有匹配的条目</p>

      <footer class="command-palette-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
        <span><kbd>Enter</kbd> 执行</span>
        <span><kbd>Esc</kbd> 关闭</span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.command-palette-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  background: color-mix(in srgb, var(--theme-foreground, #1a1c1f) 24%, transparent);
  backdrop-filter: blur(6px);
  z-index: var(--z-drawer);
}

.command-palette {
  width: 620px;
  max-width: calc(100vw - 48px);
  max-height: min(70vh, 560px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-panel);
  background: var(--surface-dialog, var(--surface-raised));
  box-shadow: var(--shadow-dialog, var(--shadow-lg));
  color: var(--text-primary);
}

.command-palette-search {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line-soft);
  color: var(--text-tertiary);
}

.command-palette-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--control-font-lg);
  outline: none;
}

.command-palette-input::placeholder {
  color: var(--text-tertiary);
}

.command-palette-kbd,
.command-palette-foot kbd {
  padding: 1px 6px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: var(--surface-raised);
  color: var(--text-tertiary);
  font-size: var(--control-font-sm);
  font-family: inherit;
}

.command-palette-list {
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  scrollbar-width: thin;
  list-style: none;
}

.command-palette-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: var(--control-h-menu);
  padding: 0 10px;
  border: none;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text-secondary);
  text-align: left;
  cursor: pointer;
}

.command-palette-row.is-active {
  background: var(--surface-selected, var(--surface-hover));
  color: var(--text-primary);
}

.command-palette-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.command-palette-label {
  overflow: hidden;
  font-size: var(--control-font-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-palette-label .is-hit {
  color: var(--accent);
  font-weight: 620;
}

.command-palette-hint {
  max-width: 260px;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: var(--control-font-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-palette-group {
  padding: 1px 7px;
  border-radius: var(--radius-control);
  background: var(--surface-raised);
  color: var(--text-tertiary);
  font-size: var(--control-font-sm);
  white-space: nowrap;
}

.command-palette-empty {
  margin: 0;
  padding: 28px 16px;
  color: var(--text-tertiary);
  font-size: var(--control-font-lg);
  line-height: var(--leading-body);
  text-align: center;
}

.command-palette-foot {
  display: flex;
  gap: 16px;
  padding: 9px 16px;
  border-top: 1px solid var(--line-soft);
  color: var(--text-tertiary);
  font-size: 0.714286rem;
}
</style>

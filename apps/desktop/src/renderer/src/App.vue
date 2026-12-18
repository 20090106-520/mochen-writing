<!-- 三栏壳：DOM 结构与类名取自 deepwrite的 WorkspaceShell.vue
     docs/ATTRIBUTION.md -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import type { AppearanceColorScheme } from "@mochen/contracts";
import LeftSidebar from "./components/LeftSidebar.vue";
import PaneEdgeToggle from "./components/PaneEdgeToggle.vue";
import CenterColumn from "./components/CenterColumn.vue";
import DocumentPane from "./components/DocumentPane.vue";
import SaveConflictDialog from "./components/SaveConflictDialog.vue";
import NewBookDialog from "./components/NewBookDialog.vue";
import ImportTxtDialog from "./components/ImportTxtDialog.vue";
import SettingsPage from "./components/SettingsPage.vue";
import ExtensionsPage from "./components/ExtensionsPage.vue";
import SkinGalleryPage from "./components/SkinGalleryPage.vue";
// 壁纸层（2026-12-14）：用户自己那张图垫在整窗最底下；它是 `.desktop-shell` 的第一个子元素，
// 也是唯一一个负 z 层的子元素（见 styles/wallpaper.css）。
import WallpaperLayer from "./components/WallpaperLayer.vue";
import { applyAppearanceThemeToDocument } from "./composables/appearanceThemeRuntime";
import { effectiveSettings } from "./composables/appearanceSkinPreview";
import { useGlobalHotkeys } from "./composables/useHotkeys";
import type { PanelShortcutId } from "./utils/hotkeys";
import { useAppearanceStore } from "./stores/useAppearanceStore";
import { useSkinBrowseStore } from "./stores/useSkinBrowse";
import { useBookStore } from "./stores/useBookStore";
import { useReferenceMenuStore } from "./stores/useReferenceMenuStore";
import { useFindReplaceStore } from "./stores/useFindReplaceStore";
import { useWallpaperStore } from "./stores/useWallpaperStore";
import { resolveColorScheme } from "./utils/appearance-scheme";
import { applyWallpaperToDocument } from "./utils/wallpaper";
import {
  applyReducedMotion,
  loadReducedMotion,
  motionPreferenceStorage
} from "./utils/motion-preference";
import { RIGHT_PANE_MIN, rightPaneWidthKey, useLayoutStore } from "./stores/layoutStore";
import {
  shouldAutoCollapseRightPaneWithoutBook,
  shouldAutoCollapseRightPaneWithoutDoc
} from "./stores/layoutStore";
import { runViewTransition } from "./utils/view-transition";
import {
  panelsToDismiss,
  type FullscreenFlags,
  type FullscreenPanelKey
} from "./utils/fullscreen-panel-exclusivity";
import SearchPanel from "./components/SearchPanel.vue";
import NotesPanel from "./components/NotesPanel.vue";
import WordCountPanel from "./components/WordCountPanel.vue";
import ChapterInventoryPanel from "./components/ChapterInventoryPanel.vue";
import ExportDialog from "./components/ExportDialog.vue";
import TrashPanel from "./components/TrashPanel.vue";
import PromptTemplatePanel from "./components/PromptTemplatePanel.vue";
import OutlinePanel from "./components/OutlinePanel.vue";
import NotificationToast from "./components/NotificationToast.vue";
import TooltipLayer from "./components/TooltipLayer.vue";
import OnboardingGuide from "./components/OnboardingGuide.vue";
import WritingGoalPanel from "./components/WritingGoalPanel.vue";
import StoryBiblePanel from "./components/StoryBiblePanel.vue";
import SceneCardPanel from "./components/SceneCardPanel.vue";
// 灵感卡（2026-12-15）：描写卡 · 桥段卡，入口在左栏「更多」组（与场景卡片同组）。
import InspirationCardPanel from "./components/InspirationCardPanel.vue";
// 开写前取齐 / 九阶段流程 / 审校考据（2026-12-15）：入口都在左栏「更多」组，走各自事件。
import PrewritePanel from "./components/PrewritePanel.vue";
import WorkflowPanel from "./components/WorkflowPanel.vue";
import CritiquePanel from "./components/CritiquePanel.vue";
// 设定记忆复核（2026-12-15）：扫全书章节找从未出现 / 久未露面的设定，入口同样在左栏「更多」组。
import SettingMemoryPanel from "./components/SettingMemoryPanel.vue";
// 免费模型（2026-12-16）：开关 + 内嵌的 Our Free Model 页面，入口在左栏「更多」组。
import FreeModelPanel from "./components/FreeModelPanel.vue";
// 朱雀 AI 文本检测（2026-12-16）：从独立窗改成主窗口里的内嵌面板，入口在左栏「扩展 · AI 味检测」。
import ZhuquePanel from "./components/ZhuquePanel.vue";
// 导入聊天记录（2026-12-15）：父级 v-if 挂载的对话框，走 `mochen:open-chat-import` 事件。
import ChatImportDialog from "./components/ChatImportDialog.vue";
// 参考图 OCR 转设定（2026-12-15）：父级 v-if 挂载的对话框，走 `mochen:open-ocr-import` 事件。
import OcrImportDialog from "./components/OcrImportDialog.vue";
import CommandPalette from "./components/CommandPalette.vue";
import BootSplash from "./components/BootSplash.vue";
import { useWritingGoalStore } from "./stores/useWritingGoalStore";
import { useNotificationStore } from "./stores/useNotificationStore";
import { createWritingBaseline } from "./utils/goal-baseline";
import { onDocWritten } from "./utils/doc-write-bus";
import { threadKeyFor, useAgentStore } from "./stores/useAgentStore";

const layout = useLayoutStore();
const appearance = useAppearanceStore();
const book = useBookStore();
const referenceMenu = useReferenceMenuStore();
const findReplace = useFindReplaceStore();
// 壁纸：偏好（dim/blur/开不开）住 localStorage，图住在应用数据目录，两者都由这个 store 汇合。
const wallpaper = useWallpaperStore();
const notif = useNotificationStore();
const sceneCardsOpen = ref(false);
/** 灵感卡面板（2026-12-15）：写者只有 `mochen:open-inspiration-cards` 那一枚 */
const inspirationCardsOpen = ref(false);
/** 开写前取齐 / 九阶段流程 / 审校考据（2026-12-15）：各自一枚事件写者，同进整屏互斥。 */
const prewriteOpen = ref(false);
const workflowOpen = ref(false);
const critiqueOpen = ref(false);
const settingMemoryOpen = ref(false);
const freeModelOpen = ref(false);
const zhuqueOpen = ref(false);
const chatImportOpen = ref(false);
const ocrImportOpen = ref(false);
// 皮肤广场的浏览态（筛选 / 整窗预览 / 并排对比）。这里只读它**预览中了哪一套**，
// 因为「把皮肤刷到 <html> 上」的作者只有下面这一个 applyTheme（5-㊷）。
const skinBrowse = useSkinBrowseStore();
const { settings } = storeToRefs(appearance);
const {
  currentView,
  centerView,
  desktopShell,
  shellClasses,
  shellStyle,
  leftCollapsed,
  rightCollapsed,
  rightPaneWidth,
  newBookOpen
} = storeToRefs(layout);

function prefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolvedScheme(): AppearanceColorScheme {
  return resolveColorScheme(settings.value.mode, prefersDark());
}

// 上一刷到 <html> 上的配色键；null = 首刷不淡（换字号/字体这类连续微调不该触发交叉淡）。
let lastPaintedSkinKey: string | null = null;

// 「整套配色换掉没有」的唯一判据：明暗 / 皮肤 id / 画面层，三样任一变了才算换了一套。
function skinPaintKey(
  scheme: AppearanceColorScheme,
  view: ReturnType<typeof effectiveSettings>
): string {
  return `${scheme}|${view[scheme].skin}|${view[scheme].art}`;
}

function applyTheme(): void {
  const scheme = resolvedScheme();
  // 刷的是该显示的那份设置（预览中是预览那套）；预览不落盘，退出预览走同一条通路回到真身。
  const view = effectiveSettings(settings.value, skinBrowse.previewSkin);
  const paint = (): void => {
    applyAppearanceThemeToDocument({
      scheme,
      theme: view[scheme],
      uiFontFamily: view.uiFontFamily,
      editorFontFamily: view.editorFontFamily,
      density: view.density,
      liquidGlass: view.liquidGlass,
      liquidGlassIntensity: view.liquidGlassIntensity
    });
  };
  const key = skinPaintKey(scheme, view);
  const previous = lastPaintedSkinKey;
  lastPaintedSkinKey = key;
  // 首刷没有「旧样子」可淡；同一套再刷一次（预览内部切页签之类）也不必淡。
  if (previous === null || previous === key) {
    paint();
    return;
  }
  // 换配色走的是视图过渡那**同一个真身**：DOM 一点没动，只有 `<html>` 上的 token 变，
  // 于是 root 与三处命名元素各自把新旧两张快照交叉淡一遍 = 整窗换色而不是「啪地一下」。
  runViewTransition(paint);
}

// 把壁纸刷到 <html> 上：唯一作者是这里（写 data-wallpaper 与三枚 --wp-*），不并入 applyTheme。
function paintWallpaper(): void {
  applyWallpaperToDocument(document.documentElement, wallpaper.prefs, wallpaper.dataUrl);
}

const rightPaneMax = computed(() => layout.writingRightPaneViewModel.maxWidth);

// 全局 keydown 的唯一监听（裁定 G5）住在这里——设置中心整页化后 CenterColumn 会被卸载，
// 监听若还挂在那里，设置页里 Ctrl+, 与 Esc 全数失灵。上移到 App = 装配位置变化，不是第二处监听。
// 两条「有落点才生效」的判定也在这里（装配层），因为落点这个事实的真身全在这份模板与 store 上：
// `/` 的行内引用菜单挂在 CenterColumn 的输入卡里，`Ctrl+F` 的面板挂在 DocumentPane 里——
// 落点没了就会出现「推了一个看不见的标记」，而它会先吃掉一次 Esc。详见下面两句判据。
useGlobalHotkeys({
  openPalette: () => {
    if (centerChatIsMounted()) referenceMenu.summon("/");
  },
  openCommandPalette: () => {
    // 再按一次 Ctrl+K = 收起（与面板里 Esc 同义）；不另开第二个布尔。
    commandPaletteOpen.value = !commandPaletteOpen.value;
  },
  panelShortcut,
  // 与 openPalette 读的是同一个函数、同一件事：这里不存在第二份判据。
  referenceMenuHasLanding: centerChatIsMounted,
  findReplaceHasLanding,
  skinGalleryHasLanding: skinGalleryIsMounted
});

// 中栏（CenterColumn）在渲染中吗——与模板里的 v-if 是同一件事，只读裁决不复制条件。
function centerChatIsMounted(): boolean {
  return currentView.value === "workspace" && centerView.value === "chat";
}

// Ctrl+F 有没有落点：只读上面两处裁决，不复制条件（复制就会在落点没了时吃掉一次 Esc）。
function findReplaceHasLanding(): boolean {
  return (
    centerChatIsMounted() &&
    !rightCollapsed.value &&
    book.rightPaneMode === "manuscript" &&
    // 宿主挂载与否由 DocumentPane 自己报到（2026-12-02）。只读 layout 会在
    // 组件因运行时错误没挂上时仍答「有落点」，Ctrl+F 推一个看不见的 visible 并吃掉 Esc。
    findReplace.hostMounted
  );
}

// 皮肤广场那一格在渲染中吗——与模板里的 v-if 同一件事。
function skinGalleryIsMounted(): boolean {
  return currentView.value === "workspace" && centerView.value === "skins";
}

// 新面板可见态
const searchOpen = ref(false);
const notesOpen = ref(false);
const tplPanelOpen = ref(false);
const bibleOpen = ref(false);
const outlineOpen = ref(false);
/** 命令面板（2026-12-01）：Ctrl+K 的落点。恒挂在工作区，没有「落点不存在」的判定。 */
const commandPaletteOpen = ref(false);
// 2026-10-07：中栏头部那枚「0% 写作目标环」按用户裁定退役（见 CenterColumn 的 emit 注释），
// 目标面板本体与这一个开关都留着——**它仍有真写者**：`panelShortcut("goals")`（Ctrl+Shift+G）。
// 记这一笔是因为「面板只能从那枚环点开」的假设一旦留在注释里，下一个人会顺手把这个 ref 也删掉。
const goalPanelOpen = ref(false);

/**
 * 整屏面板互斥（2026-11-11）。判定真身在 utils/fullscreen-panel-exclusivity.ts，
 * 这里只把「该收掉哪几枚」应用到各枚状态上——九枚的持有者分两处（本文件六枚 ref、
 * layoutStore 三格），唯一同时看得见全部的就是这个装配层。
 * 刻意不改各入口的写法（快捷键 toggle、右栏按钮、slash 指令都照旧），
 * 免得「开一枚前先收掉别的」这句话散到十几个入口去，改一处忘一处。
 */
const fullscreenFlags = computed<FullscreenFlags>(() => ({
  search: searchOpen.value,
  notes: notesOpen.value,
  templates: tplPanelOpen.value,
  bible: bibleOpen.value,
  outline: outlineOpen.value,
  goals: goalPanelOpen.value,
  wordCount: layout.panelVisibility.wordCount,
  chapterStatus: layout.panelVisibility.chapterStatus,
  export: layout.panelVisibility.export,
  trash: layout.panelVisibility.trash,
  sceneCards: sceneCardsOpen.value,
  inspirationCards: inspirationCardsOpen.value,
  prewrite: prewriteOpen.value,
  workflow: workflowOpen.value,
  critique: critiqueOpen.value,
  settingMemory: settingMemoryOpen.value,
  freeModel: freeModelOpen.value,
  zhuque: zhuqueOpen.value
}));

function closeFullscreenPanel(key: FullscreenPanelKey): void {
  switch (key) {
    case "search":
      searchOpen.value = false;
      return;
    case "notes":
      notesOpen.value = false;
      return;
    case "templates":
      tplPanelOpen.value = false;
      return;
    case "bible":
      bibleOpen.value = false;
      return;
    case "outline":
      outlineOpen.value = false;
      return;
    case "goals":
      goalPanelOpen.value = false;
      return;
    case "wordCount":
      layout.closePanel("wordCount");
      return;
    case "chapterStatus":
      layout.closePanel("chapterStatus");
      return;
    case "export":
      layout.closePanel("export");
      return;
    case "trash":
      layout.closePanel("trash");
      return;
    case "sceneCards":
      sceneCardsOpen.value = false;
      return;
    case "inspirationCards":
      inspirationCardsOpen.value = false;
      return;
    case "prewrite":
      prewriteOpen.value = false;
      return;
    case "workflow":
      workflowOpen.value = false;
      return;
    case "critique":
      critiqueOpen.value = false;
      return;
    case "settingMemory":
      settingMemoryOpen.value = false;
      return;
    case "freeModel":
      freeModelOpen.value = false;
      return;
    case "zhuque":
      zhuqueOpen.value = false;
      return;
    default: {
      const unhandled: never = key;
      return unhandled;
    }
  }
}

watch(fullscreenFlags, (next, prev) => {
  for (const key of panelsToDismiss(prev, next)) closeFullscreenPanel(key);
});

// 导出与字数面板只认 layoutStore 那一份（不在这儿另持本地 ref，杜绝无写者的死状态）；
// notesOpen / searchOpen / tplPanelOpen 有键盘写者，是另一类。

let schemeQuery: MediaQueryList | null = null;
let unwatchSettings: (() => void) | null = null;
// 整窗预览那一条 watch 的句柄（5-㊷）：预览态住在皮肤浏览 store，不在 settings 里，
// 所以它是**第二条** watch——但刷写仍然只有 applyTheme 这一个作者。
let unwatchPreview: (() => void) | null = null;
// 「有没有打开作品 → 右栏收放」这条 watch 的句柄（2026-10-11）。
let unwatchHasBook: (() => void) | null = null;
// 「有没有打开文稿 → 右栏收放」这条 watch 的句柄（2026-10-14 UI 评审批次）。
let unwatchActiveDoc: (() => void) | null = null;
// 设定库深处入口（2026-11-20）：上下文条的「设定库」钮走 layoutStore 的自增请求。
let unwatchBibleRequests: (() => void) | null = null;
// 壁纸那条 watch 的句柄（2026-12-14）：偏好或那张图一变就重刷 <html>。
let unwatchWallpaper: (() => void) | null = null;
// 「稿子写进盘了」的订阅退订函数（2026-12-03）：保存 / 关标签 / 退出兜底共用一个口子。
let stopDocWritten: (() => void) | null = null;
const openSceneCards = (): void => {
  sceneCardsOpen.value = true;
};
const openInspirationCards = (): void => {
  inspirationCardsOpen.value = true;
};
const openPrewrite = (): void => {
  prewriteOpen.value = true;
};
const openWorkflow = (): void => {
  workflowOpen.value = true;
};
const openCritique = (): void => {
  critiqueOpen.value = true;
};
const openSettingMemory = (): void => {
  settingMemoryOpen.value = true;
};
const openFreeModel = (): void => {
  freeModelOpen.value = true;
};
/** 朱雀检测（2026-12-16 改为内嵌面板）：入口只派发这一枚事件，开合与互斥都在这儿。 */
const openZhuque = (): void => {
  zhuqueOpen.value = true;
};
const openChatImport = (): void => {
  chatImportOpen.value = true;
};
const openOcrImport = (): void => {
  ocrImportOpen.value = true;
};

// 没打开作品时收右栏（判据在 layoutStore 的纯函数；几何策略不反向依赖书 store）。
function applyEmptyBookRightPane(): void {
  layout.setRightCollapsedByEmptyBook(shouldAutoCollapseRightPaneWithoutBook(0, book.hasBook));
}

// 有作品但没开文稿时收右栏、文稿打开时推回（判据同上；手动折过的用户不受打扰）。
function applyActiveDocRightPane(): void {
  layout.setRightCollapsedByEmptyDoc(
    shouldAutoCollapseRightPaneWithoutDoc({
      hasBook: book.hasBook,
      activeDocTab: book.activeDocTab,
      rightPaneMode: book.rightPaneMode
    }),
    book.hasBook && book.activeDocTab !== null
  );
}

// Ctrl+Shift+F/N/T/O/G/B/P 与 Ctrl+Alt+F 面板快捷键的**落点**。
// 判定（哪个键对应哪一枚面板）已搬进 utils/hotkeys.ts 的 resolveHotkey——
// 搬之前它们是这里另挂的第二个 keydown 监听，既不在设置页「快捷键」里查得到，
// 也破了「全局 keydown 有且只有一处」的裁定 G5。现在这里只回答「这一枚是开还是翻转」。
function panelShortcut(id: PanelShortcutId): void {
  switch (id) {
    case "search":
      searchOpen.value = !searchOpen.value;
      return;
    case "notes":
      notesOpen.value = !notesOpen.value;
      return;
    case "templates":
      tplPanelOpen.value = true; // 模板面板是「打开」不是「翻转」
      return;
    case "outline":
      outlineOpen.value = !outlineOpen.value;
      return;
    case "goals":
      goalPanelOpen.value = !goalPanelOpen.value;
      return;
    case "story-bible":
      bibleOpen.value = !bibleOpen.value;
      return;
    case "editor-view":
      book.cycleEditorViewMode();
      return;
    default: {
      const unhandled: never = id; // 与 dispatch 的穷尽性守卫同律：加 PanelShortcutId 没接线 ⇒ 编译失败，不是静默死键。
      return unhandled;
    }
  }
}

onMounted(() => {
  window.addEventListener("mochen:open-scene-cards", openSceneCards);
  window.addEventListener("mochen:open-inspiration-cards", openInspirationCards);
  window.addEventListener("mochen:open-prewrite", openPrewrite);
  window.addEventListener("mochen:open-workflow", openWorkflow);
  window.addEventListener("mochen:open-critique", openCritique);
  window.addEventListener("mochen:open-setting-memory", openSettingMemory);
  window.addEventListener("mochen:open-free-model", openFreeModel);
  window.addEventListener("mochen:open-zhuque", openZhuque);
  window.addEventListener("mochen:open-chat-import", openChatImport);
  window.addEventListener("mochen:open-ocr-import", openOcrImport);
  applyTheme();
  // 退出握手（P0-6）：主进程拦下这趟关闭时，由书这格 store 把每篇没落盘的字先写回盘上。
  // 接在根组件而不是中栏——中栏会随页面卸载，握手却该在应用的整个生命期里都在。
  book.listenQuitFlush();
  // 章末摘要推送（2026-12-18）：后台生成的摘要写进 book.json 后推给渲染层，
  // 让「本章参考 → 前情回顾」与「设置 → 记忆」不必等下一次开书才刷新。
  book.listenBookRecap();
  // 打开文稿 ⇒ 右栏必须摆出来（2026-12-06 用户反馈）：右栏被折起后，从章节清单 / 工作台 /
  // 检索等入口开章，正文开在看不见的那一栏里，看起来就是「点了没反应、页面打不开」。
  // 书 store 不认识布局，这条接线放在根组件；重复点同一篇也会再摆一次。
  book.setRevealRightPaneOnDocOpen(() => layout.setPaneCollapsed("right", false));
  // 没打开作品时收右栏（2026-10-11）：挂载这一拍就先收掉，不等用户看���那块空的。
  applyEmptyBookRightPane();
  // 无边框窗控是系统画在页面之上的叠加层。Electron 不提供 window-controls-overlay，
  // CSS 的 env(titlebar-area-*) 在真机落到 fallback —— 2026-12-06 实测栏头 padding-right
  // 只剩 10px，动作区整个压进「—□×」底下（用户截图：＋ 新建对话落在最小化按钮下面）。
  // 改为运行时写一条可靠宽度，让位 CSS 统一读这个变量；非 Windows 的窗控不在右侧，记 0。
  document.documentElement.style.setProperty(
    "--window-controls-width",
    /Windows/i.test(navigator.userAgent) ? "137px" : "0px"
  );
  // 减少动效（外观页那档偏好）：挂载即把档位落到 <html>，motion.css 据此决定动效层是否退场。
  applyReducedMotion(document.documentElement, loadReducedMotion(motionPreferenceStorage()));
  schemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
  schemeQuery.addEventListener("change", applyTheme);
  window.addEventListener("resize", layout.reconcilePaneWidths);
  // 盘上设置回来后再刷一遍；此后每次设置改动（store 内 update 成功落 state）即时生效。
  void appearance.load().then(applyTheme);
  // 壁纸（2026-12-14）：偏好立刻从 localStorage 读、图异步向主进程要。
  // 图回来之前 `visible` 是 false（没贴），所以不会出现"先贴一张旧的再换成新的"。
  // hydrate 完成后 watch 会接住那一次赋值；挂载这一拍也先刷一遍，偏好（压暗/模糊）当场生效。
  paintWallpaper();
  void wallpaper.hydrate();
  unwatchWallpaper = watch(() => [wallpaper.prefs, wallpaper.dataUrl] as const, paintWallpaper, {
    deep: true
  });
  unwatchSettings = watch(settings, applyTheme, { deep: true });
  // 预览换了一套 = 屏幕上该刷的东西变了，走的是同一条刷写通路（作者仍然只有一个）。
  // 只盯 `previewId` 这一个字符串，不 deep 整份浏览态：筛选与对比勾选都改不到界面上的皮肤，
  // deep 会让每一次点筛选都重刷一遍 <html> 上的二十多枚 token。
  unwatchPreview = watch(() => skinBrowse.previewId, applyTheme);
  // 打开 / 关闭作品 → 右栏跟着收放（装配层接线，判定真身见 layoutStore 那个纯函数）。
  unwatchHasBook = watch(() => book.hasBook, applyEmptyBookRightPane);
  // 打开 / 关闭文稿 → 右栏跟着收放（2026-10-14，同一条装配纪律）。
  // 【watch 源刻意不含 rightPaneMode】用户亲手点「文稿」页签是在表达意图，
  // 此刻自动把它收走就是跟用户打架；判据读 mode 只为「收的瞬间别误伤浏览/资料」。
  unwatchActiveDoc = watch(() => [book.hasBook, book.activeDocTab], applyActiveDocRightPane);
  // 挂载这一拍就先判一次：启动会话恢复（main.ts 的 restoreLastSession）开书落章后，
  // 上面的 watch 会接住；这里兜的是「挂载瞬间就已有文稿」的极端时序。
  applyActiveDocRightPane();
  // 设定库的深处入口（2026-11-20）：上下文条的「设定库」钮够不着这里的本地 ref，
  // 发一枚自增请求（真身见 layoutStore.requestStoryBible 的注释），这里 watch 到就开门。
  unwatchBibleRequests = watch(
    () => layout.bibleOpenRequests,
    () => {
      bibleOpen.value = true;
    }
  );
});

onBeforeUnmount(() => {
  window.removeEventListener("mochen:open-scene-cards", openSceneCards);
  window.removeEventListener("mochen:open-inspiration-cards", openInspirationCards);
  window.removeEventListener("mochen:open-prewrite", openPrewrite);
  window.removeEventListener("mochen:open-workflow", openWorkflow);
  window.removeEventListener("mochen:open-critique", openCritique);
  window.removeEventListener("mochen:open-setting-memory", openSettingMemory);
  window.removeEventListener("mochen:open-free-model", openFreeModel);
  window.removeEventListener("mochen:open-zhuque", openZhuque);
  window.removeEventListener("mochen:open-chat-import", openChatImport);
  window.removeEventListener("mochen:open-ocr-import", openOcrImport);
  schemeQuery?.removeEventListener("change", applyTheme);
  window.removeEventListener("resize", layout.reconcilePaneWidths);
  unwatchSettings?.();
  unwatchPreview?.();
  unwatchHasBook?.();
  unwatchActiveDoc?.();
  unwatchBibleRequests?.();
  unwatchWallpaper?.();
  stopDocWritten?.();
});

// 右栏宽度按三态各记一份：键的真身是 book.rightPaneMode，装配在这里（此前键从未有调用方，宽度存不下来）。
watch(
  () => book.rightPaneMode,
  (mode) => layout.setActiveRightPanePreferenceKey(rightPaneWidthKey(mode)),
  { immediate: true }
);

const agent = useAgentStore();

// ---- 写作目标：监听保存完成事件以累计字数 ----
const goalStore = useWritingGoalStore();
// 每篇文稿「上一次已保存正文」的基准（真身 utils/goal-baseline）：换稿不清空，只随干净载入与写盘成功推进。
const goalBaseline = createWritingBaseline();

// 换书先清账：两本书可以有同名的 chapters/01.md，旧基准不能带进新书。
watch(
  () => book.rootPath,
  () => goalBaseline.clear()
);

// 干净稿（打开 / 新建 / 外部回填）就是这一篇的基准；脏稿保持上一次保存的正文。
watch(
  () => [book.activeDocTab, book.draft, book.dirty] as const,
  ([relPath, draft, dirty]) => {
    if (relPath === null || dirty) return;
    goalBaseline.remember(relPath, draft);
  },
  { immediate: true }
);

// 真正写进盘的稿子才记今日字数：保存/关标签/退出共同走 writeDocTracked 的 onDocWritten 事件。
stopDocWritten = onDocWritten(({ relPath, content }) => {
  goalStore.recordWriting(relPath, content, goalBaseline.get(relPath));
  goalBaseline.remember(relPath, content);
});

// 写作时长信号取 book.draft 的变化：有没有在动笔由草稿变化推出，离席判定全在 goalStore.activity。
watch(
  () => book.draft,
  () => {
    goalStore.activity(book.activeDocTab, Date.now());
  }
);

function onTemplateApply(text: string): void {
  agent.prefillComposer(threadKeyFor(book.activeDocTab), text);
}

// 灵感卡填入：与模板同一道 prefillComposer，草稿非空不覆盖（预填失败的提示由它自己写 notice）。
function onInspirationApply(text: string, title: string): void {
  const key = threadKeyFor(book.activeDocTab);
  const emptyBefore = agent.draftOf(key).trim() === "";
  agent.prefillComposer(key, text);
  if (emptyBefore) {
    notif.notify({
      title: "灵感卡已填入",
      message: `「${title}」的写法方向已填进输入框，可接着补充再发送。`,
      level: "info"
    });
  }
}

// 指南类面板（开写前取齐 / 流程 / 审校考据 / 设定记忆）填进输入框：草稿非空不覆盖。
function onGuideApply(text: string, title: string): void {
  const key = threadKeyFor(book.activeDocTab);
  const emptyBefore = agent.draftOf(key).trim() === "";
  agent.prefillComposer(key, text);
  if (emptyBefore) {
    notif.notify({
      title: "已填入输入框",
      message: `「${title}」已填进输入框，可接着补充再发送。`,
      level: "info"
    });
  }
}
</script>

<template>
  <div
    ref="desktopShell"
    class="desktop-shell"
    :class="shellClasses"
    :style="shellStyle"
    data-testid="desktop-shell"
  >
    <!-- 壁纸层（2026-12-14）：**第一个子元素**，`z-index: var(--z-under)`。
         它必须在内容之前、也必须在三栏之前——负 z 层只在同一层叠上下文里待命，
         而 `html[data-wallpaper="on"] .desktop-shell` 的 `isolation: isolate` 就是那道围墙。
         它不占网格格位（`position: absolute`），所以三列的自动放置一点没变。 -->
    <WallpaperLayer />

    <!-- 设置页是**独立整页**（2026-12-05 用户裁定）：打开设置时左栏让位。
         此前设置只占中栏 + 右栏两格（`2 / -1`），左栏的应用导航与设置导航并排，
         用户读成「工作台和设置两个页面拼在一起」，要求设置单独成一页。
         返回工作台的入口仍在设置侧栏顶部那颗「返回工作台」。
         插件·技能 / 皮肤广场这两页不在这次裁定里，仍保留左栏。 -->

    <LeftSidebar
      v-if="!leftCollapsed && currentView !== 'settings'"
      @collapse="layout.togglePane('left')"
    />

    <!-- 左栏是**固定宽度**的导航轴（2026-11-09 用户裁定「那个侧边栏应该是固定的」）：
         这里原先有一枚 pane-resizer-left 拖拽条，现已撤掉——左栏宽度只跟视口档位走
         （layoutStore.defaultLeftPaneWidth），不再可拖。右栏那条拖拽条保留（见下方）。 -->

    <!-- 左栏收起后左缘那枚竖条（2026-10-17）：读 `leftCollapsed`，与 centerView 无涉。
         原先那枚「展开左侧栏」住在 CenterColumn 头上，而 CenterColumn 只在
         `centerView === 'chat'` 渲染（见下面 `<template v-else>` 里那一支）：
         真机实测，广场页 / 技能页收起左栏后 `hasExpandBtn=false`，
         没有任何可见入口，唯一退路是不可见的 Ctrl+B。放在 v-else **之前**就是为了修这个。
         设置页除外（2026-12-05）：它是独立整页，左栏本就不在，再挂一枚「展开左栏」
         只会让这一页多出一个和它无关的控制。 -->
    <PaneEdgeToggle
      v-if="leftCollapsed && currentView !== 'settings'"
      @toggle="layout.togglePane('left')"
    />
    <!-- 右栏收起后右缘那枚「打开文稿栏」（2026-12-06 用户反馈）：
         之前只有中栏头部一枚无字图标，窄窗里和窗控挤在一起，用户的原话是
         「依旧是关了，没法打开，你没有做一个按钮」。这枚和左缘那枚同一族，
         贴窗口右缘、垂直居中，收起状态下始终可见。 -->
    <PaneEdgeToggle
      v-if="rightCollapsed && centerView === 'chat' && currentView !== 'settings'"
      side="right"
      @toggle="layout.togglePane('right')"
    />

    <!-- 设置中心（2026-12-05 改回独立整页）：左栏在设置视图里让位，
         这一页从第一列吃满整行（settings-page.css 的 grid-column: 1 / -1）。 -->
    <SettingsPage v-if="currentView === 'settings'" />

    <template v-else>
      <!-- 中栏那一格：**四页互斥**——对话 / 技能·插件 / 皮肤广场。
           【5-㊵ 修掉的真缺陷】这里原来写的是 `v-if="centerView !== 'skins'"`，
           那让 ExtensionsPage 在**对话那条路上也渲染**：
           实测 `.extensions-page` 与 `.conversation-pane` 完整重叠 664×902
           （两者都占 `grid-column: 2` + `grid-row: 1` 那一格）。
           画面上看不出来——对话那格后画、盖在它上面——但插件页整页活在 DOM 里：
           它那套网格与滚动容器占着位置、监听器照跑、而且它会吃到点击。
           症状落在别处（用户说「插件里面的东西卡到工作台里了」），
           根因在这一行 ⇒ 与已记的「现象在 A 处、根因在 B 处」同族。

           【为什么这里可以用 v-else-if 链，而上一版警告过不能串】
           上一版警告的是「让『谁盖谁』变成书写顺序决定的」——
           那说的是**几页各有自己的条件、互不相干**。
           这里三个条件读的是**同一个 centerView、且穷尽它的取值**，
           互斥由构造保证，与书写顺序无关。 -->
      <!-- 「展开左侧栏」那一条已经搬到上面那枚 PaneEdgeToggle（2026-10-17）；
           「展开右栏」同理搬到了窗口右缘的 PaneEdgeToggle(side="right")（2026-12-06）。
           同一动作只留一份真身，中栏这一支不再接 toggleLeft / toggleRight。 -->
      <CenterColumn v-if="centerView === 'chat'" />
      <ExtensionsPage v-else-if="centerView === 'skills' || centerView === 'plugins'" />
      <!-- 皮肤广场（5-㊴）：与插件/技能同款落点——中栏 + 右栏一整个页面，左栏恒定。 -->
      <SkinGalleryPage v-else-if="centerView === 'skins'" />

      <!-- 右栏只在**对话与编辑器**这条路上在（5-㉝ 用户在截图上框住这一片：
           「这一片技能库和插件库，应该是不会有这个的」）。
           那一片（文稿 / 浏览 / 作品资料）是编辑器的配套设施，技能库与插件跟它没关系；
           让它在那儿等于给一个不相干的内容页配了一条不相干的分栏，
           画面上就成了「两个页面」并排 —— 而用户要的是一整个页面。 -->
      <DocumentPane
        v-if="!rightCollapsed && centerView === 'chat'"
        @collapse="layout.togglePane('right')"
      />

      <!-- 左栏固定宽度、没有拖拽条（2026-11-09）；这里只剩右栏这一枚 separator。 -->

      <div
        v-if="!rightCollapsed && centerView === 'chat'"
        class="pane-resizer pane-resizer-right"
        role="separator"
        aria-label="调整右侧内容栏宽度"
        aria-orientation="vertical"
        :aria-valuemin="RIGHT_PANE_MIN"
        :aria-valuemax="rightPaneMax"
        :aria-valuenow="rightPaneWidth"
        tabindex="0"
        @pointerdown="layout.startPaneResize($event)"
        @keydown="layout.handleResizeKeydown($event)"
      />
    </template>

    <SaveConflictDialog />
    <NewBookDialog v-if="newBookOpen" @close="layout.closeNewBook()" />
    <ImportTxtDialog
      v-if="layout.importTxtOpen"
      :initial-target="layout.importTxtTarget"
      @close="layout.closeImportTxt()"
    />
    <ChatImportDialog v-if="chatImportOpen" @close="chatImportOpen = false" />
    <OcrImportDialog v-if="ocrImportOpen" @close="ocrImportOpen = false" />
    <SearchPanel :visible="searchOpen" @close="searchOpen = false" />
    <NotesPanel :visible="notesOpen" @close="notesOpen = false" />
    <WordCountPanel
      :visible="layout.panelVisibility.wordCount"
      @close="layout.closePanel('wordCount')"
    />
    <ChapterInventoryPanel
      :visible="layout.panelVisibility.chapterStatus"
      @close="layout.closePanel('chapterStatus')"
    />
    <ExportDialog :visible="layout.panelVisibility.export" @close="layout.closePanel('export')" />
    <TrashPanel :visible="layout.panelVisibility.trash" @close="layout.closePanel('trash')" />
    <PromptTemplatePanel
      :visible="tplPanelOpen"
      @close="tplPanelOpen = false"
      @apply="onTemplateApply"
    />
    <OutlinePanel :visible="outlineOpen" @close="outlineOpen = false" />
    <WritingGoalPanel :visible="goalPanelOpen" @close="goalPanelOpen = false" />
    <StoryBiblePanel :visible="bibleOpen" @close="bibleOpen = false" />
    <SceneCardPanel :visible="sceneCardsOpen" @close="sceneCardsOpen = false" />
    <InspirationCardPanel
      :visible="inspirationCardsOpen"
      @close="inspirationCardsOpen = false"
      @apply="onInspirationApply"
    />
    <PrewritePanel :visible="prewriteOpen" @close="prewriteOpen = false" @apply="onGuideApply" />
    <WorkflowPanel :visible="workflowOpen" @close="workflowOpen = false" @apply="onGuideApply" />
    <CritiquePanel :visible="critiqueOpen" @close="critiqueOpen = false" @apply="onGuideApply" />
    <SettingMemoryPanel
      :visible="settingMemoryOpen"
      @close="settingMemoryOpen = false"
      @apply="onGuideApply"
    />
    <FreeModelPanel :visible="freeModelOpen" @close="freeModelOpen = false" />
    <ZhuquePanel :visible="zhuqueOpen" @close="zhuqueOpen = false" />
    <NotificationToast />
    <!-- 全站提示层：挂在通知之后（两者同用 --z-toast，同档时后画者在上）。
         恒挂、无 v-if：它自己靠事件委托接管 DOM 上的 title，不随视图切换重建。 -->
    <TooltipLayer />
    <OnboardingGuide v-if="layout.showOnboarding" />
    <!-- 命令面板（Ctrl+K）：挂在最后，压在其他浮层之上；Esc 由 useModalFocus 在层内收掉。 -->
    <CommandPalette v-if="commandPaletteOpen" @close="commandPaletteOpen = false" />
    <!-- 开机启动层（2026-12-14）：固定整窗、--z-boot，盖住上面所有人；一次会话只播一次，
         播完自己卸载。它不读书、不读设置，首帧就能画，所以窗口 show 出来的第一眼就是它。 -->
    <BootSplash />
  </div>
</template>

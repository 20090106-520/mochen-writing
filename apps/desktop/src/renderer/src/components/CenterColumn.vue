<!-- 中栏骨架（conversation-pane / conversation-header / conversation-scroll-shell / conversation-empty）
     取自 deepwrite；卡片与时间线为自有。 -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  PROPOSAL_STATUS_LABELS,
  workModeOf,
  type AgentEvent,
  type ProposalDecision
} from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import AgentTimeline from "./AgentTimeline.vue";
import AutoCheckupCard from "./AutoCheckupCard.vue";
import ProposalCard from "./ProposalCard.vue";
import BibleProposalCard from "./BibleProposalCard.vue";
import ComposerBox from "./ComposerBox.vue";
import DraftCandidates from "./DraftCandidates.vue";
import ContextMeter from "./ContextMeter.vue";
import ToolRoster from "./ToolRoster.vue";
import ModelSelect from "./ModelSelect.vue";
import BookWorkbench from "./BookWorkbench.vue";
import ChapterChatEmpty from "./ChapterChatEmpty.vue";
import AgentWelcomeShortcuts from "./AgentWelcomeShortcuts.vue";
import CenterHeaderActions from "./CenterHeaderActions.vue";
import ConversationLocator from "./ConversationLocator.vue";
import {
  cardTurnLabel,
  orphanErrorText,
  splitProposalCards,
  threadCardsOf,
  turnAnchors
} from "../utils/timeline";
import { showContextBar, threadIsEmpty } from "../utils/composer-context";
import { clearComposerAfterSend } from "../utils/auto-behavior-preference";
import { chapterContextTitle, conversationTitleLabel } from "../utils/profile-options";
import {
  WORKBENCH_CARD_PREFILL,
  workbenchCards,
  workbenchSuggestions,
  workbenchTarget,
  type WorkbenchCardId,
  type WorkbenchSuggestion
} from "../utils/workbench-state";
import { useBookStore } from "../stores/useBookStore";
import { bookDataFlushFailedKeys, retryFailedBookData } from "../composables/bookDataRegistry";
import { useWritingGoalStore } from "../stores/useWritingGoalStore";
import { useLayoutStore } from "../stores/layoutStore";
import { useProviderStore } from "../stores/useProviderStore";
import { useReferenceMenuStore } from "../stores/useReferenceMenuStore";
import { useWorkspaceAgentStore } from "../stores/useWorkspaceAgentStore";
import {
  composeStatusLine,
  threadKeyFor,
  useAgentStore,
  type BibleProposalView,
  type ThreadView
} from "../stores/useAgentStore";
import { assistantFaceOf } from "../utils/emotion-signal";
import { isWelcomeHome } from "../utils/welcome-home";
import {
  acceptAllReceipt,
  flushFailedNamesOf,
  flushFailureNotice
} from "../utils/center-column-actions";
import { resumeAffordanceOf } from "../utils/turn-resume";
import { isStuckToBottom, scrollMetricsOf, streamKey } from "../utils/stick-to-bottom";
import { useNotificationStore } from "../stores/useNotificationStore";
import { useModelCapability } from "../composables/useModelCapability";
import { PREFILL_NOTICE } from "../utils/message-actions";
import { turnProgressOf } from "../utils/turn-progress";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { readStyleGuide, styleGuidePreferenceStorage } from "../utils/style-guide";
import { enhanceDraftWithStory } from "../utils/enhance-prompt-action";

// 左右栏展开钮都已迁去 PaneEdgeToggle；写作目标环也已退役，目标面板仍由 App.vue 的 Ctrl+Shift+G 开合。

const book = useBookStore();
const agent = useAgentStore();
const goal = useWritingGoalStore();
const layout = useLayoutStore();
const provider = useProviderStore();
const notif = useNotificationStore();
const workspace = useWorkspaceAgentStore();
void workspace.ensureLoaded();
const bible = useStoryBibleStore();
/**
 * 换书时没落进上一本目录的设定（2026-11-15）：状态栏给「查看 / 重试保存」两枚按钮。
 * 清单本身只由 bookDataRegistry 写；这里只负责展示与重试的瞬时态。
 */
const flushRetrying = ref(false);
const flushFailedNames = computed(() => flushFailedNamesOf(bookDataFlushFailedKeys.value));
function revealFlushFailures(): void {
  book.notice = flushFailureNotice(flushFailedNames.value);
}
async function retryFlush(): Promise<void> {
  if (flushRetrying.value) return;
  flushRetrying.value = true;
  try {
    book.notice = await retryFailedBookData();
  } finally {
    flushRetrying.value = false;
  }
}
/** #106 裁定 D1：`/` 的真身只剩行内引用菜单一处，唤起态也跟着它住进 store（键位层要能派下来）。 */
const referenceMenu = useReferenceMenuStore();
/** 工具 ▾ 的浮层是瞬时 UI 态，不进 store（计划决定 6），关掉不带走任何状态。 */
const rosterOpen = ref(false);
/** 模型 ▾ 也是瞬时 UI 态；名单本身归 useProviderStore（切完模型它还活着，关掉浮层不该重拉）。 */
const modelsOpen = ref(false);
/**
 * 下拉浮层的锚点 = 点开它的那枚 chip（2026-10-07 用户裁定：贴 chip 弹，不居中遮罩）。
 *
 * 元素住在 ComposerBox 的模板里，所以随 `open-model-select` 事件一起交上来。
 * 拿不到元素就不开浮层——弹一个没有锚点的下拉，它会飞到屏幕左上角，
 * 而「模型选择器跑到左上角」这种 bug 从代码上完全看不出原因（#5-㉔ 同族的坑：量对了图不对）。
 */
const modelAnchor = ref<HTMLElement | null>(null);
const EMPTY_ITEMS: AgentEvent[] = [];
const EMPTY_TAIL = { reasoning: "", message: "" };

const threadKey = computed(() => threadKeyFor(book.activeDocTab));
const thread = computed<ThreadView | undefined>(() => agent.threads[threadKey.value]);
/** 本线程的多稿候选集（P0-②）：没有就是 undefined（面板不显形）。换轮 / 选稿 / 丢稿都会在 store 里清掉它。 */
const draftSet = computed(() => agent.draftSets[threadKey.value]);
const items = computed(() => thread.value?.items ?? EMPTY_ITEMS);
const tail = computed(() => thread.value?.streaming ?? EMPTY_TAIL);
const running = computed(() => thread.value?.running ?? false);
const hydrating = computed(() => thread.value?.hydrating ?? false);
const hydratedEmpty = computed(
  () => thread.value?.hydrated === true && (thread.value?.items.length ?? 0) === 0
);
/** 本线程的**全部**卡（含已裁决）；过滤真身在 utils/timeline 的 threadCardsOf。 */
const threadCards = computed(() => threadCardsOf(Object.values(agent.proposals), threadKey.value));
// 判定层在 utils（本仓没有组件测试）：轮次锚点、待审/已裁决分组、卡头标签文字全部走纯函数。
const anchors = computed(() => turnAnchors(items.value));
const cardSplit = computed(() => splitProposalCards(threadCards.value, anchors.value));
const openCards = computed(() => cardSplit.value.open);
const settledCards = computed(() => cardSplit.value.settled);
const expiredCards = computed(() => cardSplit.value.expired);
/** 本线程的设定提案（2026-11-20）：与正文提案分开渲染，但共用同一套「待审 / 已决」分组规则。 */
const bibleSplit = computed(() =>
  splitProposalCards<BibleProposalView>(
    threadCardsOf(Object.values(agent.bibleProposals), threadKey.value),
    anchors.value
  )
);
const openBibleCards = computed(() => bibleSplit.value.open);
const settledBibleCards = computed(() => bibleSplit.value.settled);
const expiredBibleCards = computed(() => bibleSplit.value.expired);
/** 「待审」总数：状态行、批量入口、空态判据都用这一份，别在模板里各加一遍。 */
const pendingTotal = computed(() => openCards.value.length + openBibleCards.value.length);
const messagesEmpty = computed(() =>
  threadIsEmpty({
    itemCount: items.value.length,
    running: running.value,
    hydrating: hydrating.value,
    cards: cardSplit.value,
    bible: bibleSplit.value
  })
);
const contextBarVisible = computed(() =>
  showContextBar({ hasBook: book.hasBook, threadEmpty: messagesEmpty.value })
);
const welcomeHome = computed(() => isWelcomeHome(messagesEmpty.value, book.hasBook));
const welcomeShortcuts = computed(() => workspace.welcomeShortcuts);
/**
 * 助手头像这一刻的表情（2026-10-21）：判定真身在 utils/emotion-signal.ts，
 * 这里只负责把本线程的六路信号喂进去——不在这写第二份「running ? …」。
 */
const assistantFace = computed(() => assistantFaceOf(thread.value, pendingTotal.value));
/**
 * 对话自动跟随（2026-11-10 用户原话：「对话自动往下拉」）。
 *
 * **原来整仓一处滚动代码都没有**：中栏 `.conversation-scroll` 是原生滚动容器，
 * 模型吐字时它只会老老实实变高，**谁也不会往下走**——用户得自己一路跟着拖滚动条。
 * 这一块补的就是这件事，规则只有两条：
 * ① 贴着底（离底 ≤ `STICK_SLACK`）⇒ 一有新内容就继续贴住；
 * ② 他自己往上翻了 ⇒ **松手**，一个像素都不许动，改成在右下角报一句「有新内容」。
 * 只做 ① 就是抢滚动条：用户回去读上一段，字一吐就把他拽回底部。
 *
 * 判据（什么算贴底、什么算有新内容）住在 `utils/stick-to-bottom.ts`，这里只接线。
 */
const scrollEl = ref<HTMLElement | null>(null);
/** 现在是不是允许跟着走。用户的每一次滚动都重算它，不许有第二个写者。 */
const sticking = ref(true);
/** 松手期间下面来了新内容——给那一刻才出的那枚钮用。 */
const unseenBelow = ref(false);
/** 本帧的挂起句柄（`0` = 没有挂着的）。 */
let pinFrame = 0;

/**
 * 内容形状：**只有它变了才谈滚不滚**。
 * 不能 watch `tail` 那个对象——store 收 delta 是 `thread.streaming.message += text`（就地改写），
 * 引用自始至终不变，watch 一次都不会响（真机踩过：跟随「写好了但不动」）。
 * 所以这里读的是**长度**，见 utils/stick-to-bottom.ts 的 streamKey。
 */
const streamShape = computed(() =>
  streamKey({
    itemCount: items.value.length,
    messageChars: tail.value.message.length,
    reasoningChars: tail.value.reasoning.length,
    openCards: pendingTotal.value,
    settledCards: settledCards.value.length,
    expiredCards: expiredCards.value.length
  })
);

/** 贴到底。**不做平滑滚动**：正在吐字时动画每帧都会被新内容打断，抖得比直接跳更难看。 */
function pinToBottom(): void {
  const el = scrollEl.value;
  if (el === null) return;
  el.scrollTop = el.scrollHeight;
}

// 推迟到下一帧再贴（排版后再读 scrollHeight）；窗口不可见时浏览器不产帧，那种时候直接贴。
function schedulePin(): void {
  if (document.visibilityState !== "visible") {
    pinToBottom();
    return;
  }
  if (pinFrame !== 0) return;
  pinFrame = requestAnimationFrame(() => {
    pinFrame = 0;
    pinToBottom();
  });
}

/**
 * 窗口重新可见时补一次。
 *
 * 挂后台那段时间里布局可能已经长了好几屏（那一轮还在跑），回来看到的是「半截」。
 * 只在仍处于跟随状态时补：他自己滚上去的那一段位置不该被这次回前台冲掉。
 */
function onWindowVisibility(): void {
  if (document.visibilityState !== "visible") return;
  if (sticking.value) schedulePin();
}

/** 用户的滚动：唯一的重算点。滚回底部即恢复跟随，并把「有新内容」收掉。 */
function onConversationScroll(): void {
  const el = scrollEl.value;
  if (el === null) return;
  sticking.value = isStuckToBottom(scrollMetricsOf(el));
  if (sticking.value) unseenBelow.value = false;
}

watch(
  streamShape,
  () => {
    if (sticking.value) {
      schedulePin();
      return;
    }
    // 松手时不抢滚动条，但要让他知道下面在长东西。只在跑的时候报；回放历史那一波（水合）不该弹一枚「有新内容」。
    if (running.value) unseenBelow.value = true;
  },
  { flush: "post" }
);

/**
 * 换线程（换章 / 换书 / 新建对话）：回到「跟着最新那一条」。
 * 内容还没到时先贴一次——同一格原来是别的线程的滚动位置，留着它等于开新章先看到半截。
 */
watch(
  threadKey,
  () => {
    sticking.value = true;
    unseenBelow.value = false;
    void nextTick(pinToBottom);
  },
  { flush: "post" }
);

/** 松手之后点这枚钮：回去，并恢复跟随。 */
function jumpToBottom(): void {
  sticking.value = true;
  unseenBelow.value = false;
  pinToBottom();
}

function turnLabel(card: { proposal: { turnId: string } }): string {
  return cardTurnLabel(anchors.value, card.proposal.turnId);
}
// 水合时机（spec §4.4）：开书后（rootPath 落定）与切文稿标签（threadKey 变）各触发一次。
// 判定与取数全在 store；immediate 让「已开书状态下重新挂载」也能回放。
// （/resume 走 Task 8 的面板动作，调同一个 ensureHydrated，靠规则1 幂等。）
// 这里必须 watch rootPath 本身，不能换成 book.hasBook 布尔源：从书 A 直接切到书 B 时
// hasBook 恒为 true 不触发，ensureHydrated 会被静默跳过——那是行为回归，不是重复谓词。
watch(
  [() => book.rootPath, threadKey],
  ([root]) => {
    if (root !== null) void agent.ensureHydrated(threadKeyFor(book.activeDocTab));
  },
  { immediate: true }
);
// W-06：进度读数只从事件流与在途残字推，不让模型自报；目标字数取逐章设置（0 = 没设）。
// 两者都在装配层算好递给状态文案的唯一入口，组件模板一个字没改。
const turnProgress = computed(() => turnProgressOf(thread.value));
const statusLine = computed(() =>
  composeStatusLine(
    thread.value,
    agent.seconds,
    agent.pendingOf(threadKey.value),
    thread.value?.queued.length ?? 0,
    {
      progress: turnProgress.value,
      targetChars: goal.chapterTargetOf(book.activeDocTab ?? undefined)
    }
  )
);
const ready = computed(() => book.hasBook);

// 「继续」钮：把上一句用户指令原样再发一次；判定只有 utils/turn-resume 那份，这里只读它、只派发。
const resumeAffordance = computed(() => resumeAffordanceOf(thread.value));
function resumeTurn(): void {
  agent.resumeLastTurn();
}

// 顶栏标题报的是**当前档案的名字**（墨宸 · 主笔 / 墨宸 · 审稿…），
// 不再是「正文智能体」那种 `${stage.name}智能体` 的功能泛称——
// 泛称回答不了「现在是谁在写」。判定在 utils/profile-options 的 conversationTitleLabel。
const agentLabel = computed(() => conversationTitleLabel(book.meta));
const contextTitle = computed(() =>
  book.meta ? chapterContextTitle(book.meta.title, book.docs, book.activeDocTab) : "无"
);
// 档位 chip 的判定唯一来自 permissionChipView（设计决定 4）——#105 起这枚 chip 连弹层一起住进输入卡，
// 头部不再自行算一份（composerChips 内部还是只调 permissionChipView 一次，真身没有第二份）。

// 孤字那条与时间线失败条同走 contracts 的 presentableFailureMessage；
// 去重规则与判定真身住 utils/timeline 的 orphanErrorText（错误块不重复报同一句）。
const orphanError = computed(() => orphanErrorText(thread.value?.lastError ?? "", items.value));

// 作品工作台（F-A + 示意稿 A）：判定全在 utils/workbench-state，这里只接线；hasBook 不设本地 computed，
// 统一读 store getter（T7-1 单一真身）。
const cards = computed(() =>
  workbenchCards({ hasBook: book.hasBook, docs: book.docs, activeChapter: book.activeDocTab })
);
const suggestions = computed(() =>
  workbenchSuggestions({ hasBook: book.hasBook, docs: book.docs, activeChapter: book.activeDocTab })
);
/** 往「这一章的线程」里填一句人话：卡片与 pill 共用这一条通路，差别只是句子从哪张表来。 */
function prefillChapterThread(target: string, text: string): void {
  void book.openDocTab(target); // 右栏进文稿态，线程随 threadKeyFor 绑定；预填才看得见
  agent.prefillComposer(threadKeyFor(target), text); // Task 4 通路
}

/**
 * 【§173】对话链上的「改一改再问」/「再问一次」：把那句话填回**这一格**的输入框。
 *
 * 为什么不自己写草稿：草稿的唯一写者是 `useAgentStore.setDraft`（F-A 定的纪律），
 * 预填的唯一入口是 `prefillComposer`（它还管「输入框里已经有字时不许覆盖」）。
 * 这里只补一句「成了没有」的话：被挡时那句中文由 store 自己说（摆在状态栏上），
 * 不在这里重复报一次。
 */
function onPrefillFromTimeline(text: string): void {
  const before = agent.draftOf(threadKey.value);
  agent.prefillComposer(threadKey.value, text);
  if (agent.draftOf(threadKey.value) !== before) notif.notify(PREFILL_NOTICE);
}
// 卡的点击协调（跨 book / agent 两个 store）只在这一处：空卡 ⇒ 引导去建，填字卡 ⇒ 开章 + 预填，其余 ⇒ 浏览。
// 2026-10-05 裁定：目标取卡片自带的 target（workbenchCards 算好的那一份），这里不重算第二遍。
function onWorkbenchPick(id: WorkbenchCardId): void {
  const card = cards.value.find((item) => item.id === id);
  if (card === undefined) return;
  const target = card.target;
  if (target === null) {
    // 这一类还没有文档：不再灰着点不动，而是请左栏展开该分组并进入行内新建（真身 guideToDoc）。
    layout.requestDocGroup(card.kind);
    return;
  }
  const text = WORKBENCH_CARD_PREFILL[id];
  if (text !== null) {
    prefillChapterThread(target, text);
    return;
  }
  const ref = book.refOf(target); // character / world / outline ⇒ 浏览，不动 docTabs / 草稿
  if (ref) book.browse(ref);
}
// pill 的两条出路（表在 workbench-state）：palette ⇒ 与 Ctrl+/, / 键同一个开关；prefill ⇒ 填进当前章线程。
function onWorkbenchSuggestion(suggestion: WorkbenchSuggestion): void {
  if (suggestion.kind === "palette") {
    // 裁定 D1：出路仍是「与裸 / 键、`/ 命令` chip 同一个入口」，真身换成行内菜单。
    referenceMenu.summon("/");
    return;
  }
  const target = workbenchTarget({
    id: "chief-write",
    docs: book.docs,
    activeChapter: book.activeDocTab
  });
  if (target === null) return; // pill 只在有目标时出场（workbenchSuggestions 已经这么判了）。
  prefillChapterThread(target, suggestion.prefill);
}

function decide(proposalId: string, decision: ProposalDecision, guidance: string): void {
  void agent.decide(proposalId, decision, guidance);
}

const acceptingAll = ref(false);

// 「本轮全部接受」：逐条仍走 agent.decide（不造批协议），成败以卡片状态为准，设定提案同在这批。
async function acceptAll(): Promise<void> {
  if (acceptingAll.value) return;
  acceptingAll.value = true;
  const ids = [
    ...openCards.value.map((card) => card.proposal.id),
    ...openBibleCards.value.map((card) => card.proposal.id)
  ];
  let ok = 0;
  let failed = 0;
  for (const id of ids) {
    // 成败以 IPC 回执为准：accept-once 成功时卡片终态靠异存的 written 事件收尾，拿 pending 判成败会把已写盘的提案报成「没写成」。
    const result = await agent.decide(id, "accept-once", "");
    if (result !== null && result.ok) ok += 1;
    else failed += 1;
  }
  acceptingAll.value = false;
  agent.notice = acceptAllReceipt(ok, failed);
}

/**
 * 模型 ▾（#104）：打开即拉一次名单。缓存判定（「这一版配置拉过没有」）在 useProviderStore，
 * 这里只负责「什么时候要」；重试是同一件事的强制版，故传 true。
 *
 * 2026-10-07：随事件收下触发它的那枚 chip，下拉浮层贴在它下面（原先是居中模态遮罩）。
 */
function openModelSelect(anchor: HTMLElement): void {
  modelAnchor.value = anchor;
  modelsOpen.value = true;
  void provider.loadModels();
}

// 选中一条只交模型名（线格式归 utils/model-switch，连哪条连接由 store 取）；写回成功才关浮层，失败留在原地看 switchError。
async function chooseModel(name: string): Promise<void> {
  if (await provider.switchModel(name)) modelsOpen.value = false;
}

/**
 * 模型下拉里的推理强度与思考 chip 的接线（2026-11-21）。
 *
 * 两根线都在 `useModelCapability` 那一处（拆出去是因为中栏这份贴着 800 行硬门禁，
 * 而这一族不共享中栏的任何状态）。
 */
const { setModelLevel } = useModelCapability();

/**
 * 失败态的「去模型设置」出口（2026-10-05）：名单拉不到的原因多半是地址/密钥不对，
 * 而重试治不了它。走 layout 的唯一真身 showSettings（默认页就是 model），不另捏一条开设置的路。
 * 浮层随之关闭——设置中心是整页视图，浮层留着也没有宿主（App.vue 会把中栏整块换掉）。
 */
function openModelSettings(): void {
  modelsOpen.value = false;
  layout.showSettings("model");
}

/** 发送 = 投递这一轮 + 清掉这一格草稿（值已进对话流，留着会把上一句带进下一次输入）。
 * 这里的清空是乐观的：那一轮若被边界拒绝，`useAgentStore.send` 的 catch 是真身，会把这一格原样还回来。
 *
 * 「送出后清空输入框」那枚开关关掉时不清（2026-10-06 批次 5-⑧）：消息照发，
 * 字留在格子里由自己删。清空点只有这一处与 useHotkeys 的 submit 分支，两处读同一枚偏好。 */
/**
 * 提示词一键增强：把承接口 / 伏笔 / 人物 / 用语规范补进草稿（取料编排在 utils/enhance-prompt-action）。
 */
async function onEnhancePrompt(): Promise<void> {
  const key = threadKey.value;
  const outcome = await enhanceDraftWithStory({
    draft: agent.draftOf(key),
    chapters: book.docs.filter((doc) => doc.kind === "chapter"),
    activeRelPath: book.activeDocTab,
    foreshadows: book.foreshadowRows
      .filter((row) => row.tone === "pending")
      .map((row) => row.title),
    characters: bible.activeEntries
      .filter((entry) => entry.type === "character")
      .map((entry) => entry.title),
    styleGuide: readStyleGuide(
      styleGuidePreferenceStorage(),
      book.meta?.id ?? book.rootPath ?? "no-book"
    ),
    readDoc: (relPath) => window.mochen.readDoc(relPath)
  });
  if (outcome.kind === "empty") {
    notif.notify({
      title: "先写一句要做什么",
      message: "输入框是空的——先写一句「续写这一章」之类，再点增强。",
      level: "info"
    });
    return;
  }
  if (outcome.kind === "already") {
    notif.notify({
      title: "已经增强过",
      message: "这条提示词已带上写前对齐，不会重复套一层。",
      level: "info"
    });
    return;
  }
  agent.setDraft(key, outcome.text);
  notif.notify({
    title: "提示词已增强",
    message: "已把本章承接口、伏笔、人物与用语规范补进输入框，可接着改再发。",
    level: "info"
  });
}
function onComposerSend(text: string): void {
  agent.send(text);
  // 自己刚发的话必须先出现在眼前：他可能刚刚翻到上面在读，这一下要算「主动回到最新」，而不是「松手状态继续松着」（松手的话他连自己那句都看不见）。
  sticking.value = true;
  unseenBelow.value = false;
  schedulePin();
  if (clearComposerAfterSend()) {
    agent.clearDraft(threadKey.value);
  }
}

/**
 * 键位接线（spec §5）：全局 keydown 有且只有一处——现在住 App.vue（设置中心整页化后
 * 本组件在设置视图会被卸载，监听上移才能让 Ctrl+, / Esc 在设置页继续活着），这里不再装。
 * 这里删掉了原先的 onGlobalEscape —— 它的「Esc = 打断」已被 resolveEscape 的裁决（含收浮层那一支）取代，
 * 保留两处监听会变成两份 Esc 裁决（裁定 G5）。
 */

// 设置的可见性真身是 layout.currentView（设计决定 2）：
// 左栏的两枚入口、Ctrl+,、/model、Esc 全部读写同一个 currentView；整页视图挂载在 App.vue。

let timer: number | undefined;
onMounted(() => {
  agent.startListening();
  document.addEventListener("visibilitychange", onWindowVisibility);
  // 挂载就先贴一次底：切页回来 / 从设置中心回对话时，这一格里已经有整段历史，它默认停在最顶上——那是「上一轮的结尾」，不是「现在」。watch 只在**变化**时响，这一下只能在这里补。
  void nextTick(pinToBottom);
  // 挂载即读配置并**预拉模型清单**（2026-10-11）：过去名单只在点开「模型 ▾」那一刻才拉，首开必等一次网络往返；预拉进缓存后点开就是秒开。失败不落缓存，真打开时再试。
  void provider.warmModelCache();
  // 额度自动轮询（2026-12-05）：余额是上游账号的事实，应用里没有任何动作能让它变，只能定时去问。
  provider.startQuotaPolling();
  timer = window.setInterval(() => agent.tick(), 1000);
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", onWindowVisibility);
  if (pinFrame !== 0) cancelAnimationFrame(pinFrame);
  if (timer !== undefined) window.clearInterval(timer);
  provider.stopQuotaPolling();
});
</script>

<template>
  <main class="conversation-pane" :class="{ 'is-welcome': welcomeHome }" aria-label="智能体对话">
    <header class="conversation-header">
      <div class="conversation-heading-start">
        <div>
          <!-- 2026-11-28：标题的「主语」换成作品/章节。以前第一眼读到的是「墨宸 · 主笔」，作品名只是一句灰色后缀；现在先把「你在写哪一章」立成标题。 -->
          <strong v-if="book.meta" class="context-caption" :title="`主上下文：${contextTitle}`">{{
            contextTitle
          }}</strong>
          <template v-else>
            <strong>{{ agentLabel }}</strong>
          </template>
        </div>
      </div>
      <CenterHeaderActions />
    </header>

    <div class="conversation-scroll-shell">
      <div
        ref="scrollEl"
        class="conversation-scroll transient-scrollbar"
        @scroll.passive="onConversationScroll"
      >
        <div v-if="messagesEmpty" class="conversation-empty">
          <BookWorkbench
            v-if="book.activeDocTab === null"
            :has-book="book.hasBook"
            :agent-label="agentLabel"
            :cards="cards"
            :suggestions="suggestions"
            @pick="onWorkbenchPick"
            @suggestion="onWorkbenchSuggestion"
          />
          <ChapterChatEmpty
            v-else
            :agent-label="agentLabel"
            :suggestions="suggestions"
            @suggestion="onWorkbenchSuggestion"
          />
          <AgentWelcomeShortcuts :shortcuts="welcomeShortcuts" @pick="onPrefillFromTimeline" />
          <p v-if="orphanError" class="error-line">{{ orphanError }}</p>
        </div>

        <div v-else-if="hydrating && !hydratedEmpty" class="conversation-empty">
          <p class="hydrating-line">正在恢复这一条线程…</p>
        </div>

        <div v-else class="message-list agent-column">
          <AgentTimeline
            :items="items"
            :tail="tail"
            :running="running"
            :emotion="assistantFace"
            :agent-label="agentLabel"
            @prefill="onPrefillFromTimeline"
          />

          <div v-if="pendingTotal" class="proposal-stack">
            <!-- 两条以上才给批量入口：只有一条时它和卡上的「仅这一次批准」是同一件事。 -->
            <div v-if="pendingTotal > 1" class="proposal-bulk">
              <span>本轮共 {{ pendingTotal }} 条待审</span>
              <button type="button" :disabled="acceptingAll" @click="acceptAll">
                {{ acceptingAll ? "正在接受…" : `本轮全部接受（${pendingTotal} 条）` }}
              </button>
            </div>
            <ProposalCard
              v-for="card in openCards"
              :key="card.proposal.id"
              :view="card"
              :turn-label="turnLabel(card)"
              @decide="(decision, guidance) => decide(card.proposal.id, decision, guidance)"
            />
            <!-- 设定提案（2026-11-20）：同一轮里提出的新人物 / 新地点，批准后追加进设定库。 -->
            <BibleProposalCard
              v-for="card in openBibleCards"
              :key="card.proposal.id"
              :view="card"
              :turn-label="turnLabel(card)"
              @decide="(decision, guidance) => decide(card.proposal.id, decision, guidance)"
            />
          </div>

          <!-- 已裁决的卡默认折叠（F-1：不再把「已写入」也摊在最底部抢位置）。 -->
          <details v-if="settledCards.length || settledBibleCards.length" class="settled-stack">
            <summary class="settled-summary">
              已裁决的提案 · {{ settledCards.length + settledBibleCards.length }} 条
            </summary>
            <div class="settled-cards">
              <ProposalCard
                v-for="card in settledCards"
                :key="card.proposal.id"
                :view="card"
                :turn-label="turnLabel(card)"
                @decide="(decision, guidance) => decide(card.proposal.id, decision, guidance)"
              />
              <BibleProposalCard
                v-for="card in settledBibleCards"
                :key="card.proposal.id"
                :view="card"
                :turn-label="turnLabel(card)"
                @decide="(decision, guidance) => decide(card.proposal.id, decision, guidance)"
              />
            </div>
          </details>

          <!-- 上次会话未处理（D1）：回放的未裁决卡，按钮禁用，绝不伪装成可批准。 -->
          <details v-if="expiredCards.length || expiredBibleCards.length" class="expired-stack">
            <summary class="expired-summary">
              {{ PROPOSAL_STATUS_LABELS.expired }} ·
              {{ expiredCards.length + expiredBibleCards.length }} 条
            </summary>
            <div class="expired-cards">
              <ProposalCard
                v-for="card in expiredCards"
                :key="card.proposal.id"
                :view="card"
                :turn-label="turnLabel(card)"
                @decide="(decision, guidance) => decide(card.proposal.id, decision, guidance)"
              />
              <BibleProposalCard
                v-for="card in expiredBibleCards"
                :key="card.proposal.id"
                :view="card"
                :turn-label="turnLabel(card)"
                @decide="(decision, guidance) => decide(card.proposal.id, decision, guidance)"
              />
            </div>
          </details>

          <p v-if="orphanError" class="turn-error">{{ orphanError }}</p>

          <!-- 写后自动体检：只在真的写过、且查出东西时出现（store 已把「没跑过」与「跑过没毛病」分开）。 -->
          <AutoCheckupCard :thread-key="threadKey" />
        </div>
      </div>
      <ConversationLocator :items="items" />
      <!-- 松手之后才会出现（`unseenBelow`）：下面在长东西，给一枚回去的钮。
           它挂在 scroll-shell 上、不跟着滚——挂在滚动容器里的话，滚上去之后它自己也滚没了。 -->
      <button v-if="unseenBelow" class="scroll-to-bottom" type="button" @click="jumpToBottom">
        <AppIcon class="scroll-to-bottom-icon" name="chevron" :size="13" />
        <span>回到最新</span>
      </button>
    </div>

    <!-- 多稿候选面板（P0-②）：贴在中栏转录区与输入区之间——它说的是「刚刚这一轮跑出来的几稿」，
         属于转录区那一段内容，不该被挤到状态栏下面（状态栏贴着输入卡，还兼顾挑完之后的回执）。 -->
    <DraftCandidates
      v-if="draftSet"
      :drafts="draftSet.drafts"
      :draft-set-id="draftSet.draftSetId"
      @pick="(index) => void agent.pickDraft(index)"
      @discard="void agent.discardDrafts()"
    />
    <div class="agent-statusbar">
      <!-- 2026-11-28 大厂感：空闲时不再挂一句「就绪」当常驻文案——那是开发态的状态词，
           不是产品文案；出错、排队、上一轮完成这些**有信息**的状态照旧显示。 -->
      <span v-if="statusLine && statusLine !== '就绪'" class="status-line">{{ statusLine }}</span>
      <!-- 「继续」这一枚（2026-11-20）：上一轮收得不好时给一条真出口。
           它在状态栏里而不是时间线上，因为状态栏本来就是"上一轮怎么了"的那一行；
           悬停说明写清这一下会发生什么（重发上一句），不许让它变成一句黑箱按钮。 -->
      <button
        v-if="resumeAffordance"
        class="status-action status-action-resume"
        type="button"
        :title="resumeAffordance.title"
        @click="resumeTurn"
      >
        {{ resumeAffordance.label }}
      </button>
      <span v-if="book.notice" class="status-note">{{ book.notice }}</span>
      <span v-if="agent.notice" class="status-note status-note-agent">{{ agent.notice }}</span>
      <!-- 落盘失败不能只报不救：查看是哪几份、再存一次，都在这条状态栏上。 -->
      <span v-if="flushFailedNames" class="status-flush">
        <span class="status-note">设定未存好</span>
        <button type="button" class="status-action" @click="revealFlushFailures">查看</button>
        <button type="button" class="status-action" :disabled="flushRetrying" @click="retryFlush">
          {{ flushRetrying ? "正在重试…" : "重试保存" }}
        </button>
      </span>
      <!-- 上下文占用读数（2026-11-20 · 主线第一刀）：原先挂在输入卡上方的绑定条里，
           而绑定条只在「这一格还没有消息」时显形——于是对话一开始，这个读数就永久消失，
           而那恰恰是长会话最需要它的时候（这一轮还能塞下多少）。
           状态栏是常驻的那一行：作者每轮结束都会扫它一眼，读数落在这里才对。 -->
      <ContextMeter />
    </div>

    <ComposerBox
      :welcome="welcomeHome"
      :running="running"
      :ready="ready"
      :model-value="agent.draftOf(threadKey)"
      :has-book="book.hasBook"
      :context-bar-visible="contextBarVisible"
      :permission-mode="book.meta?.permissionMode ?? null"
      :work-mode="workModeOf(book.meta ?? {})"
      :permission-saving="book.metaSaving"
      :permission-menu-open="book.hasBook && book.permissionMenuOpen"
      :thinking-level="agent.thinkingLevel"
      :thinking-wire="provider.activeThinkingWire"
      :thinking-capability="provider.activeCapability"
      :web-search-enabled="agent.webSearchEnabled"
      :sample-count="agent.sampleCount"
      :disabled-tools="agent.disabledTools"
      :model-label="provider.modelLabel"
      :base-url="provider.activeBaseURL"
      @update:model-value="agent.setDraft(threadKey, $event)"
      @send="onComposerSend"
      @stop="agent.stop()"
      @open-permission-menu="book.togglePermissionMenu()"
      @close-permission-menu="book.closePermissionMenu()"
      @toggle-work-mode="void book.toggleWorkMode()"
      @toggle-web-search="agent.toggleWebSearch()"
      @cycle-draft-sample="agent.cycleDraftSample()"
      @open-tool-roster="rosterOpen = true"
      @toggle-tool="agent.toggleTool($event)"
      @open-model-select="openModelSelect"
      @open-palette="referenceMenu.summon('/')"
      @run-command="referenceMenu.runCommand($event)"
      @open-mention="referenceMenu.summon('@')"
      @enhance-prompt="void onEnhancePrompt()"
    />

    <!-- #106 裁定 D1：`/` 的真身只剩输入卡里那份行内菜单（ComposerBox 挂的 ComposerReferenceMenu），
         旧的第二块命令面板连同它的样式段一并退役——留着它就是同一张命令表两份渲染。 -->
    <ToolRoster
      v-if="rosterOpen"
      :web-search-enabled="agent.webSearchEnabled"
      :disabled-tools="agent.disabledTools"
      @toggle="agent.toggleTool"
      @close="rosterOpen = false"
    />
    <!-- 贴 chip 的下拉（2026-10-07）：锚点是点开它的那枚 chip，元素随事件一起交上来。
         v-if 上多一个 modelAnchor —— 没有锚点就不渲染，绝不弹一个飞到屏幕角落的黑盒。 -->
    <ModelSelect
      v-if="modelsOpen && modelAnchor"
      :anchor="modelAnchor"
      :result="provider.models"
      :loading="provider.modelsLoading"
      :current="provider.modelLabel"
      :switching="provider.switching"
      :switch-error="provider.switchError"
      :capability-levels="provider.activeThinkingLevels"
      :capability-level="provider.activeThinkingLevel"
      :capability-writing="provider.capabilityWriting"
      :quota="provider.activeQuota"
      :quota-loading="provider.quotaLoading"
      @close="modelsOpen = false"
      @retry="provider.loadModels(true)"
      @open-settings="openModelSettings"
      @select="(name) => void chooseModel(name)"
      @set-level="(level) => void setModelLevel(level)"
    />
  </main>
</template>

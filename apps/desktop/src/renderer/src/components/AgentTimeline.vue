<!-- 中栏四层流式渲染：类名沿用 deepwrite 的 message/message-body（见 ATTRIBUTION.md），卡片样式自有 -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { sourceKey, type AgentEvent } from "@mochen/contracts";
import {
  buildTailBlocks,
  buildTimeline,
  EMPTY_TAIL,
  markStaleFailures,
  SOURCE_LIST_PREVIEW,
  toolStatusLabel,
  type StreamingTail,
  type TimelineBlock
} from "../utils/timeline";
import AppIcon from "./AppIcon.vue";
import ThinkingWindow from "./ThinkingWindow.vue";
import { THINKING_LIVE_LABEL, thinkingWindowState } from "../utils/thinking-window";
import { unfenceProseBlocks } from "../utils/chat-fence";
import { isMostlyChinese } from "../utils/text-script";
import { markdownToSimpleHtml } from "@mochen/fs-store/export-shared";
import { formatHistoryTime } from "../utils/history-time";
import { useNotificationStore } from "../stores/useNotificationStore";
import { copyText } from "../utils/clipboard";
import {
  ASK_AGAIN_VIEW,
  COPY_DONE_MS,
  COPY_NOTICES,
  actionsForSpeaker,
  type MessageActionView
} from "../utils/message-actions";
import { hasMessageText } from "../utils/message-text";
import { summarizeError } from "../utils/error-summary";
import { buildTurnElapsed } from "../utils/turn-elapsed";
import {
  INTERRUPTED_RECOVERY_ACTIONS,
  interruptedDraftOf,
  recoveryTextOf,
  type InterruptedBlockLike,
  type InterruptedRecoveryId
} from "../utils/interrupted-recovery";

const props = defineProps<{
  items: AgentEvent[];
  tail: StreamingTail;
  running: boolean;
  /** 助手头像这一刻该画哪种表情；判定唯一真身在 utils/emotion-signal.ts。 */
  emotion: string;
  /** 轮首署名的名字（「墨宸 · 主笔」那一路）。由中栏把顶栏同一个 agentLabel 传下来。 */
  agentLabel: string;
}>();
/**
 * 头像改成固定画像后（2026-11-10），「只给最后一条动」这套判据连同 emotion prop 一起退场：
 * 静态图不需要分谁是 live 谁不是。表情球与 emotion-signal 仍留在仓库里，
 * 以后要拿它做独立的状态指示再接线。
 */
/**
 * 只随已落定事件重建（2026-12-03）：流式期每来一个 token 都重跑整条时间线，
 * 长对话会明显拖慢。尾巴单独算，最后再拼起来——未变的块靠模板的 v-memo 复用。
 */
const settledBlocks = computed<TimelineBlock[]>(() => buildTimeline(props.items, EMPTY_TAIL));
/**
 * 每一轮的处理耗时表（2026-12-17，对齐 deepwrite 原版消息顶部的「已处理 2秒」）。
 * 判据与文案都在 utils/turn-elapsed.ts；这里只把表按 user 事件 id 索引好交给模板。
 * 只按已落盘事件算——正在流的那一轮由 ThinkingWindow 的实时态接管，不会同时在场。
 */
const turnElapsed = computed(() => buildTurnElapsed(props.items));
const liveBlocks = computed<TimelineBlock[]>(() => buildTailBlocks(props.tail));
const blocks = computed<TimelineBlock[]>(() => {
  const live = liveBlocks.value;
  if (live.length === 0) return settledBlocks.value;
  // 尾巴算「线程又往前走了一步」：它一出现，之前的失败条就该降成历史。
  return markStaleFailures([...settledBlocks.value, ...live]);
});

/**
 * 渲染用的块序列（2026-12-17）：在每一条**带耗时**的 user 块后面插一枚独立的 `elapsed` 块。
 *
 * 为什么不把耗时行塞进 user 块里：user 那一节在 density 档是 `display:flex; justify-content:flex-end`，
 * 里面任何子元素都会被推到右边——气泡靠右是对的，但「已处理 X秒 / 处理完成」在 deepwrite 原版里
 * 是**助手侧顶部**的独立一行（截图里根本不含用户气泡），必须顶格靠左。⇒ 让它成为独立的 section，
 * 排在气泡与助手过程块之间，与正文同一条左缘。
 *
 * 只在这层插、`buildTimeline` 一个字不动——后者的输出被 timeline.test.ts 逐块精确断言钉住。
 */
type RenderBlock = TimelineBlock | { kind: "elapsed"; id: string; label: string };
const renderBlocks = computed<RenderBlock[]>(() => {
  const out: RenderBlock[] = [];
  for (const block of blocks.value) {
    out.push(block);
    if (block.kind === "user") {
      const elapsed = turnElapsed.value[block.id];
      if (elapsed !== undefined) {
        out.push({ kind: "elapsed", id: `${block.id}-elapsed`, label: elapsed.label });
      }
    }
  }
  return out;
});

/**
 * 哪些助手正文是「这一轮的第一条」（2026-12-02 界面基准）。
 * 头像撤掉后，署名只在轮首出现一次：用户消息开启新一轮，轮内第一条 message 挂名字，
 * 之后的过程块、第二条正文都不重复。判据只在这里，模板只读这一格。
 */
const signedIds = computed(() => {
  const ids = new Set<string>();
  let awaitingName = true;
  for (const block of blocks.value) {
    if (block.kind === "user") {
      awaitingName = true;
      continue;
    }
    if (block.kind === "message" && awaitingName) {
      ids.add(block.id);
      awaitingName = false;
    }
  }
  return ids;
});

/**
 * 失败条的可见文案只留人话（判据在 utils/error-summary.ts，这里只渲染）：
 * 模型错误收敛成「模型服务暂时不可用（401）」；免费额度/上游限流收敛成
 * 「免费模型额度用完了：14:10 后再试，或在模型选择里换一个模型」。
 * 上游 request id 与完整原文仍在 `title` 上，排查时悬停可见。
 */

/**
 * 助手正文走 markdown 渲染（2026-10-10）。
 *
 * **这里此前压根没有渲染**：`.message-content` 的类名写着 `message-markdown`、
 * `theme-runtime.css` 里 `.message-markdown pre/code/a` 的样式也早就写好了，
 * 可模板是 `<p class="message-text">{{ block.text }}</p>`——纯文本插值。
 * 于是模型吐什么符号就显示什么符号：`**粗体**`、`## 标题`、`- 列表`、代码围栏，
 * 全部原样躺在屏上。用户报的就是这个。
 *
 * **用的是仓库里那一份**（`@mochen/fs-store/export-shared`，`DocumentPane.vue` 引的是同一个
 * 子路径），不是新写的第二份实现——那里面还住着 XSS 回归线（先整体 escapeHtml 再套规则，
 * 顺序不能反，见 `export-service-markdown.test.ts`）。渲染层不许引 fs-store 的 barrel
 * （会把 Node 模块拖进 bundle），子路径是边界检查明文声明的那条。
 *
 * 模板只调用它、自己不判定。
 */
function messageHtml(text: string): string {
  // 先拆「中文正文被包进围栏」的块（2026-11-10）：提示词已要求不出代码块，
  // 但历史消息改不回来，那类块渲染出来是一片等宽小字的灰块。判据在 utils/chat-fence.ts。
  return markdownToSimpleHtml(unfenceProseBlocks(text).text);
}
/**
 * 空窗期那一格（批次 5-㊹）。判据在 utils 里，模板只读 `open`——
 * 「当前这一轮还没产出」这件事只有那一处说了算。
 */
const thinkingWindow = computed(() =>
  thinkingWindowState({ running: props.running, items: props.items, tail: props.tail })
);

/**
 * 点开一条来源（2026-10-06 批次 5-⑨）。
 * 走 preload 那条唯一递 URL 的通道，主进程按 http/https 白名单放行（见 main/web-source-link.ts）。
 * 这里不 catch：失败会变成渲染层的一条未处理拒绝，用户点不动就是点不动，
 * 比弹一个「打开失败」更不打扰——那类提示条本仓还没做过，不在这一批里顺手发明一个。
 */
function openSource(url: string): void {
  void window.mochen.openWebSource(url);
}

/**
 * 消息操作条（2026-10-25 · §173）：一条消息上能做什么。
 *
 * **用户原话**：「你光参考了 UI，没有参考它的功能，因为我那个对话的功能不全，还有很多问题。」
 * ⇒ 这一族动作补的就是「功能」那一半：
 * ① 复制（助手回复 / 自己那句）——写稿最常干的一件事，原来**整仓一次剪贴板都没调过**；
 * ② 改一改再问（自己那句）——把原话填回输入框，用户改完再发（**不自动发**：
 * 已经发出去的话是历史，不该被偷偷改写）。
 *
 * 动作清单住在 `utils/message-actions.ts`（判据只有一份）；
 * 写入剪贴板走 `utils/clipboard.ts`（成功与失败只有那一份）；
 * 「填回输入框」交给**上装层**——它才有 store 与那格输入框。
 */
const emit = defineEmits<{ prefill: [text: string] }>();
const notif = useNotificationStore();

/**
 * 刚复制成功的那条消息 id（2026-12-18）：图标短暂翻成 ✓，只给真正进剪贴板的那次翻；
 * 失败照旧只有失败提示。时长在 utils/message-actions 那一份，这里只负责计时。
 */
const copiedId = ref<string | null>(null);
let copiedTimer: number | null = null;

function markCopied(blockId: string): void {
  copiedId.value = blockId;
  if (copiedTimer !== null) window.clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => {
    copiedId.value = null;
    copiedTimer = null;
  }, COPY_DONE_MS);
}

onBeforeUnmount(() => {
  if (copiedTimer !== null) window.clearTimeout(copiedTimer);
  copiedTimer = null;
});

/** 复制一段话：成没成都说成人话（不许假装成功）。 */
async function copyMessage(text: string, blockId: string): Promise<void> {
  const ok = await copyText(text);
  notif.notify(ok ? COPY_NOTICES.ok : COPY_NOTICES.failed);
  if (ok) markCopied(blockId);
}

/** 「改一改再问」/「再问一次」：把那句话交给上装层填回输入框。 */
function askAgain(text: string): void {
  emit("prefill", text);
}

/**
 * 被打断消息上的「存为草稿 / 接着写」（2026-12-18）：两枚都只把一段字交给上装层填进输入框
 * （走 store 的 prefillComposer 唯一入口），不直接改稿、也不自动发送。
 */
function recoverFromInterrupted(id: InterruptedRecoveryId, block: InterruptedBlockLike): void {
  const draft = interruptedDraftOf(block);
  if (draft === null) return;
  emit("prefill", recoveryTextOf(id, draft));
}

/** 动作分发：清单在 utils，这里只把 id 落到动作上。 */
function runAction(action: MessageActionView, text: string, blockId: string): void {
  if (action.id === "copy") {
    void copyMessage(text, blockId);
    return;
  }
  askAgain(text);
}

/** 刚复制成功的那一格（只认 copy 那枚钮，同一条消息上的「改一改再问」不跟着亮）。 */
function isCopied(blockId: string, action: MessageActionView): boolean {
  return action.id === "copy" && copiedId.value === blockId;
}

/**
 * 动作按钮的图标（2026-12-06 用户：不要那枚大字「复制」，参考主流聊天软件的复制键）。
 * 只换呈现，文案仍是 utils/message-actions 那一份——`aria-label` 与悬停 `title` 都读它。
 * 2026-12-18：复制成功后在原位置翻成 ✓（只认成功），过一会儿自己翻回复制图标。
 */
function actionIcon(action: MessageActionView, blockId: string): "copy" | "edit" | "check" {
  if (isCopied(blockId, action)) return "check";
  return action.id === "copy" ? "copy" : "edit";
}
</script>

<template>
  <div class="agent-timeline">
    <section
      v-for="block in renderBlocks"
      :key="block.id"
      v-memo="[block, copiedId]"
      class="agent-block"
      :data-kind="block.kind"
      :data-block-id="block.id"
    >
      <div v-if="block.kind === 'user'" class="user-block">
        <div class="user-line">
          <!-- 2026-12-02 界面基准：对话流里不放头像。
               自己的话靠右、助手的话靠左，位置已经说明「谁在说话」；
               头像每一条都要重新解释一次身份，是聊天玩具的第一号信号。
               哪些话是谁说的由左右位置承担，屏幕阅读器仍能从消息结构读出先后。 -->
          <p class="user-text">{{ block.text }}</p>
        </div>
        <!-- 【§173】自己那句话上的操作条：复制 / 改一改再问。
             动作清单在 utils/message-actions.ts（判据只有一份），这里只接线。
             空的不挂动作（真机在这本书的历史里翻出过两条空正文的助手消息，
             挂一枚「复制」点下去必然失败）：判定是 utils 那边的 hasMessageText。 -->
        <div v-if="hasMessageText(block.text)" class="message-actions message-actions--right">
          <button
            v-for="action in actionsForSpeaker('user')"
            :key="action.id"
            type="button"
            class="message-action"
            :class="{ 'is-done': isCopied(block.id, action) }"
            :aria-label="action.label"
            :title="action.title"
            @click="runAction(action, block.text, block.id)"
          >
            <AppIcon :name="actionIcon(action, block.id)" :size="14" />
          </button>
        </div>
      </div>

      <details v-else-if="block.kind === 'thinking'" class="thinking-card" :open="block.streaming">
        <summary>
          <AppIcon name="info" :size="15" />
          <span>思考过程</span>
          <em v-if="block.interrupted" class="tail-flag">已打断</em>
          <em v-else-if="block.streaming" class="tail-flag is-live">{{ THINKING_LIVE_LABEL }}</em>
          <!-- 批次 5-⑭：折起来时把摘要**露一行**。
               真机量到一整轮里三行「思考摘要」，每行 24px，summary 上的字只有标签、
               正文整段藏在折起来的身体里——三行加起来信息量是零，看着像卡住了。
               显不显示交给 CSS（`:not([open])`），模板不自己判一次。 -->
          <!-- 2026-11-10：非中文的思考不露这一行。模型常拿英文推理（真机那条是
               「The user is greeting me with 你好…」），露出来就是一屏英文；
               判据在 utils/text-script.ts，展开后原文一字不少。 -->
          <span v-if="isMostlyChinese(block.text)" class="thinking-peek">{{ block.text }}</span>
          <!-- 2026-11-08：折起来时这里是一行灰字、展开后是一张卡，形态变化要有一枚可读的开关标记。
               与 `.tool-raw` 同一个 chevron 语言（收=0°、开=90°），11px 不抢标题。 -->
          <AppIcon class="thinking-caret" name="chevron" :size="11" />
        </summary>
        <p class="thinking-text">{{ block.text }}</p>
      </details>

      <div v-else-if="block.kind === 'plan'" class="plan-card">
        <header class="card-head">
          <AppIcon name="list" :size="15" />
          <span>计划</span>
        </header>
        <ul class="plan-list">
          <li
            v-for="(item, index) in block.items"
            :key="`${block.id}-${index}`"
            :class="{ 'is-done': item.done }"
          >
            <AppIcon :name="item.done ? 'check' : 'minus'" :size="13" />
            <span>{{ item.text }}</span>
          </li>
        </ul>
      </div>

      <!-- 工具卡（2026-12-01）：整张卡可折。收起时 summary 露「做了什么」——
           工具名 + 一行人话参数 + 状态；展开才给完整参数、原始回执与来源。
           跑通的一步默认收起（长链里几十张卡摊开等于没有重点），
           失败 / 没搜到的默认展开（那正是要用户处理的那一步）。 -->
      <details
        v-else-if="block.kind === 'tool'"
        class="tool-card"
        :class="{ 'is-failed': block.status === 'failed', 'is-empty': block.status === 'empty' }"
        :open="block.status !== 'done'"
      >
        <summary class="card-head tool-card-summary">
          <AppIcon name="terminal" :size="15" />
          <span class="tool-label">{{ block.label }}</span>
          <!-- 收起时露一行「这一步做了什么」：参数已是人话（toolArgsText 转过）。
               展开后正文里那份完整参数把它顶掉，不在卡头重复。 -->
          <span v-if="block.args" class="tool-peek">{{ block.args }}</span>
          <em>{{ toolStatusLabel(block.status) }}</em>
          <AppIcon class="tool-caret" name="chevron" :size="11" />
        </summary>
        <div class="tool-body">
          <!-- 2026-10-07 用户裁定「只显示文字，不用显示代码」：这一行是人话（toolArgsText 转过），
               所以不画等宽字体。**只动显示**：原始 args 仍原样留在工具事件里、也仍随会话落盘，
               那是给模型读与回放用的；解析不了 / 没登记人话版的参数原样摆回代码体——
               那张卡正是排查入口，换成漂亮话等于把线索毁了。判定在 utils/tool-args.ts。 -->
          <p v-if="block.args" class="tool-args" :class="{ 'is-plain': block.argsPlain }">
            {{ block.args }}
          </p>
          <!-- 批次 5-⑪：原始回执默认折起来，但**只在这张卡同时有来源清单时**折——
               那是同一批数据的两种排版，回执里还摊着 360 的跳转链（真机一张卡量到 398px 高，
               真正给人点的清单被压在它下面）。没有清单时（失败原因、换个词重搜）那句话就是要读的内容，
               折起来等于把唯一有用的信息藏了。判定在 utils/timeline.ts 的 rawFolded。
               折叠只影响显示，不影响这份文本出现在工具事件里（它本来就是给模型读的）。 -->
          <details v-if="block.resultText" class="tool-raw" :open="!block.rawFolded">
            <summary>
              <AppIcon name="chevron" :size="11" />
              <span>原始回执</span>
            </summary>
            <pre class="tool-result">{{ block.resultText }}</pre>
          </details>
          <div v-if="block.sources.length > 0" class="tool-sources">
            <p class="tool-sources-head">这次搜索找到 {{ block.sources.length }} 条来源</p>
            <ol class="source-list">
              <li
                v-for="(source, index) in block.sources.slice(0, SOURCE_LIST_PREVIEW)"
                :key="`${block.id}-src-${index}`"
              >
                <button
                  type="button"
                  class="source-open"
                  :title="source.url"
                  @click="openSource(source.url)"
                >
                  <span class="source-key">{{ sourceKey(source.url) }}</span>
                  <span class="source-title">{{ source.title }}</span>
                </button>
                <p v-if="source.snippet" class="source-snippet">{{ source.snippet }}</p>
              </li>
            </ol>
            <!-- 批次 5-⑭：剩下的折起来。十条全摊开时这张卡量到 874px、吃掉 70% 可视区，
                 用户那句问和模型那句答都被挤没了（见 utils/timeline.ts 的 SOURCE_LIST_PREVIEW）。 -->
            <details v-if="block.sources.length > SOURCE_LIST_PREVIEW" class="source-more">
              <summary>展开其余 {{ block.sources.length - SOURCE_LIST_PREVIEW }} 条</summary>
              <ol class="source-list">
                <li
                  v-for="(source, index) in block.sources.slice(SOURCE_LIST_PREVIEW)"
                  :key="`${block.id}-src-rest-${index}`"
                >
                  <button
                    type="button"
                    class="source-open"
                    :title="source.url"
                    @click="openSource(source.url)"
                  >
                    <span class="source-key">{{ sourceKey(source.url) }}</span>
                    <span class="source-title">{{ source.title }}</span>
                  </button>
                  <p v-if="source.snippet" class="source-snippet">{{ source.snippet }}</p>
                </li>
              </ol>
            </details>
          </div>
        </div>
      </details>

      <p v-else-if="block.kind === 'error'" class="error-line" :class="{ 'is-stale': block.stale }">
        <span class="error-at">{{ formatHistoryTime(block.at) }} ·</span
        ><span class="error-text" :title="block.text">{{ summarizeError(block.text) }}</span>
        <!-- 【§173】失败条上的「再问一次」：把失败前那一句填回输入框，
             改完再发一次（失败必须看得见，而「看得见」要连着「能重问」）。 -->
        <button
          v-if="block.retryText"
          type="button"
          class="message-action error-retry"
          :title="ASK_AGAIN_VIEW.title"
          @click="askAgain(block.retryText)"
        >
          {{ ASK_AGAIN_VIEW.label }}
        </button>
      </p>

      <!-- 用量播报（2026-10-15）：文案已在 utils/token-usage 组好，这里只渲染 text。
           必须在末尾 `v-else`（message 分支）之前，否则 usage 块会掉进 message 渲染。 -->
      <p v-else-if="block.kind === 'usage'" class="usage-line">{{ block.text }}</p>

      <p v-else-if="block.kind === 'interrupted'" class="interrupted-line">
        已打断 · {{ block.pending }} 条提案仍在等待审批
      </p>

      <!-- 2026-12-17 对齐 deepwrite：助手侧顶部那两行「已处理 X秒 / 处理完成」。
           它是独立的一节（不是 user 块的子元素），所以顶格靠左、与正文同一条左缘。 -->
      <p v-else-if="block.kind === 'elapsed'" class="turn-elapsed">
        <span class="turn-elapsed-status">{{ block.label }}</span>
        <span class="turn-elapsed-done">处理完成</span>
      </p>

      <div v-else class="message-line" :class="{ 'is-streaming': block.streaming }">
        <!-- 2026-12-02 界面基准：助手正文就是页面正文，左侧顶格、无头像、无气泡。
             ChatGPT / Claude / Cursor 的对话流里都没有头像；去掉它比去掉气泡更关键。 -->
        <div class="message-body">
          <span v-if="signedIds.has(block.id)" class="message-name">{{ agentLabel }}</span>
          <div class="message-content message-markdown">
            <!--
              **这一格从纯文本改成 markdown 渲染**（2026-10-10）：原先是 `{{ block.text }}`，
              模型吐什么符号就显示什么符号。`<p>` 换成 `<div>` 是必须的——
              渲染器的输出自带 `<p>`，再套一层 `<p>` 就是非法嵌套（浏览器会自动拆开，间距全乱）。
              `tail-flag` 仍在 `.message-content` 里、与正文平级，不受 v-html 影响（v-html 只接管它自己那一格）。
            -->
            <!-- eslint-disable vue/no-v-html -- 放行理由：与 DocumentPane 预览区同一条路径。
                 messageHtml 调的是 markdownToSimpleHtml（真身在 @mochen/fs-store/export-shared，
                 与 DocumentPane 的 previewHtml 是同一个函数），它先整体 escapeHtml 源文再套 markdown 规则，
                 裸标签进不来；回归线见 packages/fs-store/test/export-service-markdown.test.ts
                 与 packages/fs-store/test/markdown-ordered-list.test.ts。 -->
            <div class="message-text" v-html="messageHtml(block.text)" />
            <!-- eslint-enable vue/no-v-html -->
            <em v-if="block.interrupted" class="tail-flag">已打断</em>
          </div>
        </div>
      </div>
      <!-- 停止之后写了一半的正文的去处（2026-12-18）：作者按了停止，半截文字此前只能挂在流里。
           两枚动作都只是把一段字交给上装层填进输入框（不直接改稿、不自动发送）；
           文案与判定都在 utils/interrupted-recovery.ts，这里只渲染。 -->
      <div v-if="interruptedDraftOf(block) !== null" class="interrupted-recovery">
        <span class="interrupted-recovery-lead">写到一半停了：</span>
        <button
          v-for="recovery in INTERRUPTED_RECOVERY_ACTIONS"
          :key="recovery.id"
          type="button"
          class="interrupted-recovery-button"
          :title="recovery.title"
          @click="recoverFromInterrupted(recovery.id, block)"
        >
          {{ recovery.label }}
        </button>
      </div>
      <!-- 【§173】助手回复上的操作条：复制。
           写稿最常干的一件事（把写好的段落拿走），而原来整仓一次剪贴板都没调过。
           空正文不挂（同上：挂一枚点不成的钮只是噪音）。
           【2026-11-28】从气泡里搬到气泡外（与自己那句一致）：动作条隐形时仍占 24px，
           困在气泡里会把短回复撑成一只底边空一截的胖泡；搬出来后气泡只包文字。 -->
      <!-- 2026-12-02：这一条只属于助手正文。它此前没有 kind 守卫，
           于是每一条用户消息下面也挂了一份隐形动作条（opacity 0 但仍占 28px），
           真机量到用户块 110px 高、正文只有 46px——轮距被撑成两倍多。 -->
      <div v-if="block.kind === 'message' && hasMessageText(block.text)" class="message-actions">
        <button
          v-for="action in actionsForSpeaker('assistant')"
          :key="action.id"
          type="button"
          class="message-action"
          :class="{ 'is-done': isCopied(block.id, action) }"
          :aria-label="action.label"
          :title="action.title"
          @click="runAction(action, block.text, block.id)"
        >
          <AppIcon :name="actionIcon(action, block.id)" :size="14" />
        </button>
        <!-- 2026-12-17 对齐 deepwrite：助手消息的操作条带一个时间（截图右下角的「13:14」）。
             落盘事件才有 ts（block.at），流式 tail 没有就不画；格式化复用 error 行那一份。 -->
        <span v-if="block.at" class="message-at">{{ formatHistoryTime(block.at) }}</span>
      </div>
    </section>

    <!-- 空窗期那一行放在时间线**末尾**：它是这一轮的助手位，摆在最后才挨着输入卡，
         摆到开头会插在上一轮的回答中间（真机上时间线是追加的，开头那个位置属于上一轮）。 -->
    <ThinkingWindow :open="thinkingWindow.open" />
  </div>
</template>

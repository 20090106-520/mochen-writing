import { watch } from "vue";
import { threadKeyFor, useAgentStore } from "../stores/useAgentStore";
import { useBookStore } from "../stores/useBookStore";
import { useNotificationStore } from "../stores/useNotificationStore";
import { AI_RECHECK_REQUEST, AI_REVIEW_REQUEST, reviewVerdictOf } from "../utils/review-request";

type ReviewRunId = "ai-review" | "ai-recheck" | "auto-revise";

/** 两轮审稿只差「指令」与「回执」：共用同一套守卫与同一枚临时档案覆盖。 */
const REVIEW_RUN = {
  "ai-review": {
    title: "AI 审稿",
    request: AI_REVIEW_REQUEST,
    done: "已交给审稿 AI：批注会出现在中栏，全部采纳后会自动复核。"
  },
  "ai-recheck": {
    title: "AI 复审",
    request: AI_RECHECK_REQUEST,
    done: "已交给审稿 AI 复核上一轮修改：结论会出现在中栏。"
  },
  "auto-revise": {
    title: "自动修订",
    request: AI_REVIEW_REQUEST,
    done: ""
  }
} as const;

/** 审稿 + 两次复审：自动采纳最多两轮，最后一轮只验收不再改。 */
const AUTO_REVISE_TURNS = 3;

/**
 * AI 审稿 / 复审 / 自动修订（2026-12-11 评审→修订闭环）。
 *
 * 只在点击时发一轮：以审稿档案读当前章，让模型按逻辑/人物/节奏/连续性出
 * `propose_patch` 批注提案。书级档案仍是用户在用的主笔——覆盖只活在这一轮
 * （`profileId` 字段），审完 chip 不会跳。
 *
 * 【自动修订的停机判据】只认复审正文里独立一行的 `结论：通过 / 结论：仍需处理`。
 * 模型顺口说「通过了」不算；没有明确结论就停在原地，不替作者猜。
 * 最多两轮修订 + 一次最终验收，之后无论结论如何都停——不做无限循环。
 *
 * 从 DocumentPane 抽出：那个文件已贴 800 行上限，这里只封装「检查当前章 + 发一轮」，
 * 不碰任何面板开关。store 在调用时取，和组件里直接 useXxxStore() 是同一份实例。
 */
export function startAiReview(tool: ReviewRunId = "ai-review"): void {
  const run = REVIEW_RUN[tool];
  const book = useBookStore();
  const agent = useAgentStore();
  const notify = useNotificationStore();
  const rel = book.activeDocTab;
  if (rel === null) {
    notify.notify({ title: run.title, message: "先打开要审的章节。", level: "info" });
    return;
  }
  if (agent.threads[threadKeyFor(rel)]?.running === true) {
    notify.notify({
      title: run.title,
      message: "这一轮还在跑，等它跑完再发起审稿。",
      level: "info"
    });
    return;
  }
  if (tool === "auto-revise") {
    void autoRevise(book, agent, notify, rel);
    return;
  }
  // 审稿前的提案快照：本轮结束后只认新增的那些，别把上一轮还挂着的提案算进来。
  const before = new Set(Object.keys(agent.proposals));
  const sent = agent.send(run.request, {
    rememberForRestore: false,
    profileId: "reviewer",
    sampleCount: 1
  });
  notify.notify({ title: run.title, message: run.done, level: "info" });
  if (tool === "ai-review") void autoRecheckWhenAllWritten(book, agent, notify, rel, before, sent);
}

/**
 * 自动修订：审稿 → 自动采纳 → 复审，最多两轮修改，最后一次只验收。
 *
 * 每一轮都重新确认「作者还停在这一章」：中途换章就静默停，绝不把修改写到新章上。
 * 采纳走的是和人工点击同一条 `decide` 通路（主进程唯一写盘），失败就停，不绕过任何闸。
 */
async function autoRevise(
  book: ReturnType<typeof useBookStore>,
  agent: ReturnType<typeof useAgentStore>,
  notify: ReturnType<typeof useNotificationStore>,
  rel: string
): Promise<void> {
  const key = threadKeyFor(rel);
  notify.notify({
    title: "自动修订",
    message: "开始自动修订：最多两轮修改，批注会自动采纳，最后统一验收。",
    level: "info"
  });
  for (let turn = 0; turn < AUTO_REVISE_TURNS; turn += 1) {
    if (book.activeDocTab !== rel) return;
    const before = new Set(Object.keys(agent.proposals));
    const request = turn === 0 ? AI_REVIEW_REQUEST : AI_RECHECK_REQUEST;
    await agent.send(request, {
      rememberForRestore: false,
      profileId: "reviewer",
      sampleCount: 1
    });
    await settleTurn(agent, key);
    const thread = agent.viewOf(key);
    if (thread.endedAs !== "done") {
      notify.notify({
        title: "自动修订",
        message: thread.lastError === "" ? "这一轮没有跑完，自动修订停在原地。" : thread.lastError,
        level: "warning"
      });
      return;
    }
    const ids = Object.keys(agent.proposals).filter((id) => !before.has(id));
    if (turn > 0) {
      const verdict = reviewVerdictOf(lastMessageText(agent, key));
      if (verdict === "pass") {
        notify.notify({ title: "自动修订", message: "复审通过，自动修订结束。", level: "info" });
        return;
      }
      if (verdict === null) {
        notify.notify({
          title: "自动修订",
          message: "复审没给出明确结论，已停下让你看批注。",
          level: "warning"
        });
        return;
      }
      // 最后一轮只验收，不再自动采纳。
      if (turn === AUTO_REVISE_TURNS - 1) {
        notify.notify({
          title: "自动修订",
          message: "两轮后仍需处理：请看中栏最后的复审结论。",
          level: "warning"
        });
        return;
      }
    }
    if (ids.length === 0) {
      notify.notify({
        title: "自动修订",
        message:
          turn === 0
            ? "审稿没有提出可执行的修改，已结束。"
            : "复审说仍需处理，但没有给出可执行的修改；请手动看批注。",
        level: "info"
      });
      return;
    }
    for (const id of ids) {
      if (agent.proposals[id]?.status !== "pending") continue;
      const result = await agent.decide(id, "accept-once", "");
      if (result === null || !result.ok) {
        notify.notify({
          title: "自动修订",
          message: result?.message ?? "写入失败，已停下让你手动处理。",
          level: "warning"
        });
        return;
      }
    }
  }
}

/** 等渲染层把 turn-end 事件收进来：IPC 回执可能先于事件到达，直接读 endedAs 会读到上一轮。 */
async function settleTurn(agent: ReturnType<typeof useAgentStore>, key: string): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    const thread = agent.viewOf(key);
    if (!thread.running && thread.endedAs !== "") return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** 复审的最后一条正文——结论行只可能在它里面。 */
function lastMessageText(agent: ReturnType<typeof useAgentStore>, key: string): string {
  const items = agent.viewOf(key).items;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item?.type === "message") return item.text;
  }
  return "";
}

/**
 * 全部采纳后自动复审：盯着本轮新增的提案，等它们全部有终态再决定要不要发复审。
 *
 * 用 `watch` 而不是在提案卡里挂钩：卡片有单条、批量、快捷键三条审批路径，
 * 挂在任何一条上都会漏掉另外两条；这里只认「状态真的到了终态」。
 * 一次性 watcher：终态一到就停，另配 30 分钟兜底，避免作者一直不处理时长期挂着。
 */
async function autoRecheckWhenAllWritten(
  book: ReturnType<typeof useBookStore>,
  agent: ReturnType<typeof useAgentStore>,
  notify: ReturnType<typeof useNotificationStore>,
  rel: string,
  before: ReadonlySet<string>,
  sent: Promise<void>
): Promise<void> {
  await sent;
  const ids = Object.keys(agent.proposals).filter((id) => !before.has(id));
  if (ids.length === 0) return;
  const statusesOf = (): (string | undefined)[] => ids.map((id) => agent.proposals[id]?.status);
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const settle = (statuses: readonly (string | undefined)[]): void => {
    if (finished) return;
    // 还有卡片没处理：等下一次状态变化。
    if (statuses.some((status) => status === undefined || status === "pending")) return;
    finished = true;
    stopWatch();
    if (timer !== null) clearTimeout(timer);
    // 只要有一条被拒 / 没写成，就不自动追问；作者想继续可手动点「AI 复审」。
    if (statuses.some((status) => status !== "written")) return;
    // 作者已经换章：别把复审发到新章上，静默停在这里。
    if (book.activeDocTab !== rel) return;
    agent.send(AI_RECHECK_REQUEST, {
      rememberForRestore: false,
      profileId: "reviewer",
      sampleCount: 1
    });
    notify.notify({
      title: "AI 复审",
      message: "修改已写入，已自动交给审稿 AI 复核。",
      level: "info"
    });
  };
  const stopWatch = watch(statusesOf, settle);
  timer = setTimeout(
    () => {
      if (finished) return;
      finished = true;
      stopWatch();
    },
    30 * 60 * 1000
  );
  // 提案可能在 turn-end 之前就已被「全部接受」：先按当前状态补一次判定。
  settle(statusesOf());
}

/**
 * 实时事件 → 线程视图的归约（2026-12-11 从 useAgentStore 拆出：那份文件贴着 800 行预算）。
 *
 * 为什么这条边界成立：`reduceEvent` 只做一件事——把一条 `AgentEvent` 折进线程视图，
 * 并顺带维护提案两表、notice 与写入后的重读。它不碰订阅、不碰发送、不碰水合；
 * 水合那一路（agent-session-view）也只是拿同一个出口回放历史提案（`fetchDiff: false` /
 * `absorbWrites: false`），两条路对同一份事件给出同一个答案。
 *
 * 宿主以第一参递进来，拿到的就是 store 那份响应式真身（写法同 agent-session-view 的
 * SessionViewHost、agent-slash-dispatch 的 SlashDispatchHost）。store 侧保留同名方法只做转交，
 * 因为测试与回放都按 `reduceEvent` 这个名字调。
 */
import type { AgentEvent } from "@mochen/contracts";
import { type BibleProposalView, type ProposalView, type ThreadView } from "../utils/agent-thread";
import { useBookStore } from "./useBookStore";

/** 宿主（useAgentStore）里被归约读写的那几格与方法：结构对得上就行，不另造第二份视图。 */
export interface EventReduceHost {
  notice: string;
  proposals: Record<string, ProposalView>;
  bibleProposals: Record<string, BibleProposalView>;
  loadDiff(proposalId: string): Promise<void>;
}

export function reduceAgentEvent(
  host: EventReduceHost,
  thread: ThreadView,
  event: AgentEvent,
  options?: { fetchDiff?: boolean; absorbWrites?: boolean }
): void {
  thread.items.push(event);
  if (event.type === "reasoning") {
    thread.streaming.reasoning = "";
    return;
  }
  if (event.type === "message") {
    thread.streaming.message = "";
    return;
  }
  if (event.type === "proposal") {
    host.proposals[event.proposal.id] = {
      proposal: event.proposal,
      status: "pending",
      message: "",
      diff: ""
    };
    // 实时路径默认取 diff；回放路径显式传 false，重启后绝不给每条历史提案白打一次 IPC（M1）。
    if (options?.fetchDiff !== false) void host.loadDiff(event.proposal.id);
    return;
  }
  if (event.type === "bible-proposal") {
    host.bibleProposals[event.proposal.id] = {
      proposal: event.proposal,
      status: "pending",
      message: ""
    };
    return;
  }
  if (event.type === "bible-written") {
    const written = host.bibleProposals[event.proposalId];
    if (written) {
      written.status = "written";
      written.message = `已加入设定库：${event.title}。`;
    }
    return;
  }
  if (event.type === "error") {
    thread.lastError = event.message;
    // 缺陷③的 live 半边（评审 T3-1）：带 proposalId 的 error 是主进程「这条提案已确定失效」的
    // 实时口径——applyDecision 只在 pending 已删的三条分支带上它。自动批准（accept-session /
    // accept-prefix）跑在主进程的 autos 队列里，渲染层拿不到 DecisionResult，失败只剩这一条
    // error，于是那张已死的卡在重启前一直显示可批准——卡不许说谎。
    // 规则：只在那张卡仍是 pending 时收编成 stale（严格 ===，written / cancelled / rejected /
    // expired / stale / failed 一律不重判）。不带 proposalId 的 error（模型 503、读盘 io、
    // 档位收紧）一个字都不动：那几条分支的 pending 还在，卡仍可批准，改判就是说谎。
    // 这条只减授权：不造 pending、不动 queued；回放侧仍以 replayProposalStatuses 为权威
    // （水合规则 6 会用它覆盖这些卡的 status，两条路对同一张盘给出同一个答案）。
    if (event.proposalId !== undefined) {
      const card = host.proposals[event.proposalId];
      if (card !== undefined && card.status === "pending") card.status = "stale";
      const bibleCard = host.bibleProposals[event.proposalId];
      if (bibleCard !== undefined && bibleCard.status === "pending") {
        bibleCard.status = "stale";
        bibleCard.message = event.message;
      }
    }
    return;
  }
  if (event.type === "written") {
    const written = host.proposals[event.proposalId];
    if (written) {
      written.status = "written";
      written.message = "";
    }
    // D1：status/message 是规则6/规则8 的依赖，回放也必须落；但实时提示与文档重读
    // 属实时路径副作用——回放 N 条历史 written 若照常吸收，会在重启瞬间打 N 次
    // readDoc 并用陈旧文案覆盖实时 notice，故由 absorbWrites 单独关闸（默认开）。
    if (options?.absorbWrites !== false) {
      host.notice = `已写入 ${event.docRelPath}${event.backupRelPath ? "，原稿已备份" : ""}`;
      // absorbAgentWrite 内部已把重读失败收成中文 notice（Wave A 偏离 2），这里不再包 try。
      void useBookStore().absorbAgentWrite(event.docRelPath, event.fingerprint);
    }
    return;
  }
  if (event.type !== "decision") return;
  // 设定提案与正文提案的裁决语义相同，但要落在各自的表上。
  const bible = host.bibleProposals[event.proposalId];
  if (bible !== undefined) {
    if (event.decision === "cancel") bible.status = "cancelled";
    if (event.decision === "deny-with-guidance") {
      bible.status = "rejected";
      bible.message = event.guidance;
    }
    return;
  }
  const view = host.proposals[event.proposalId];
  if (!view) return;
  // 批准类的终态由 written / decide 返回值落，这里只处理两种即时裁决。
  if (event.decision === "cancel") view.status = "cancelled";
  if (event.decision === "deny-with-guidance") {
    view.status = "rejected";
    view.message = event.guidance;
  }
}

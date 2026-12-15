import {
  BIBLE_PROPOSAL_TYPE_LABELS,
  BIBLE_PROPOSAL_TYPES,
  type BibleEntry,
  type BibleProposal,
  type BibleProposalType
} from "@mochen/contracts";
import type { ToolContext, ToolOutcome } from "@mochen/agent-runtime";

/**
 * `propose_bible` 的真身（2026-12-05 从 doc-tools-host.ts 外移）。
 *
 * 【为什么外移】宿主贴着 800 行的行数预算（tools/check-source-line-budget.mjs），
 * 与 `doc-tools-search.ts`、`doc-tools-vitality.ts` 同一种拆法：宿主只转交来源与参数，
 * 判据与措辞都住在这里。这一刀是补「人物语言指纹」两格时顶出来的——指纹要判类型、
 * 要截断、要在回执里说明没带，宿主那 60 行装不下了。
 *
 * 【纪律：只提不落盘】与正文提案同一条：这里一个字都不写盘，批准仍走 `bible-approval.ts`。
 */

/** 设定条目的正文上限：不是拒收，是截断——模型偶尔会把整段小传塞进来。 */
export const BIBLE_PROPOSAL_CONTENT_MAX = 2000;

export interface ProposeBibleDeps {
  context(): ToolContext;
  newId(): string;
  now(): string;
  /** 设定库现状：提案那一刻就查「库里是不是已经有这条」。缺省 ⇒ 当空表。 */
  bible?: (() => Promise<readonly BibleEntry[]>) | undefined;
  /** 登记提案的回调；缺省 ⇒ 回「没接上通道」，不假装记下了。 */
  onBibleProposal?: ((proposal: BibleProposal) => void) | undefined;
}

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value : "";
}

export async function runProposeBible(
  deps: ProposeBibleDeps,
  args: Record<string, unknown>
): Promise<ToolOutcome> {
  const deny = (text: string): ToolOutcome => ({ ok: false, text, proposals: [] });

  // 通道没接上就说没接上：假装记下了会让模型以为设定已经进库，下一轮继续引用一条不存在的设定。
  if (deps.onBibleProposal === undefined) return deny("这一轮没接上设定提案通道，设定没有记。");
  const type = str(args, "type").trim() as BibleProposalType;
  if (!(BIBLE_PROPOSAL_TYPES as readonly string[]).includes(type))
    return deny(
      "设定类型只能是 character（人物）、location（地点）、timeline（时间线）或 stance（作者立场）。"
    );
  const title = str(args, "title").trim();
  if (title === "") return deny("设定条目必须有名字，设定没有记。");
  // 库里已有同名同类的条目就不必再提（2026-12-05）：批准那一步会把重复卡判成失效，
  // 用户看到的是一张点了没用的卡；模型则以为「记下了」继续引用。这里先按 `类型:名称`
  // 查一次（与 bibleMergeKeyOf 同一把键），直说「已经有了」，要改就在设定面板里改。
  const known = (await deps.bible?.()) ?? [];
  const exists = known.find(
    (entry) => entry.type === type && entry.title.trim() === title && entry.archived !== true
  );
  if (exists !== undefined)
    return deny(
      `设定库里已经有${BIBLE_PROPOSAL_TYPE_LABELS[type]}「${title}」，没有重复提案；` +
        "要改它就在设定面板里改那条。"
    );
  const why = str(args, "why").trim();
  if (why === "") return deny("必须给出中文理由 why，用户要在审批卡片上看这条。");
  // 正文截断而不是拒收：模型偶尔会把整段人物小传塞进来，截一半比整条丢掉更可用。
  const content = str(args, "content").slice(0, BIBLE_PROPOSAL_CONTENT_MAX);
  // 人物语言指纹两格（2026-12-05）：只对人物有意义。别的类型带了就在回执里说明没带，
  // 不悄悄丢——模型以为记下了、库里却没有，下一章它就照着一条不存在的指纹写。
  const isCharacter = type === "character";
  const rawVoice = str(args, "voice").trim();
  const rawTaboo = str(args, "taboo").trim();
  const voice = isCharacter ? rawVoice.slice(0, BIBLE_PROPOSAL_CONTENT_MAX) : "";
  const taboo = isCharacter ? rawTaboo.slice(0, BIBLE_PROPOSAL_CONTENT_MAX) : "";
  const proposal: BibleProposal = {
    id: deps.newId(),
    // turnId 由装配层覆写成这一轮的真实 id（host 不知道本轮编号）。
    turnId: "",
    threadKey: deps.context().docRelPath ?? "unbound",
    type,
    title,
    content,
    ...(voice === "" ? {} : { voice }),
    ...(taboo === "" ? {} : { taboo }),
    why,
    createdAt: deps.now()
  };
  deps.onBibleProposal(proposal);
  const dropped =
    !isCharacter && (rawVoice !== "" || rawTaboo !== "")
      ? "（说话方式与忌讳只对人物有意义，这条没带；要在人物卡上写就提一条 type=character。）"
      : "";
  return {
    ok: true,
    text:
      `设定提案 ${proposal.id}（${BIBLE_PROPOSAL_TYPE_LABELS[type]}「${title}」）已生成，等待用户批准；` +
      `未批准前设定库没有改动。${dropped}`,
    proposals: []
  };
}

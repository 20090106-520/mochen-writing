export const AGENT_TOOL_NAMES = [
  "read_doc",
  "list_docs",
  "search_docs",
  "propose_patch",
  "write_doc",
  "web_search",
  // 2026-10-11 追加 web_read（网页正文抓取）：web_search 只回标题+摘要，扫榜/资料任务
  // 拿不到正文；这一枚把一条来源的网页正文剥出来给模型读。同样主进程出网、不要 key。
  "web_read",
  // 2026-10-23 追加 use_skill（技能自选，放宽 spec §11）：技能此前只能由用户手选挂入；
  // 这一枚让模型自己列技能库、按需载入。只读，不写盘、不出网。
  "use_skill",
  // 2026-12-12 追加 read_skill_file：技能正文里常写「详见 references/xx.md」，
  // 只给 SKILL.md 时那句话等于指了一个模型读不到的地方。这一枚按「技能 id + 目录内路径」
  // 读那份附属文件。只读，落点与形状闸住在 fs-store 的 readSkillFile。
  "read_skill_file",
  // 2026-11-20 追加 propose_bible：模型此前只能读设定库，新人物/新地点只能用户手填。
  // 它**不进 WRITE_TOOLS**：不写正文，走的是另一条「设定提案」审批通道。
  "propose_bible",
  // 2026-12-05 追加 check_vitality：写完自查用的只读读数（活性三枚 + 与本书已完稿的对比 +
  // 最像机器的三处）。只读、不出网、不落盘，所以归公共只读集，六档案都调得到。
  // 纪律见 text-vitality.ts：三枚读数只作相对比较，不作绝对判据、不聚合、不进任何闸。
  "check_vitality",
  // 2026-12-15 追加 diagnose_golden3：黄金三章诊断的规则层（移植自 dsh-novel-writer，MIT）。
  // 只读、不出网、不落盘；判据见 golden-three.ts（字数/对话占比/章末钩子/开场钩子/设定灌输/
  // 冲突词密度六条），分数只用于快速定位，不是终判、不进任何闸。
  "diagnose_golden3"
] as const;
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/** 只有这两个工具会产生待写入动作；其余都是只读参考（web_search 出网但只读，不落盘）。 */
export const WRITE_TOOLS = [
  "propose_patch",
  "write_doc"
] as const satisfies readonly AgentToolName[];
export type WriteToolName = (typeof WRITE_TOOLS)[number];

export function isWriteTool(name: AgentToolName): name is WriteToolName {
  return (WRITE_TOOLS as readonly AgentToolName[]).includes(name);
}

/** 会出网的两枚工具。联网开关（输入区那枚 chip）闸的是**这一类**，不是 web_search 一枚。 */
export const WEB_SEARCH_TOOL_NAME = "web_search";
export const WEB_READ_TOOL_NAME = "web_read";
export const NETWORK_TOOL_NAMES = [WEB_SEARCH_TOOL_NAME, WEB_READ_TOOL_NAME] as const;
export type NetworkToolName = (typeof NETWORK_TOOL_NAMES)[number];

export function isNetworkTool(name: AgentToolName): boolean {
  return (NETWORK_TOOL_NAMES as readonly string[]).includes(name);
}

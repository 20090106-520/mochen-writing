import {
  AGENT_TOOL_NAMES,
  isNetworkTool,
  isWriteTool,
  type AgentToolName
} from "@mochen/contracts";

/**
 * 工具 ▾ 的真清单（task #101）。
 *
 * 行集合**只能**从 contracts 的 `AGENT_TOOL_NAMES` 映射出来：名字、条数、顺序都是那一份数据，
 * 这里不抄第二份名单。`TOOL_LABELS` 用 `Record<AgentToolName, …>` 而非普通对象——
 * contracts 加了第六个工具而这里漏了一行，裸 tsc 当场报 TS2741（缺键），
 * 比一枚「清单里没有这个工具」的假面板诚实得多。
 *
 * 清单报的是**这一轮真带出去**的那几枚，不是花名册全集（2026-11-09 说明更新）：
 * ① 联网开关关掉时，两枚出网工具跟着从清单里消失；
 * ② 工具清单与「更多」二级目录都能逐枚摘下工具，真身是 `agent.disabledTools` + `toggleTool`，
 *    `toolsFor` / `toolGateOf` 两处同时摘掉，模型既看不到它、仿历史里硬调也会被闸住。
 *    早期那句「画成开关就是按了没反应的按钮」已不成立——通路接上之后它是一枚真开关。
 * ③ 运行时仍由模型自选（`tool_choice: "auto"`），这里的开关只能**摘掉**，不能替它挑。
 */
export interface ToolRosterRow {
  /** 模型看到的 function 名，与出站 tools 里一字不差。 */
  name: AgentToolName;
  /** 中文短名。 */
  label: string;
  /** 读 / 写：来自 contracts 的 isWriteTool，不在这份文件里重数一遍 WRITE_TOOLS。 */
  kind: "读" | "写";
  /** 这一枚工具对用户意味着什么。 */
  effect: string;
}

const TOOL_LABELS: Record<AgentToolName, { label: string; effect: string }> = {
  read_doc: { label: "读文稿", effect: "把整篇原稿读给它看，改稿的锚点逐字取自这里。" },
  list_docs: { label: "列清单", effect: "列出书稿文件清单，可按文稿类型过滤。" },
  search_docs: { label: "全书检索", effect: "子串检索整本书，返回路径:行号:内容，最多 20 条。" },
  propose_patch: {
    label: "提修改",
    effect: "对一处原文提出替换，生成待你批准的修改提案卡，不直接写盘。"
  },
  write_doc: {
    label: "写全篇",
    effect: "新建或整篇重写一份文稿，同样要你逐条批准，并受权限档约束。"
  },
  web_search: {
    label: "联网搜索",
    effect:
      "免费联网搜索（无需 API key）：先试 DuckDuckGo，再退到必应，最后 360 搜索，回执写明是谁答的。" +
      "query 请用 2–4 个关键词，别把整句问题塞进去——源只认开头的词，整句会被拆成词义查询。" +
      "标题/链接/摘要带编号返回，工具卡里能逐条点开核对；要保存需再整理写进文稿。"
  },
  web_read: {
    label: "读网页",
    effect:
      "抓一条网页链接的正文（配合联网搜索用：先搜到清单，再读其中一条的全文）。" +
      "已去掉脚本与导航杂讯，过长会截断并注明；只收 http/https 链接。"
  },
  // 2026-10-23 技能自选：只读工具，模型自己列技能库、按需载入正文照着做（spec §11 放宽）。
  use_skill: {
    label: "查技能",
    effect:
      "查技能库：先列出所有可用技能（名称 + 说明），再按需载入某一个的正文照着做。" +
      "技能是提示词，改不了盘；模型会自选，你不必手动挂入。"
  },
  // 2026-12-12 技能附属文件：技能正文里点的 references/*.md 这一类，靠这一枚读得到。
  read_skill_file: {
    label: "读技能附件",
    effect:
      "按技能 id + 目录内路径读一份技能自带的附属文件（references/… 之类，最多两层、只收文本类）。" +
      "只读、不出网；超过 64 KB 会截断并注明。"
  },
  // 2026-11-20 设定提案：不写正文，只生成一张待批准的设定卡（因此不算「写」工具）。
  propose_bible: {
    label: "提设定",
    effect:
      "把新人物 / 新地点 / 新时间线提成一条设定提案，你批准后才进设定库；" + "不批准一个字都不写。"
  },
  // 2026-12-05 写完自查：只读读数，不写盘、不出网。
  check_vitality: {
    label: "量活性",
    effect:
      "量一段文字的活性、质感、信息密度与对白声音读数（字串熵 / 句长突发度 / 字多样性 / 段落错落 / " +
      "具体性 / 解释与交代的密度 / 对白与叙述的句长差），与本书已完稿的正文比一比，并挑出最像机器的三处。" +
      "读数只作相对比较，不是及格线，也不拦稿。"
  },
  // 2026-12-15 黄金三章诊断（移植自 dsh-novel-writer 的规则层）：只读，不写盘、不出网。
  diagnose_golden3: {
    label: "诊黄金三章",
    effect:
      "给开篇前三章做结构诊断（规则层）：按开场钩子 / 主角亮相 / 冲突引入 / 爽点密度 / 章末悬念 / " +
      "设定灌输六维打分，并列出带原文证据的问题（字数、对话占比、章末与开场钩子、设定灌输、冲突词密度）。" +
      "主角亮相规则层不判；分数只用于快速定位，不是终判，也不拦稿。"
  }
};

export function toolRoster(webSearchEnabled: boolean): ToolRosterRow[] {
  // 联网开关关掉的那一轮，两枚出网工具（web_search / web_read，判据 NETWORK_TOOL_NAMES）
  // 都不在出站 tools 里（映射在 wireToolsFor）——清单再列它们就是一行指向不存在工具的假账，
  // 所以这两行跟着开关一起消失。
  return AGENT_TOOL_NAMES.filter((name) => !isNetworkTool(name) || webSearchEnabled).map(
    (name) => ({
      name,
      label: TOOL_LABELS[name].label,
      kind: isWriteTool(name) ? "写" : "读",
      effect: TOOL_LABELS[name].effect
    })
  );
}

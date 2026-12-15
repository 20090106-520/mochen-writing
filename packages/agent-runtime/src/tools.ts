import {
  AGENT_TOOL_NAMES,
  defaultProfile,
  type AgentProfile,
  type AgentToolName,
  type EditProposal,
  type PermissionMode,
  type WebSource,
  type WorkMode
} from "@mochen/contracts";
import { wireToolsFor } from "./per-run-fields.js";
import type { AssistantToolCall } from "./chat-message.js";
import type { ChatToolSpec } from "./provider-client.js";

/** 派发层向 host 暴露的当前会话上下文。 */
export interface ToolContext {
  docRelPath: string | null;
  permissionMode: PermissionMode;
  /**
   * 工作模式（2026-10-05 批次 4）。必填、无默认：老书的「没有这一格 ⇒ 直接动手」
   * 由调用方用 contracts 的 `workModeOf(meta)` 解析一次再传进来——
   * 把整个 meta 摊给 host 不合适，而在这里兜个默认值就等于两处各有一份（铁律 6）。
   */
  workMode: WorkMode;
  /**
   * 这一轮用的档案（P0-1）。工具白名单与写入范围都以它为准。
   * 可缺省只为兼容既有测试宿主；生产装配（agent-service.buildHost）每一轮都显式传。
   */
  profile?: AgentProfile;
}

export interface ToolOutcome {
  ok: boolean;
  text: string;
  proposals: EditProposal[];
  /**
   * 这一轮联网工具带回的来源（2026-10-06 批次 5-⑨；2026-10-11 起 web_read 也带——
   * 它读的那一页本身就是来源）。`text` 是给模型读的人话排版，`sources` 是给界面点的数据——
   * 两者同源不同用，渲染层不从 text 里反解 URL（那是把排版当成数据源）。
   */
  sources?: WebSource[];
  /**
   * 工具**跑通了，但没东西可给**（2026-10-06 批次 5-⑮）。web_search 搜不到、web_read
   * 读完剥不出正文都会带。
   *
   * 为什么单开一个字段而不是把 `ok` 改成三态：`ok` 答的是「这次调用有没有出错」，
   * 而「源都能用，只是这个说法没搜着东西」**不是错**——对模型来说那是一条正常的回执，
   * 它据此去换关键词就够了。把它记成 `ok: false` 会让工具循环以为要报错；
   * 可只记成 `ok: true` 又让界面无从区分，于是工具卡一律显示「完成」——
   * 一次没搜着的搜索看上去像是搜到了（真机截图即如此）。
   *
   * 所以这是**第三种情形**，不是第二个布尔：它只说「空」，不说「坏」。
   */
  empty?: boolean;
}

/** Task 8 的 runTurn 只认这个接口；Task 10 给 fs 实现，测试给假实现。 */
export interface ToolHost {
  context(): ToolContext;
  /**
   * 名字放宽到 string（2026-10-07 批次 5-㉘）：花名册仍是那七枚（§6），
   * 但**插件注册进来的工具**也要能叫得动，而插件的工具名运行时才知道。
   * 用方法签名（非箭头属性）⇒ 参数双变，已有实现不写 `extraSpecs` 也照样成立。
   */
  call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
  /**
   * 插件工具的规格。**没有插件就返回空数组**，这时对外行为与插件之前逐字一致。
   * 刻意放在 host 上而不是做成全局可变表：全局表在单测里会互相污染，
   * 而 host 是每一轮自己造的那一个，天然隔离。
   */
  extraSpecs?(): ChatToolSpec[];
}

export function toolNameOf(name: string): AgentToolName | null {
  return (AGENT_TOOL_NAMES as readonly string[]).includes(name) ? (name as AgentToolName) : null;
}

/** 插件工具的规格（没有就是空数组）。 */
export function extraSpecsOf(host: ToolHost): ChatToolSpec[] {
  const specs = host.extraSpecs?.() ?? [];
  // 插件不许顶掉花名册那五个的名字：同名时**丢掉插件那份**，
  // 而不是让它覆盖——模型发来 read_doc 时，用户要的是本仓的实现。
  return specs.filter((spec) => toolNameOf(spec.name) === null);
}

/** 花名册那七枚 + 插件注册进来的那些：本轮还没按开关过滤之前的全量。 */
function rosterSpecs(host: ToolHost): ChatToolSpec[] {
  return [...TOOL_SPECS, ...extraSpecsOf(host)];
}

/**
 * 这一轮真正在场的工具清单（出站与派发的**同一份**判据，P1-2）。
 *
 * 改之前这里只有一句 `extraSpecsOf` 拼接、联网开关只作用在发给模型的 tools 上
 * （`wireToolsFor` 在 provider-client 那一处），于是「关掉联网」只是**看不见**，
 * 模型仿历史里那条 `web_search` 调一次照样真出网——清单和权限用了两套判据。
 * 现在两边都从这一个函数取，`wireToolsFor` 仍是唯一那份映射（这里调它，不改它）。
 *
 * P0-1（2026-11-08）：花名册工具再按 `profile.tools` 过一道白名单。此前只按联网开关
 * 与本轮禁用过滤，六档案的 `tools` 字段只是数据、运行时没生效——审稿档案名义上只读，
 * 实际仍拿得到 `write_doc`。插件工具不受档案限制：那是用户显式装的扩展。
 */
export function toolsFor(
  host: ToolHost,
  webSearchEnabled: boolean,
  disabledTools: readonly string[] = [],
  profile: AgentProfile = defaultProfile()
): ChatToolSpec[] {
  const allowed = rosterSpecs(host).filter((spec) => {
    const known = toolNameOf(spec.name);
    return known === null || profile.tools.includes(known);
  });
  return wireToolsFor(allowed, webSearchEnabled).filter(
    (spec) => !disabledTools.includes(spec.name)
  );
}

/**
 * 这个名字这一轮叫不叫得动，以及叫不动时那句给人看/给模型读的中文。
 * 判据与清单同源：`allowed` 就是「在这轮的 toolsFor 里」，理由也只有这一处措辞。
 *
 * 分成 `unknown` 与 `off-this-round` 两档是因为**处置不同**：
 * 前者是模型凭空造了一枚不存在的工具（走 error 事件，界面上没有对应的工具卡可画），
 * 后者是工具明明在、只是用户这一轮把它关了（走既有的工具失败回执，画一张「失败」的工具卡，
 * 用户在时间线上看得见「它想搜，被闸住了」，而不是一句飘着的错误）。
 */
export type ToolGate =
  | { allowed: true }
  | { allowed: false; kind: "unknown" | "off-this-round" | "not-for-profile"; reason: string };

export function toolGateOf(
  host: ToolHost,
  name: string,
  webSearchEnabled: boolean,
  disabledTools: readonly string[] = [],
  profile: AgentProfile = defaultProfile()
): ToolGate {
  const round = toolsFor(host, webSearchEnabled, disabledTools, profile);
  if (round.some((spec) => spec.name === name)) return { allowed: true };
  const roster = round.map((spec) => spec.name).join("、");
  if (!rosterSpecs(host).some((spec) => spec.name === name))
    return {
      allowed: false,
      kind: "unknown",
      reason: `模型请求了不存在的工具「${name}」，这条调用已被忽略。可用工具只有 ${roster}。`
    };
  // 工具在花名册里，但当前档案的白名单没开它（P0-1）：与「本轮被开关摘掉」是两回事，
  // 理由必须说对——否则模型会以为用户关了什么开关，反复换个写法重试。
  const known = toolNameOf(name);
  if (known !== null && !profile.tools.includes(known))
    return {
      allowed: false,
      kind: "not-for-profile",
      reason: `「${name}」不在这枚档案「${profile.name}」的工具范围里，这条调用已被忽略。当前可用工具只有 ${roster}。`
    };
  return {
    allowed: false,
    kind: "off-this-round",
    reason: disabledTools.includes(name)
      ? `这一轮你在输入区的工具面板里把「${name}」关掉了，所以它没有执行。要让它重新工作，点开工具面板把它切回「带上」再问一次。`
      : `这一轮的联网开关是关闭的，所以「${name}」没有执行，也一个字都没有出网。` +
        "要查网络资料请先在输入区打开联网开关再问一次；这一轮请基于已有文稿回答。"
  };
}

/**
 * 这个名字叫不叫得动：花名册那五个（或插件注册进来的那些）**并且**这一轮的开关没把它摘掉。
 * `webSearchEnabled` 是必填的第三枚——**故意不给默认值**：这一层漏判一次就是「关掉联网仍出网」
 * （P1-1/P1-2 的原案），默认值只会让新调用点悄悄复制同一个洞。
 */
export function isCallableTool(
  host: ToolHost,
  name: string,
  webSearchEnabled: boolean,
  disabledTools: readonly string[] = [],
  profile: AgentProfile = defaultProfile()
): boolean {
  return toolGateOf(host, name, webSearchEnabled, disabledTools, profile).allowed;
}

const object = (
  properties: Record<string, unknown>,
  required: string[] = []
): ChatToolSpec["parameters"] => ({
  type: "object",
  properties,
  ...(required.length > 0 ? { required } : {})
});

/** 花名册的唯一工具清单（§6：七枚，不多不少）；顺序与 AGENT_TOOL_NAMES 一致。 */
export const TOOL_SPECS: ChatToolSpec[] = [
  {
    // 2026-11-20 行长偏移：长章只读前 6000 字时，后半段模型永远读不到，改稿只能靠猜。
    // 用 from/lines 接着读；两个参数都可选，不传时回执与旧版逐字一致。
    name: "read_doc",
    description:
      "读书稿全文（含 frontmatter）。长章被截断时，用 from 指定起始行接着读后面。改稿前先用它确认原文逐字。",
    parameters: object(
      {
        doc: { type: "string", description: "书内相对路径，如 chapters/03-章名.md" },
        from: { type: "number", description: "可选：从第几行开始读（1 起，默认第 1 行）" },
        lines: { type: "number", description: "可选：最多读多少行，默认一直读到文末" }
      },
      ["doc"]
    )
  },
  {
    name: "list_docs",
    description:
      "列书名稿清单，可按类型过滤（chapter/volume/outline/worldview/character/faction/location/timeline/plot/material/glossary/skill）。",
    parameters: object({ kind: { type: "string", description: "可选：文稿类型" } })
  },
  {
    // 2026-10-22 扩形：原来只有 query，答不了「按人物卡搜」「哪些章提到漕运」这两类最常问的问题。
    // 新参数全是可选的，只给 query 时回执与旧版同一形状（逐行 路径:行号: 内容）。
    name: "search_docs",
    description:
      "全书检索：一次可搜正文、设定库条目与章末摘要（source 可选 docs/bible/recaps/all，默认 all）。" +
      "默认逐行返回「路径:行号: 内容」；" +
      "kind 只限定正文的一类文稿（chapter/character/location/worldview/foreshadow…）；" +
      'group="doc" 改为按篇聚合，只报每篇命中几处与首处位置——问「哪些章节提到漕运」时用这一档。' +
      "精确零命中时会自动按一字之差再扫一遍（只对正文），回执会写明那是容错命中，引用前必须核对原文。" +
      "找人物设定、前情事实时优先用它，比 read_doc 整章翻找省一轮。",
    parameters: object(
      {
        query: { type: "string", description: "要检索的字面文本" },
        source: {
          type: "string",
          description: "可选：只想看哪一类——正文、设定库、前情摘要，或者全都看（默认）。"
        },
        kind: {
          type: "string",
          description: "可选：只在某一类文稿里找（章节、人物卡、地点、世界观、伏笔、大纲……）。"
        },
        group: {
          type: "string",
          description:
            "可选：想先知道「哪几章提到它」就选「按篇」，想逐行看原文就选「逐行」（默认）。"
        },
        limit: {
          type: "number",
          description: "可选：最多返回多少处（逐行档）或多少篇（聚合档），默认 20，上限 50"
        }
      },
      ["query"]
    )
  },
  {
    name: "propose_patch",
    description: "提出一处替换：doc + anchor（文中唯一原文）+ replace + why（中文理由）。不写盘。",
    parameters: object(
      {
        doc: { type: "string" },
        anchor: { type: "string", description: "被替换的原文，必须逐字且唯一" },
        replace: { type: "string" },
        why: { type: "string", description: "中文修改理由，用户在卡片上看这条" }
      },
      ["doc", "anchor", "replace", "why"]
    )
  },
  {
    name: "write_doc",
    description: "整篇写入 doc（新建或重写）。同样需要用户逐条批准，且受权限档约束。",
    parameters: object(
      { doc: { type: "string" }, content: { type: "string" }, why: { type: "string" } },
      ["doc", "content", "why"]
    )
  },
  {
    name: "web_search",
    description:
      "联网搜索（免费源，无需 API key）。返回若干条结果的标题、链接与摘要，每条带编号。" +
      "结果本身不落盘——要保存就整理后用 write_doc 写进对应文稿（如素材库/技能库）。" +
      "在回复里引用其中任何一条时，必须带上它的编号和链接，让人能点进去核对。",
    parameters: object({ query: { type: "string", description: "搜索词，中英文皆可" } }, ["query"])
  },
  {
    // 2026-10-11 追加：web_search 只回标题+摘要；这一枚把其中一条来源的**网页正文**
    // 剥出来（去脚本/样式/导航，按码点截断）。顺序照 AGENT_TOOL_NAMES：排在 web_search 之后。
    name: "web_read",
    description:
      "读取一条网页链接的正文（优先用 web_search 结果里给出的链接）。" +
      "返回页面标题与正文纯文本（已去掉脚本、样式与导航杂讯；过长会截断并注明）。" +
      "只收 http/https 链接；同一页读完不必重复读。内容要保存就整理后用 write_doc 写进文稿。",
    parameters: object({ url: { type: "string", description: "要读的网页链接（http/https）" } }, [
      "url"
    ])
  },
  {
    // 2026-10-23 技能自选（spec §11 放宽）：不带参数列出技能库（id/名称/说明），
    // 带 skill（id）载入那一份正文。只读——技能是提示词文本，不改盘、不进文稿树。
    name: "use_skill",
    description:
      "技能库：不带参数调用会列出所有可用技能的 id、名称与说明；带上某个 id（参数 skill）再调一次，会返回该技能正文。" +
      "当用户的任务正好命中某个技能的用途时，先不带参数列一遍，再载入需要的那一个，照着它写的步骤做。",
    parameters: object({
      skill: {
        type: "string",
        description: "可选：要从技能库载入的技能 id；不给就先列出全部可用技能"
      }
    })
  },
  {
    // 2026-12-12 附属文件：use_skill 的回执会点名「这份技能还有 references/a.md」，
    // 这一枚就是读那一份的入口。参数只有两个，路径形状（最多三层、只收文本类扩展名）
    // 由 fs-store 的 readSkillFile 判——工具说明里不另抄一套规则，只把形状说给模型听。
    name: "read_skill_file",
    description:
      "读一份技能的附属文件（use_skill 回执里点名的 references/… 之类）。" +
      "skill_id 用完整的技能 id（形如「global:目录名」），path 是技能目录内的相对路径（如 references/checklist.md，最多三层）。" +
      "只读、不出网；超过 64 KB 会截断并注明。SKILL.md 本身仍用 use_skill 读。",
    parameters: object(
      {
        skill_id: {
          type: "string",
          description: "技能 id，形如 global:目录名（use_skill 回执里给的就是它）"
        },
        path: { type: "string", description: "技能目录内的相对路径，如 references/checklist.md" }
      },
      ["skill_id", "path"]
    )
  },
  {
    // 2026-11-20：模型此前只能读设定库，新人物/新地点只能用户手填，AI 不会记账。
    // 与正文提案同一条纪律：只提、不落盘；批准后才写进 story-bible.json。
    // 顺序照 AGENT_TOOL_NAMES：排在花名册末尾。
    // 2026-12-05 加 stance（作者立场）：批准一次之后每一轮装配都自动带上，
    // 「这本书站在哪一边」不必靠用户每轮手动提醒。
    name: "propose_bible",
    description:
      "把一条新设定记进设定库（人物 / 地点 / 时间线 / 作者立场）。只提案、不落盘：用户批准后才写进故事圣经。" +
      "人物写清身份、外貌、目标与关系，并带上他的语言指纹——voice 写他怎么说话（口头禅、惯用句长、" +
      "说不说敬语、会不会打断人），taboo 写他绝不会说出口的一句话；这两格批准后每一轮都会自动带上，" +
      "写对话时照它写，别让所有人都说同一种话。" +
      "地点写清方位与它在这本书里的作用；时间线写清何时发生、后果是什么；" +
      "作者立场写你对这本书的判断（你站在谁一边、你看重什么、哪些事你不肯写），一本书提一次就够。" +
      "只在故事里真的出现了新设定、或用户明确要求「记进设定」时调用，别把已有条目重提一遍。",
    parameters: object(
      {
        type: {
          type: "string",
          description: "character = 人物，location = 地点，timeline = 时间线，stance = 作者立场"
        },
        title: { type: "string", description: "条目名，如「沈青崖」「云州」「三年前那场大火」" },
        content: { type: "string", description: "条目正文，写清楚到以后不用再问一遍" },
        voice: {
          type: "string",
          description: "只对人物：他怎么说话（口头禅、惯用句长、说不说敬语、会不会打断人）"
        },
        taboo: {
          type: "string",
          description: "只对人物：他绝不会说出口的一句话"
        },
        why: { type: "string", description: "中文理由：为什么现在该把它记下来" }
      },
      ["type", "title", "why"]
    )
  },
  {
    // 2026-12-05 写完自查（只读）：活性三枚 + 质感三枚 + 密度两枚 + 声音两枚读数 + 与本书已完稿正文的同口径对比 + 最像机器的三处。
    // 顺序照 AGENT_TOOL_NAMES：排在花名册末尾。
    // 【为什么只读、不进闸】十枚读数只服务于相对比较（见 contracts/text-vitality.ts、text-texture.ts、
    // text-density.ts 与 dialogue-voice.ts 的纪律）：不作绝对判据、不加权聚合成总分、不进退稿闸。
    // 这一枚只是把读数摆到模型眼前，改不改、改哪儿仍由它自己与用户拍板。
    name: "check_vitality",
    description:
      "量一段文字的活性、质感、信息密度与对白声音读数，并与这本书已完稿的正文比一比：字串熵、句长突发度、字多样性，" +
      "段落长度突发度、模糊限定词密度、身体与数字锚点密度，解释性起手密度、交代性连接词密度，" +
      "对白与叙述的句长差、对白里的书面连接词密度，外加这一稿里最像机器的三处。" +
      "只读，不写盘、不出网。" +
      "读数只作相对比较，不是及格线：字数差得多时熵与多样性会偏高，模糊词与锚点密度随题材浮动大，" +
      "密度两枚只量引号外的叙述、声音两枚只量引号内的对白，别拿它当通过与否的判据。" +
      "写完一稿想自查时调用；不带参数就量当前章。",
    parameters: object({
      text: { type: "string", description: "可选：要量的文字（不给就量 doc 或当前章）" },
      doc: { type: "string", description: "可选：要量的文稿路径，如 chapters/03-章名.md" }
    })
  },
  {
    // 2026-12-15 黄金三章诊断（只读）：移植自 akira399/dsh-novel-writer 的规则层（MIT）。
    // 顺序照 AGENT_TOOL_NAMES：排在花名册末尾。
    // 【为什么只读、不进闸】六维里五维靠词表/阈值启发式命中（见 contracts/golden-three.ts），
    // 主角亮相规则层不判；分数只用于快速定位，不是终判、不进退稿闸。
    name: "diagnose_golden3",
    description:
      "对开篇前三章做黄金三章结构诊断（规则层，只读、不写盘、不出网）：按六维给 0–100 分——" +
      "开场钩子（第一章前 150 字有没有进入事件）、主角亮相（规则层不判、固定 100，要你读完正文自己看）、" +
      "冲突引入（每章冲突信号词密度）、爽点密度（字数是否达标、对话占比是否过少）、" +
      "章末悬念（结尾 80 字有没有钩子）、设定灌输（连续三段以上无对话长段）。" +
      "同时列出问题（必改 / 提醒），每条带原文证据与可执行建议。" +
      "用户问开篇、前三章抓不抓人、要不要重修开头，或你写完开篇想自查时调用；" +
      "分数只用于快速定位，词表命中有边，具体判断仍要读正文。",
    parameters: object({
      docs: {
        type: "array",
        items: { type: "string" },
        description:
          "可选：要诊断的章节路径数组（按顺序，最多 count 章），如 chapters/01-开局.md；不给就取本书前三章"
      },
      count: { type: "number", description: "可选：诊断前几章，默认 3，最多 10" },
      min_chars: { type: "number", description: "可选：每章字数下限，默认 2000" },
      max_chars: { type: "number", description: "可选：每章字数上限，默认 4000" }
    })
  }
];

/** 本轮真正叫得动的全部工具名（花名册 + 插件，再按档案白名单与本轮开关过滤），按清单顺序。 */
export function callableToolNames(
  host: ToolHost,
  webSearchEnabled: boolean,
  profile: AgentProfile = defaultProfile()
): string[] {
  return toolsFor(host, webSearchEnabled, [], profile).map((spec) => spec.name);
}

export async function dispatchToolCall(
  host: ToolHost,
  call: AssistantToolCall,
  webSearchEnabled: boolean,
  profile: AgentProfile = defaultProfile()
): Promise<ToolOutcome> {
  const gate = toolGateOf(host, call.name, webSearchEnabled, [], profile);
  if (!gate.allowed)
    return {
      ok: false,
      text: gate.reason,
      proposals: []
    };
  let args: unknown;
  try {
    args = JSON.parse(call.args === "" ? "{}" : call.args);
  } catch {
    return {
      ok: false,
      text: `工具 ${call.name} 的参数不是合法 JSON，请重新给出：${call.args.slice(0, 120)}`,
      proposals: []
    };
  }
  if (args === null || typeof args !== "object" || Array.isArray(args))
    return { ok: false, text: `工具 ${call.name} 的参数必须是对象。`, proposals: [] };
  return host.call(call.name, args as Record<string, unknown>);
}

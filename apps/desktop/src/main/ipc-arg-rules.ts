/// <reference types="node" />
/**
 * 参数形状闸的**规则件**：上限常量、`textRule` 那族构造器、以及通道 → 形状的那一份表
 * （2026-12-13 从 `ipc-guard.ts` 原样搬来，只换住处，不改一个字节）。
 *
 * 【为什么拆】`ipc-guard.ts` 贴着 800 行预算（`tools/check-source-line-budget.mjs`），而它里面
 * 其实是两件事：**判据**（来源可信吗、参数形状对不对、书根里外）与**数据**（每条通道收几个什么）。
 * 数据那半边占了近三分之一且只增不减（每加一条通道就得写一行），判据那半边基本不动；
 * 混在一份里，加通道的人每回都要在 800 行闸前面挪注释。搬走表，判据那份能只看判定逻辑。
 *
 * 【为什么不连 `IPC_NO_ARG_CHANNELS` 一起搬】那是「这条通道**没有**参数」的清单，
 * 与「有参数的长什么样」是同一件事的两个半边——并集必须覆盖全部「主进程收」的通道
 * （`ipc-guard.test.ts` 钉着这条并集，`channel-trust.test.ts` 也拿两边合起来核台账）。
 * 把一边搬走、另一边留下，等于把**一个判据劈成两半**：以后谁只看表那份，就看不见
 * 「这些通道压根不该有参数」，反之亦然。所以它留在 `ipc-guard.ts`，跟判定函数待在一起。
 *
 * 【这里只有形状，没有语义】「是不是真目录」「键在不在白名单」那些判定各自住在
 * fs-store / service / contracts 里，这里再抄一遍就是两份判据（铁律 6）。
 */
import { IPC_CHANNELS } from "@mochen/contracts";

/**
 * 上限是「正常渲染层递得出来的东西」的量级，不是「攻击载荷」的量级：
 * 超了就说明确实不是这个 app 的界面递来的，直接拒。
 */
export const MAX_ABS_PATH_CHARS = 4096;
export const MAX_REL_PATH_CHARS = 1024;
export const MAX_ID_CHARS = 256;
/** 单篇正文上限：4M 字（约 12 MB utf-8）——比任何一本真实书都宽，窄到 1M 会把长文拦成「保存失败」。 */
export const MAX_BODY_CHARS = 4_000_000;
/** 素材库联网搜索的搜索词上限（2026-10-24）：够放一整句问句，又短到不会被拿来塞别的东西。 */
export const MAX_MATERIALS_SEARCH_CHARS = 120;
/**
 * 取全文那条通道的链接长度上限（2026-10-24）：搜索站给的跳转链实测能到 450 字符，
 * 2000 够装下最长的那种，又短到不会被拿来塞别的东西。
 */
export const MAX_MATERIALS_FETCH_URL_CHARS = 2000;

/** 返回 null＝这一位参数认了；返回中文字符串＝挡下的理由。 */
export type ArgRule = (value: unknown, index: number) => string | null;

export interface TextRuleOptions {
  maxLength?: number;
  /** 「空串也算合法」只给正文这种**允许清空**的字段；路径与 id 一律不许空。 */
  allowEmpty?: boolean;
  label?: string;
}

export function textRule(options: TextRuleOptions = {}): ArgRule {
  const maxLength = options.maxLength ?? MAX_ID_CHARS;
  const label = options.label ?? "这条指令";
  return (value, index) => {
    if (typeof value !== "string") {
      return `${label}的第 ${index + 1} 个参数不是一段文本（收到 ${typeName(value)}），主进程不接。`;
    }
    // NUL 单独提出来：系统调用在 `\0` 处截断路径，于是「校验的串」与「真去打开的串」不是同一串。
    if (value.includes("\0")) {
      return `${label}的参数里含 \\0：路径会在它那儿被截断，这种串不是界面递出来的。`;
    }
    if (value.length > maxLength) {
      return `${label}的参数有 ${value.length} 个字符，超过上限 ${maxLength}。`;
    }
    if (!options.allowEmpty && value.trim() === "") {
      return `${label}的参数是空的。`;
    }
    return null;
  };
}

/** 可选文本（`string | undefined`）：不给＝不判，给了就按 textRule 判。 */
export function optionalTextRule(options: TextRuleOptions = {}): ArgRule {
  const inner = textRule(options);
  return (value, index) => (value === undefined ? null : inner(value, index));
}

export function objectRule(label = "这条指令"): ArgRule {
  return (value, index) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return `${label}的第 ${index + 1} 个参数不是一个对象（收到 ${typeName(value)}）。`;
    }
    return null;
  };
}

/** `object | null`：导出那条桥上「这本书还没建」是真的合法状态。 */
export function objectOrNullRule(label = "这条指令"): ArgRule {
  return (value, index) => (value === null ? null : objectRule(label)(value, index));
}

export function arrayRule(label = "这条指令"): ArgRule {
  return (value, index) =>
    Array.isArray(value)
      ? null
      : `${label}的第 ${index + 1} 个参数不是一个列表（收到 ${typeName(value)}）。`;
}

export function booleanRule(label = "这条指令"): ArgRule {
  return (value, index) =>
    typeof value === "boolean" ? null : `${label}的第 ${index + 1} 个参数不是真/假。`;
}

/** 文本或字节串（导出那条桥两样都收）。 */
export function textOrBytesRule(label = "这条指令"): ArgRule {
  return (value, index) => {
    if (typeof value === "string") {
      return value.includes("\0") || value.length > MAX_BODY_CHARS
        ? `${label}的第 ${index + 1} 个参数不是能写盘的那段内容。`
        : null;
    }
    if (value instanceof Uint8Array) {
      return value.byteLength > MAX_BODY_CHARS ? `${label}的字节数超过上限。` : null;
    }
    return `${label}的第 ${index + 1} 个参数既不是文本也不是字节（收到 ${typeName(value)}）。`;
  };
}

/**
 * 「这一位不在这里判」的显式记号。
 *
 * 为什么要占一格而不是省略：形状表是**每条通道都有**的清单，空着写等于没登记过；
 * 而白名单类的判定（`book-data` 的键、provider 的草稿）住在各自的真身里，这里再判一遍就是第二份判据。
 */
export function uncheckedRule(reason: string): ArgRule {
  // 这句检查不参与跨进程判定，只是逼着登记的人在表里写清「那件事的判据住在哪儿」。
  if (reason === "") throw new Error("uncheckedRule 必须写明判定住在哪一处，否则等于偷偷放行");
  return () => null;
}

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return "数组";
  return typeof value;
}

const relPath = (label: string): ArgRule => textRule({ maxLength: MAX_REL_PATH_CHARS, label });
const id = (label: string): ArgRule => textRule({ maxLength: MAX_ID_CHARS, label });
/** 书根/绝对路径那一档（2026-11-24 收拢：9 处同形各抄一遍会把 800 行闸顶爆）。 */
const pathRule = (label: string): ArgRule => textRule({ maxLength: MAX_ABS_PATH_CHARS, label });

/**
 * 通道 → 参数形状（**一份表**，新增通道先在这里点名）。
 *
 * 只验形状不验语义：`book:open` 是不是真目录、`book-data` 的键在不在白名单里，
 * 那些判定各自住在 fs-store / service 里，这里再抄一遍就是两份判据。
 */
export const IPC_ARG_SHAPES: Record<string, ArgRule[]> = {
  [IPC_CHANNELS.bookOpen]: [pathRule("打开作品目录")],
  // 作品库（2026-10-21）：移除一条只递书根的绝对路径；「是不是真在清单里」由 store 自己判。
  [IPC_CHANNELS.bookForget]: [pathRule("要从作品库移除的作品目录")],
  // 删除作品（2026-11-24）：同样只递书根的绝对路径；「是哪一本」由主进程按书根删。
  [IPC_CHANNELS.bookTrash]: [pathRule("删除作品")],
  // 读另一本书的设定条目（2026-11-24）：同样只递书根；只读通道，合并与写盘在当前书那侧。
  [IPC_CHANNELS.biblePeek]: [pathRule("要读取设定的作品")],
  [IPC_CHANNELS.bookCreate]: [objectRule("新建作品")],
  [IPC_CHANNELS.bookSaveMeta]: [objectRule("保存作品设置")],
  [IPC_CHANNELS.bookDataRead]: [
    uncheckedRule("键的白名单判定住在 book-service 与 fs-store，抄第二份就是两份判据")
  ],
  [IPC_CHANNELS.bookDataWrite]: [
    uncheckedRule("键的白名单判定住在 book-service"),
    textRule({ maxLength: MAX_BODY_CHARS, allowEmpty: true, label: "要写的设定 JSON" })
  ],
  [IPC_CHANNELS.docRead]: [relPath("读文稿")],
  [IPC_CHANNELS.docWrite]: [
    relPath("存文稿"),
    // 正文允许空串：用户真的会把一篇稿子清空，那条路不能因为加固变成「存不下去」。
    textRule({ maxLength: MAX_BODY_CHARS, allowEmpty: true, label: "正文" }),
    id("期望指纹")
  ],
  [IPC_CHANNELS.docCreate]: [
    relPath("新建文稿"),
    textRule({ maxLength: MAX_REL_PATH_CHARS, label: "文稿标题" })
  ],
  // 改文件名（2026-11-20）：与新建同形——旧 relPath + 新标题；新路径由主进程用同一份 `planDocRelPath` 规划。
  [IPC_CHANNELS.docRename]: [
    relPath("要改名的文稿"),
    textRule({ maxLength: MAX_REL_PATH_CHARS, label: "新标题" })
  ],
  // 只重算一篇（P1-4 后半，2026-10-10）：入参与 `doc:read` 同形，但它是这一批新开的通道，
  // 所以按最严的那条走——realpath 的「书内」判定也一并挂上（注册点那条 `check`），
  // 不继承 `doc:read` 当时的历史遗漏。`doc:read` 要不要补同一道，记在扫描总单 P1-7 的后续里。
  [IPC_CHANNELS.docRefresh]: [relPath("重算文稿")],
  // 回收站（2026-10-10）：删只递一篇的 relPath（realpath 闸在注册点那条 check，与 doc:* 同款）；
  // 还原只递条目名，盘上路径由主进程按当前书拼（与 market:install 同一条铁律）。
  [IPC_CHANNELS.docTrash]: [relPath("要移入回收站的文稿")],
  [IPC_CHANNELS.trashRestore]: [id("回收站条目名")],
  [IPC_CHANNELS.trashPurge]: [id("回收站条目名")],
  // 整书备份（2026-10-10）：create 递触发方式（非 "daily" 一律按 manual 处理，回退在 service）；
  // restore 只递备份目录名，盘上路径由主进程按当前书拼（与 trash:restore 同一条铁律）。
  [IPC_CHANNELS.bookBackupCreate]: [id("备份触发方式")],
  [IPC_CHANNELS.bookBackupRestore]: [id("备份条目名")],
  // 整本备份文件（2026-12-02）：恢复只递 merge / overwrite 两个词，路径由选文件框定。
  [IPC_CHANNELS.bookArchiveRestore]: [id("恢复方式")],
  [IPC_CHANNELS.agentStartTurn]: [objectRule("这一轮对话")],
  [IPC_CHANNELS.agentInterrupt]: [id("打断的轮次")],
  [IPC_CHANNELS.agentDecide]: [objectRule("这条审批")],
  [IPC_CHANNELS.agentDiff]: [id("提案")],
  [IPC_CHANNELS.agentLoadSession]: [
    relPath("线程"),
    optionalTextRule({ maxLength: MAX_ID_CHARS, label: "会话 id" })
  ],
  [IPC_CHANNELS.agentContextPreview]: [objectRule("上下文预览的询问")],
  // 多稿择优（P0-②）：两条都收对象入参；集在不在、稿序号指得到谁，判定住在 multi-sample 的取集那一步。
  [IPC_CHANNELS.agentPickDraft]: [objectRule("要选的那一稿")],
  [IPC_CHANNELS.agentDiscardDrafts]: [objectRule("要丢弃的那一集")],

  [IPC_CHANNELS.providerSave]: [objectRule("这条连接草稿")],
  [IPC_CHANNELS.providerConnectionRemove]: [id("要删的连接")],
  [IPC_CHANNELS.providerListModels]: [uncheckedRule("草稿可选，判定住在 provider-models")],
  [IPC_CHANNELS.providerQuota]: [id("要查额度的连接")],
  [IPC_CHANNELS.providerVerify]: [id("要体检的连接")],
  [IPC_CHANNELS.providerProfileUpsert]: [objectRule("这份档案草稿")],
  [IPC_CHANNELS.providerProfileRemove]: [id("要删的档案")],
  [IPC_CHANNELS.providerProfileEnable]: [id("要启停的档案"), booleanRule("档案的启停")],
  // 后台杂活模型（2026-11-20）：`{ profileId: string | null }`。字段语义与外键判定
  // 住在 contracts 的 setUtilityProfileInputSchema 与 provider-settings，这里只看形状。
  [IPC_CHANNELS.providerSetUtility]: [objectRule("后台杂活模型的选择")],
  [IPC_CHANNELS.appOpenExternal]: [id("这家服务商")],
  [IPC_CHANNELS.appOpenWebSource]: [pathRule("要打开的链接")],

  [IPC_CHANNELS.skillsRead]: [id("技能来源"), relPath("技能文件")],
  // 兑换码是一整段文本：这里只管形状（是文本、无 NUL、别长到离谱）；
  // 「长度 ≤ SKILL_REDEEM_MAX_CHARS / 字段合法」那层语义判定住在 contracts 的解码端。
  [IPC_CHANNELS.skillsRedeem]: [textRule({ maxLength: MAX_BODY_CHARS, label: "兑换码" })],
  // 在线技能源（2026-11-10）：三条都只收一段地址文本。
  // 形状闸只管「是文本、无 NUL、别长到离谱」；「是不是 https、是不是 GitHub 的哪种形态」
  // 住在 contracts 的 parseSkillUrl（主进程与渲染层共用同一份判据）。
  // 上限按绝对路径那一档给：仓库地址带分支与多层目录，256 那档会把正常地址误杀。
  [IPC_CHANNELS.skillsRemoteList]: [pathRule("技能源地址")],
  [IPC_CHANNELS.skillsRemotePreview]: [pathRule("技能地址")],
  [IPC_CHANNELS.skillsRemoteInstall]: [pathRule("技能地址")],
  // 网页转技能：同样只收一条 URL 文本（长度上限与技能地址同档）。
  [IPC_CHANNELS.skillsWebpageConvert]: [pathRule("网页地址")],
  // 自写技能的草稿是对象：字段级校验在 contracts 的 skillAuthorDraftSchema（返回中文 issue）。
  [IPC_CHANNELS.skillsAuthorSave]: [objectRule("技能草稿")],
  [IPC_CHANNELS.skillsRemove]: [id("要删的技能目录")],
  [IPC_CHANNELS.marketInstall]: [id("要装的技能")],
  [IPC_CHANNELS.marketUninstall]: [id("要卸的技能")],
  [IPC_CHANNELS.pluginsToggle]: [id("插件目录名"), booleanRule("启用还是停用")],
  [IPC_CHANNELS.pluginsUninstall]: [id("要卸载的插件")],
  [IPC_CHANNELS.pluginsSource]: [id("要看源码的插件")],
  [IPC_CHANNELS.pluginsConsent]: [id("要允许运行的插件")],
  [IPC_CHANNELS.pluginsConsentDiff]: [id("要看改动的插件")],
  // DSH 插件两条（2026-12-14）：装收一句 pnpm spec（包名 / 仓库地址 / 本地目录），
  // 长度按绝对路径那一档给——仓库地址带分支与子目录，256 那档会把正常地址误杀。
  // 「这串 spec 认得吗、装进来的是不是 bundle」由 DSH 的插件管理器现判，这里不抄第二份。
  [IPC_CHANNELS.dshPluginsInstall]: [pathRule("DSH 插件")],
  [IPC_CHANNELS.dshPluginsRemove]: [id("要卸载的 DSH 插件")],
  // DSH 界面内嵌（2026-12-14）：两条都只收一块矩形（x/y/宽度/高度），各格是不是数字、
  // 会不会越出窗口，由 `dsh-ui-view.ts` 现收现验并夹到内容区里——渲染层量的是 DOM，
  // 那边夹的才是真窗口。这里只判「是不是一个对象」。
  [IPC_CHANNELS.dshUiOpen]: [objectRule("DSH 界面区域")],
  [IPC_CHANNELS.dshUiMove]: [objectRule("DSH 界面区域")],
  // 朱雀检测内嵌（2026-12-16）：与 DSH 界面同一条规矩——只判「是不是一个对象」，
  // 各格是不是数字、会不会越出窗口，由 `zhuque-detector.ts` 现收现验并夹到内容区里。
  [IPC_CHANNELS.zhuqueUiOpen]: [objectRule("朱雀检测区域")],
  [IPC_CHANNELS.zhuqueUiMove]: [objectRule("朱雀检测区域")],
  // 免费模型开关（2026-12-16）：只收一个布尔（true＝用免费模型）；起停与切哪条模型全在主进程。
  [IPC_CHANNELS.dshFreeModelSwitch]: [booleanRule("免费模型开关")],
  // 免费模型原生页面（2026-12-16）：收一个请求对象（端点名 + 方法 + 一层载荷）。端点白名单、
  // 地址与鉴权全在 `free-model-api.ts` 现判——这里只判「是不是一个对象」，不抄第二份。
  [IPC_CHANNELS.dshFreeModelApi]: [objectRule("免费模型页请求")],
  [IPC_CHANNELS.changesRead]: [relPath("那条备份")],
  [IPC_CHANNELS.changesDiff]: [relPath("那条备份"), relPath("要比的那一篇")],
  [IPC_CHANNELS.changesDiffPair]: [
    relPath("第一条备份"),
    relPath("第二条备份"),
    relPath("要比的那一篇")
  ],
  [IPC_CHANNELS.changesRestore]: [relPath("那条备份"), id("期望指纹")],
  [IPC_CHANNELS.changesRetentionSave]: [objectRule("保留上限")],
  [IPC_CHANNELS.appearanceSave]: [objectRule("外观设置")],
  // 创作空间主智能体提示词：整份写回，zod 在 store 里再校一次（这里只守形状）。
  [IPC_CHANNELS.workspaceAgentPromptsSave]: [objectRule("主智能体提示词")],
  [IPC_CHANNELS.buildExport]: [
    arrayRule("要导出的文稿列表"),
    objectOrNullRule("这本书的元信息"),
    objectRule("导出选项")
  ],
  [IPC_CHANNELS.saveFileExport]: [
    textOrBytesRule("要导出的内容"),
    textRule({ maxLength: MAX_REL_PATH_CHARS, label: "导出文件名" }),
    optionalTextRule({ maxLength: MAX_REL_PATH_CHARS, label: "保存对话框的标题" })
  ],
  // 设置备份（2026-12-03）：两条都只收 JSON 文本，反序列化与形状判定在主进程服务里。
  // 上限取单篇正文那档：设置包再大也远小于一本书。
  [IPC_CHANNELS.settingsBackupExport]: [
    textRule({ maxLength: MAX_BODY_CHARS, label: "设置包内容" }),
    textRule({ maxLength: MAX_REL_PATH_CHARS, label: "设置包文件名" })
  ],
  [IPC_CHANNELS.settingsBackupImportProvider]: [
    textRule({ maxLength: MAX_BODY_CHARS, label: "模型配置段" })
  ],
  [IPC_CHANNELS.appNotify]: [
    textRule({ maxLength: MAX_ID_CHARS, label: "通知标题" }),
    textRule({ maxLength: MAX_REL_PATH_CHARS, allowEmpty: true, label: "通知正文" })
  ],
  [IPC_CHANNELS.appFlushQuitDone]: [objectRule("落盘的回话")],
  // TXT 导入（2026-10-11）：预览无参；提交递一章目清单——形状与总量判定住在 import-service 的 commit。
  [IPC_CHANNELS.importCommit]: [objectRule("这一批导入的章节")],
  // 全书替换（2026-10-15）：递的是一个对象（要找的文本 + 换成什么）。
  // 那两段文本的语义（空查询一律拒）判定住在 `book-replace.ts`，这里再判一遍就是第二份判据；
  // 这条通道也没有 relPath 参数，所以注册点**不挂** insideCurrentBook（挂上会把空路径判成书外）。
  [IPC_CHANNELS.bookReplaceAll]: [objectRule("全书替换的输入")],
  // WebDAV 远程备份（2026-10-15）：config-save 递草稿（判定住在 webdav-config-store.ts）；pull 只递条目名。
  [IPC_CHANNELS.webdavConfigSave]: [objectRule("WebDAV 配置草稿")],
  // 按版本恢复（2026-12-13）：两个名字（技能目录名 + 留档目录名），**都不是路径**——
  // 这条通道能说的只有「哪一个」，能不能动、动哪儿由主进程重新枚举后自己定。
  [IPC_CHANNELS.skillsRestoreBackupAt]: [id("技能目录名"), id("留档目录名")],
  [IPC_CHANNELS.webdavPull]: [id("远程备份条目名")],
  // 素材库联网搜索（2026-10-24）：只收一个搜索词，长度有上限。
  [IPC_CHANNELS.materialsSearch]: [
    textRule({ maxLength: MAX_MATERIALS_SEARCH_CHARS, label: "搜索词" })
  ],
  // 取全文（2026-10-24）：只收一条链接。协议白名单不在这里判——它住在 web-read.ts 那条链上
  // （与「点开来源」同源），这里只管形状与长度。
  [IPC_CHANNELS.materialsFetch]: [
    textRule({ maxLength: MAX_MATERIALS_FETCH_URL_CHARS, label: "网页链接" })
  ],
  // SkillHub 广场（2026-12-14 补登记）三条里唯一带参数的两条：
  // · 计划：只递 owner 与 name 两个**名字**（不是路径，也不是 spec 串）——spec 由主进程按
  //   pinned commit 自己拼，渲染层递不出一句"从哪儿装"；
  // · 列表：递一个查询对象（分页 + 分类 + 关键词），字段语义与上限住在 skillhub-service。
  // 分类那条无参，登记在 `IPC_NO_ARG_CHANNELS` 里。
  [IPC_CHANNELS.skillHubInstallPlan]: [id("插件作者"), id("插件名")],
  [IPC_CHANNELS.skillHubPlugins]: [objectRule("广场查询")]
};

export function argRulesFor(channel: string): ArgRule[] {
  return IPC_ARG_SHAPES[channel] ?? [];
}

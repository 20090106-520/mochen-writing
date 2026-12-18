/// <reference types="node" />
/**
 * IPC 与窗口共用的「来源闸」（2026-10-10 全仓扫描 P1-7 / P1-8）。
 *
 * 【这一层存在的理由】修之前主进程的样子是：
 *   ① 所有 `ipcMain.handle` 入口一律把 `_event` 丢掉（`book-service.ts`、`agent-ipc.ts` 等十来处），
 *      于是「谁发的这条」从来没人问；
 *   ② `book:open` 把 renderer 递来的 string 直接当**绝对路径**去读 `book.json`，`book:create` 的
 *      directory 同样；`doc:*` 只有 fs-store 那层的**词法** `..` 检查——符号链接逐字都对；
 *   ③ 窗口侧没有 `will-navigate` / `setWindowOpenHandler`，preload 注的是整套 `window.mochen`。
 * 三件叠起来的后果写在扫描总单里：渲染层一旦能执行脚本，就能往 `<appData>/plugins/x/index.js` 写文件（`doc:write` 当时管不了写哪），再触发 `plugins:list` 的 `import()` ⇒ **主进程任意代码执行**。
 *
 * 【这一层挡得住什么】
 *   - 不是我们这个页面发来的指令（远程页面、被导航出去后的页面、iframe 子帧、已经销毁的帧）；
 *   - 参数形状不对的指令（非文本、空串、含 `\0`、超长），以及「渲染层递路径、主进程照单全收」；
 *   - `doc:*` 往当前那本书**外面**写（realpath 级，看得穿软链）；
 *   - 主窗口被导航走、被 `window.open` 开新窗口；打包版被 env 牵着去 load 远程 URL。
 *
 * 【这一层挡不住什么——别把下面这些当成已经解决了】
 *   - 我们自己的页面里被注入的脚本：那一帧的 URL 与来源完全合法，`isTrustedSender` 认它。真正拦这件事的是 CSP（`renderer-csp.ts`，vite 插件按开发/打包两态插进 html）与 fs-store 的写盘闸，不是这里。
 *   - 已经打开的书目录里本来就有的软链：`book:open` 收的是绝对路径，用户自己选的目录里有什么，这一层不猜（词法越界与 realpath 越界在 `doc:*` 上拒，但 `book:open` 没有「书内」可判）。
 *   - 能改 `<appData>` 或能改安装目录的进程＝已经拿到了这个用户的文件写权限，闸在它面前形同虚设；这里防的是「浏览器里跑起来的一段脚本」，不是「本机任意进程」。
 *   - `sandbox` 已开（2026-11-26 在 Electron 42 上复测通过，见 `index.ts` 那段）：这层闸仍然独立存在，
 *     不因为沙箱开了就少判一条——沙箱挡的是「渲染进程被攻陷后直接拿 Node」，挡不住「合法页面发了合法形状的越界指令」。
 *
 * 【为什么判据只有这一份】`isTrustedSender` / `isSameRendererOrigin` / `relPathStaysInsideRoot`
 * 都只在这里实现一次；通道侧只调 `handleTrusted`，窗口侧（`window-guards.ts`：第九十四节为行数
 * 预算把 `installWindowGuards` 搬了出去）只调这里的 `isSameRendererOrigin`。
 * 两份「什么叫我们自己的页面」迟早会不一样，那比没有闸更坏（铁律 6）。
 *
 * 【字段语义按 Electron 42 的类型定义核对过，不是猜的】
 *   - `IpcMainInvokeEvent.senderFrame: WebFrameMain | null`——官方注释：在帧已导航或被销毁之后取到 null；
 *   - `WebFrameMain.parent: WebFrameMain | null`——官方注释：top frame 时为 null ⇒ 子帧判据是 `parent !== null`；
 *   - `WebFrameMain.url: string`——这一帧当前 URL。
 *   42 的 invoke 事件**没有** `parentFrameId` 这枚字段（只有 `frameId` / `processId`），所以「非主帧」不能按 `parentFrameId !== -1` 判——那样写会永远判不出子帧，这里用 `parent`。
 */

import { realpath } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { IPC_CHANNELS } from "@mochen/contracts";
// 参数形状的**规则件**（上限常量 / `textRule` 那一族 / 通道 → 形状的表）2026-12-13 搬到
// `./ipc-arg-rules.ts`：那半边是「每加一条通道写一行」的数据，只增不减；判据留在这里。
// 原先从这里拿这些符号的调用点（`ipc-guard.test.ts` 等）不改，故一并转出。
import { argRulesFor, type ArgRule } from "./ipc-arg-rules.js";
export {
  IPC_ARG_SHAPES,
  MAX_ABS_PATH_CHARS,
  MAX_BODY_CHARS,
  MAX_ID_CHARS,
  MAX_MATERIALS_FETCH_URL_CHARS,
  MAX_MATERIALS_SEARCH_CHARS,
  MAX_REL_PATH_CHARS,
  argRulesFor
} from "./ipc-arg-rules.js";

/* ----------------------------------------------------------------------------------------------- */
/* 一、来源判定                                                                                      */
/* ----------------------------------------------------------------------------------------------- */

/** `WebFrameMain` 里这一层唯一需要的两枚字段（做成结构化最小形状，用例才不必造一个 electron 对象）。 */
export interface FrameLike {
  readonly url: string;
  readonly parent: FrameLike | null;
}

/** `IpcMainInvokeEvent` 里这一层唯一需要的字段。 */
export interface SenderEventLike {
  readonly senderFrame?: FrameLike | null;
}

/** 本 app 唯一允许的渲染层来源（打包态是 index.html 的 `file://`，开发态是 vite 那条 URL）。 */
export interface RendererTrust {
  readonly allowedUrl: string;
}

/**
 * 启动时装上去的那一份（`index.ts` 里 `installRendererTrust(rendererLoad.trust)`）。
 *
 * 做成模块级一份而不是每个注册点多传一份参数：装配点传漏一次＝那几条通道裸奔，
 * 而**没装上＝一律不信**（fail closed）比漏装一次全放行安全得多。
 */
let installedTrust: RendererTrust | null = null;

export function installRendererTrust(trust: RendererTrust | null): void {
  installedTrust = trust;
}

export function installedRendererTrust(): RendererTrust | null {
  return installedTrust;
}

// 通道级授权（台账第六十九节）：判据真身在 channel-trust.ts，这里只 import（铁律 6）。
import { channelTrustVerdict } from "./channel-trust.js";
import { TRASH_DENY_REPLIES } from "./trash-deny.js";
import { UPDATE_DENY_REPLIES } from "./update-deny.js";

function parseUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** Windows 上盘符大小写与斜杠方向都不固定（fs-store 的 changes.ts 为同一件事写过同款判据）。 */
function samePathText(a: string, b: string): boolean {
  const normalize = (value: string): string => value.replaceAll("\\", "/");
  return process.platform === "win32"
    ? normalize(a).toLowerCase() === normalize(b).toLowerCase()
    : normalize(a) === normalize(b);
}

/** `child` 的真实路径是否落在 `root` 之内（按分隔符对齐的前缀，不是字符串 startsWith 的近似）。 */
function isUnderReal(child: string, root: string): boolean {
  // 等值也是「在内」：回退链走到书根本身时（新分类目录还没建的第一篇），最近的已存在
  // 祖先就是书根。旧实现只认「严格长于书根」的前缀，child === root 会被判成书外。
  if (samePathText(child, root)) return true;
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return samePathText(child.slice(0, prefix.length), prefix);
}

/**
 * 「这一帧是不是我们那一份页面」。
 *
 * - `file://`：必须**同一个 html 文件**（同一块盘上的别的 html 也带着 preload，不能算自己人）；
 * - `http(s)://`：同一 origin 即可。开发态 vite 整页重载会改 query、客户端路由会改 hash，
 *   那是同一条页面而不是被导航走；要换 origin 就得让 vite 服务出去，本来就不是正常路径。
 *
 * 局限照写：同源之下的别的页面（未来若加第二份 html）也算自己人。「哪个页面能用哪条通道」由 channel-trust.ts 的 self 档收口（台账第六十九节）。
 */
export function isSameRendererOrigin(rawUrl: unknown, trust: RendererTrust): boolean {
  const allowed = parseUrl(trust.allowedUrl);
  const actual = parseUrl(rawUrl);
  if (allowed === null || actual === null) return false;
  if (allowed.protocol === "file:" || actual.protocol === "file:") {
    return allowed.protocol === actual.protocol && samePathText(allowed.pathname, actual.pathname);
  }
  return allowed.protocol === actual.protocol && allowed.host === actual.host;
}

function frameOf(event: unknown): FrameLike | null | undefined {
  if (typeof event !== "object" || event === null) return undefined;
  const raw = (event as { senderFrame?: unknown }).senderFrame;
  if (raw === null) return null;
  if (typeof raw !== "object") return undefined;
  return raw as FrameLike;
}

/**
 * 来源判定 + **说得出口的理由**（被拦时日志与回话都靠它，只给「不行」等于下次排查还是两眼一抹黑）。
 */
export function senderTrustVerdict(
  event: unknown,
  trust?: RendererTrust | null
): { trusted: boolean; reason: string } {
  const policy = trust === undefined ? installedTrust : trust;
  if (policy === null || policy === undefined) {
    return {
      trusted: false,
      reason: "来源判定还没装上（启动装配没跑到 installRendererTrust），这条指令按不可信处理。"
    };
  }
  const frame = frameOf(event);
  if (frame === null) {
    return {
      trusted: false,
      reason:
        "发这条指令的那一帧已经不在了（senderFrame 为 null：帧导航走了或被销毁），确认不了来源。"
    };
  }
  if (frame === undefined) {
    return {
      trusted: false,
      reason: "这条 IPC 事件里没有 senderFrame，形状不认识，按不可信处理。"
    };
  }
  if (frame.parent !== null && frame.parent !== undefined) {
    return {
      trusted: false,
      reason: `这条来自子帧（iframe）：${frame.url}。preload 注给主窗口的能力不该被子帧继承。`
    };
  }
  if (!isSameRendererOrigin(frame.url, policy)) {
    return {
      trusted: false,
      reason: `来源不是这个应用自己的窗口：这一帧是 ${frame.url}，本 app 只认 ${policy.allowedUrl}。`
    };
  }
  return { trusted: true, reason: frame.url };
}

export function isTrustedSender(event: unknown, trust?: RendererTrust | null): boolean {
  return senderTrustVerdict(event, trust).trusted;
}

/** 渲染层要加载哪一份页面（`index.ts` 唯一一次读 env 就在这里的入参里）。 */
export interface RendererLoadInput {
  isPackaged: boolean;
  envRendererUrl?: string | undefined;
  /** 打包态的入口文件（磁盘路径，不是 URL）。 */
  packagedIndex: string;
}

export interface RendererLoad {
  kind: "url" | "file";
  target: string;
  trust: RendererTrust;
}

/**
 * 「加载哪里」与「谁算自己人」是同一个问题的两面，所以放在一个函数里一次算完：
 * 分两处写就会出现「加载的是 env 那条、判据认的是 index.html」这种对不上的装配。
 *
 * 打包态**忽略** `ELECTRON_RENDERER_URL`：env 对同用户的任何本机进程都是可读可写的，
 * 而远程页面带着整套 `window.mochen`（P1-8 原文的那条路）。
 * 开发态只认 http/https 的 env 值——递进一个 `file://` 或 `data:` 不是 vite 该干的事。
 */
export function resolveRendererLoad(input: RendererLoadInput): RendererLoad {
  const env = typeof input.envRendererUrl === "string" ? input.envRendererUrl.trim() : "";
  if (!input.isPackaged && env !== "") {
    const parsed = parseUrl(env);
    if (parsed !== null && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
      return { kind: "url", target: env, trust: { allowedUrl: parsed.href } };
    }
  }
  return {
    kind: "file",
    target: input.packagedIndex,
    trust: { allowedUrl: pathToFileURL(input.packagedIndex).href }
  };
}

/* ----------------------------------------------------------------------------------------------- */
/* 二、参数形状闸                                                                                     */
/* ----------------------------------------------------------------------------------------------- */

/*
 * 形状本身（上限常量、`textRule` 那一族构造器、通道 → 形状的表）住在 `./ipc-arg-rules.ts`
 * （2026-12-13 拆分），这里只留「怎么用它判」。
 *
 * `IPC_NO_ARG_CHANNELS` **没有跟着搬**：它与那张形状表是同一个判据的两半——并集必须覆盖
 * 全部「主进程收」的通道（`ipc-guard.test.ts` 与 `channel-trust.test.ts` 都按这两边合起来核）。
 * 拆到两个文件里，往后只改一边的人就看不见另一边，「这算不算登记过」会被判成两种样子。
 */

/** 被挡下的四种原因：来源不对 / 通道档位没满足 / 参数形状不对 / 追加检查没过。`guard` 档的判定住在 channel-trust.ts。 */
export type GuardDenyKind = "untrusted" | "arg" | "check" | "guard";
export interface DenyInfo {
  message: string;
  kind: GuardDenyKind;
}

/** 按位置校验的规则；`args[i]` 只有 `rules[i]` 存在时才判。 */
export interface GuardOptions {
  /** 通道自己的回话形状（照抄现有契约）；不传＝抛中文 Error。 */
  deny?: (info: DenyInfo) => unknown;
  /** 追加检查：返回 null 放行，返回字符串＝挡下并把这句递给渲染层。可以是 Promise。 */
  check?: (args: unknown[]) => string | null | Promise<string | null>;
  /** 覆盖默认形状表（个别通道要按当前书现判时用）。 */
  args?: ArgRule[];
}

/**
 * 本来就没有参数的通道：渲染层递不进任何东西，所以形状表里没有它们的位置。
 * 与 `IPC_ARG_SHAPES` 并起来必须覆盖全部「主进程收」的通道（`ipc-guard.test.ts` 钉着这条并集）。
 * 新增一条带参数的通道如果两边都不落，那位参数就等于从没验过——这正是 P1-7 的原病。
 */
export const IPC_NO_ARG_CHANNELS: readonly string[] = [
  IPC_CHANNELS.bookPick,
  // 作品库（2026-10-21）：读整份清单没有参数（书架内容全由主进程自己的落盘决定）。
  IPC_CHANNELS.bookRecent,
  IPC_CHANNELS.agentListSessions,
  IPC_CHANNELS.providerGet,
  IPC_CHANNELS.skillsList,
  IPC_CHANNELS.skillsImportPack, // 2026-12-12：选文件框在主进程，渲染层无参
  IPC_CHANNELS.skillsImportFolder,
  IPC_CHANNELS.skillsImportOverwrite, // 覆盖重导（2026-12-12）：覆盖谁由主进程的会话记忆定
  IPC_CHANNELS.skillsOpenBackup, // 打开留档目录（2026-12-12）：目录由主进程拼，不递路径
  IPC_CHANNELS.skillsRestoreBackup, // 恢复上一版（2026-12-13）：恢复谁、从哪份恢复全在主进程记忆里
  IPC_CHANNELS.skillsListBackups, // 留档清单（2026-12-13）：枚举哪一个目录也由主进程定
  IPC_CHANNELS.marketList,
  IPC_CHANNELS.pluginsList,
  // DSH 插件清单（2026-12-14）：profile 目录与应用自己的那份 dsh 安装全由主进程定，渲染层无参。
  IPC_CHANNELS.dshPluginsList,
  // DSH 界面收起（2026-12-14）：只管关掉主进程那块内嵌视图，没有参数。
  IPC_CHANNELS.dshUiClose,
  // 免费模型状态（2026-12-16）：开关态与网关地址全由主进程按盘上配置认，没有参数。
  IPC_CHANNELS.dshFreeModelStatus,
  IPC_CHANNELS.changesList,
  IPC_CHANNELS.changesRetentionGet,
  IPC_CHANNELS.changesPruneNow,
  IPC_CHANNELS.appearanceGet,
  // 创作空间提示词：读回整份 / 恢复出厂都不带参数。
  IPC_CHANNELS.workspaceAgentPromptsGet,
  IPC_CHANNELS.workspaceAgentPromptsReset,
  IPC_CHANNELS.trashList,
  IPC_CHANNELS.bookBackupList,
  // 导出整本备份文件（2026-12-02）：落点由主进程弹保存框定，渲染层不递参数。
  IPC_CHANNELS.bookArchiveExport,
  IPC_CHANNELS.importPreview,
  // 上传到素材库两条（2026-12-13）：选文件框与选目录框全在主进程弹，渲染层连路径都递不进来。
  IPC_CHANNELS.materialsUploadFiles,
  IPC_CHANNELS.materialsUploadFolder,
  // 壁纸三条（2026-12-14）：同一条规矩——选图框在主进程弹，落点与文件名也由主进程定。
  // 渲染层递不了路径，也就没有「把磁盘任意位置的一张图挂上屏」这条路。
  IPC_CHANNELS.appearancePickWallpaper,
  IPC_CHANNELS.appearanceLoadWallpaper,
  IPC_CHANNELS.appearanceClearWallpaper,
  // 参考图 OCR（2026-12-15）：同一条规矩——选图框在主进程弹，图路径递不进渲染层。
  IPC_CHANNELS.imageOcrPick,
  // SkillHub 分类（2026-12-14 补登记）：只读全表，没有参数。
  IPC_CHANNELS.skillHubCategories,
  IPC_CHANNELS.updateCheck,
  // 下载并安装（2026-12-12）：与检查同一条规矩——没有参数，更新源与装法全由主进程定。
  IPC_CHANNELS.updateInstall,
  // 朱雀检测内嵌（2026-12-16）：收起与读结果无参；打开与挪位置各收一块矩形（进形状表）。
  IPC_CHANNELS.zhuqueUiClose,
  IPC_CHANNELS.zhuqueUiRead,
  // WebDAV 四条（2026-10-15）：全部无参——落到哪台服务器、哪本书、哪一份全由主进程自己拼。
  IPC_CHANNELS.webdavConfigGet,
  IPC_CHANNELS.webdavVerify,
  IPC_CHANNELS.webdavPush,
  IPC_CHANNELS.webdavList
];

/** WebDAV 四条（verify / push / list / pull）被挡时同一份回话：`io-error` 是共同兜底档。 */
const webdavDenyIo = (info: DenyInfo): unknown => ({
  ok: false,
  reason: "io-error",
  message: info.message
});

/** 通道 → 被挡时照原契约的回话形状（调用点按 result.ok / reason 解析；抛错类用默认抛错）。 */
/**
 * 文档类五条（写 / 新建 / 改名 / 重算 / 回收）被挡时是**同一形状**：把 DenyInfo 译成
 * 各自契约里同形的失败档。抽一处是因为五份一模一样的闭包只会分家，也在预算里白占行数。
 */
const docDeny = (info: DenyInfo): unknown => ({
  ok: false,
  reason: info.kind === "check" ? "outside-book" : "invalid-path",
  message: info.message
});

const IPC_DENY_REPLIES: Record<string, (info: DenyInfo) => unknown> = {
  [IPC_CHANNELS.bookCreate]: (info) => ({ ok: false, message: info.message }),
  // 作品库移除（2026-10-21）被挡时回空清单：调用点按 result.books 渲染，抛错会让那一行悬在 await 上。
  [IPC_CHANNELS.bookForget]: () => ({ books: [] }),
  // 读不到/被拦都回空表：调用方按「那本书没有设定」走，弹一个错不如安静少导几条。
  [IPC_CHANNELS.biblePeek]: () => [],
  [IPC_CHANNELS.bookTrash]: (info) => ({ ok: false, message: info.message }),
  [IPC_CHANNELS.docWrite]: docDeny,
  [IPC_CHANNELS.docCreate]: docDeny,
  // 改文件名（2026-11-20）：与新建同形，新路径由主进程规划，失败档也照 DocRenameResult 回。
  [IPC_CHANNELS.docRename]: docDeny,
  // doc:refresh 被挡时回 DocRefreshResult 而不是抛错：调用点在 `syncDocRef` 里按 `result.ok` 分支，
  // 抛错会让「改名 / 吸收智能体写入」那条链红屏中断，而这条路本来就有整本温和重扫兜底。
  [IPC_CHANNELS.docRefresh]: docDeny,
  [IPC_CHANNELS.bookDataRead]: (info) => ({
    ok: false,
    reason: "invalid-key",
    message: info.message
  }),
  [IPC_CHANNELS.bookDataWrite]: (info) => ({
    ok: false,
    reason: info.kind === "arg" ? "not-json" : "write-failed",
    message: info.message
  }),
  // 回收站四条（2026-10-10；彻底删除 2026-12-01）被挡时的契约回话住在 trash-deny.ts（行数预算）。
  [IPC_CHANNELS.docTrash]: docDeny,
  ...TRASH_DENY_REPLIES,
  // 更新两条（2026-10-10 / 2026-12-12）被挡时的回话住在 update-deny.ts（行数预算），理由与回收站那组相同。
  ...UPDATE_DENY_REPLIES,
  // TXT 导入两条（2026-10-11）被挡时照各自契约的失败档回话：对话框两条链都按 result.ok 分支，
  // 抛错会让「选文件」那颗按钮悬死在 await 上。
  [IPC_CHANNELS.importPreview]: (info) => ({
    ok: false,
    reason: "read-error",
    message: info.message
  }),
  [IPC_CHANNELS.importCommit]: (info) => ({
    ok: false,
    reason: "no-book",
    message: info.message
  }),
  // 全书替换（2026-10-15）被挡时照 BookReplaceResult 的失败档回话：调用点是 await 后按 result.ok
  // 分支的，抛错会让那颗按钮悬死在 await 上（回一个真实的失败比「什么都不回」好）。
  [IPC_CHANNELS.bookReplaceAll]: (info) => ({
    ok: false,
    reason: "invalid-input",
    message: info.message
  }),
  // WebDAV（2026-10-15）被挡时各照其契约的失败档回话：渲染层 await 后按 result.ok 或 persisted
  // 分支，抛错会让那几颗按钮悬死在 await 上。config-get 回空快照（与「未配置」同档）；
  // verify / push / list / pull 四条共用下面那份回话（被挡是来源问题，归类成 io 是诚实的）。
  [IPC_CHANNELS.webdavConfigGet]: () => ({
    persisted: false,
    url: "",
    username: "",
    hasPassword: false
  }),
  [IPC_CHANNELS.webdavVerify]: webdavDenyIo,
  [IPC_CHANNELS.webdavPush]: webdavDenyIo,
  [IPC_CHANNELS.webdavList]: webdavDenyIo,
  [IPC_CHANNELS.webdavPull]: webdavDenyIo,
  // 多稿择优（P0-②）被挡时照 DraftSetResult 的失败档回话：调用点 await 后按 result.ok 分支，
  // 抛错会让「用这一稿」那颗钮悬死；`reason` 取 gone（＝这几稿作废，重发一轮）最贴近。
  [IPC_CHANNELS.agentPickDraft]: (info) => ({ ok: false, reason: "gone", message: info.message }),
  [IPC_CHANNELS.agentDiscardDrafts]: (info) => ({
    ok: false,
    reason: "gone",
    message: info.message
  }),
  // 素材库联网搜索（2026-10-24）被挡时照契约的失败档回话：面板那颗「搜」是 await 后按 result.ok
  // 分支的，抛错会让它悬死在 await 上。
  [IPC_CHANNELS.materialsSearch]: (info) => ({ ok: false, message: info.message }),
  // 免费模型原生页面（2026-12-16）：面板每条数据请求都 await 后按 result.ok 分支，被来源闸挡下时
  // 回同形的失败档而不是抛错，页面才能把那句中文显示在空态里。
  [IPC_CHANNELS.dshFreeModelApi]: (info) => ({
    ok: false,
    status: 0,
    data: null,
    message: info.message
  }),
  // 取全文那条同理（2026-10-24）：面板那枚「加入素材库」也是 await 后按 result.ok 分支的。
  [IPC_CHANNELS.materialsFetch]: (info) => ({ ok: false, message: info.message }),
  // 上传到素材库两条（2026-12-13）：面板那两个上传按钮同样 await 后按 result.ok 分支，
  // 抛错会让它们悬死在 await 上。被挡是来源/档位问题，归到 read-error 是诚实的。
  [IPC_CHANNELS.materialsUploadFiles]: (info) => ({
    ok: false,
    reason: "read-error",
    message: info.message
  }),
  [IPC_CHANNELS.materialsUploadFolder]: (info) => ({
    ok: false,
    reason: "read-error",
    message: info.message
  }),
  // 壁纸三条（2026-12-14）：外观页那三枚按钮同样 await 后按 `status` 分支，抛错会让它们悬在
  // await 上。回话必须是**形状合法**的那一档：
  //   · 选图被挡 → `rejected/read-failed`（外观页会把这句原样显示出来）；
  //   · 读回被挡 → `none`（没壁纸是诚实状态，不该弹错）；
  //   · 移除被挡 → `failed`（界面据此保留当前壁纸，不假装已撤下）。
  [IPC_CHANNELS.appearancePickWallpaper]: (info) => ({
    status: "rejected",
    reason: "read-failed",
    message: info.message
  }),
  [IPC_CHANNELS.appearanceLoadWallpaper]: () => ({ status: "none" }),
  [IPC_CHANNELS.appearanceClearWallpaper]: (info) => ({
    status: "failed",
    message: info.message
  }),
  // 参考图 OCR（2026-12-15）：被挡时回 `rejected/failed`，面板据此把那句话说给用户听；
  // 抛错会让调用点悬在 await 上（与壁纸选图同一条理由）。
  [IPC_CHANNELS.imageOcrPick]: (info) => ({
    status: "rejected",
    reason: "failed",
    message: info.message
  })
};

/**
 * 注册点交给 electron 的那一份 handler 形状。
 *
 * 【为什么 event 是 unknown 而不是 SenderEventLike】各模块的注册表把 handler 声明成
 * `type Handler = (channel, fn: (...args: unknown[]) => unknown) => void`，装配处传真的 `ipcMain`、
 * 测试处传一张 Map。`strictFunctionTypes` 下函数参数是**逆变**比较：把 event 标成 `SenderEventLike`
 * 会让那份 `Handler` 与 `IpcRegistrar` 互不相容（`unknown` 不许当 `SenderEventLike`），
 * 于是每个注册点都得写 `as`——断言恰好会把「这条通道没走闸」一起吞掉，那是 P1-7 的原病。
 * event 的真实形状由 `senderTrustVerdict` 自己认（它收 unknown，认不出就按不可信处理），
 * 业务 handler 从来不用它，参数一律是 `unknown`：想当成 string 用就得自己验，验在形状表里。
 */
export type GuardedCall = (event: unknown, ...args: unknown[]) => unknown;
export type IpcRegistrar = (channel: string, fn: GuardedCall) => void;

/** handler 的参数标注形状（`A` 由调用点的实参标注推出来，见 `trustedHandler` 的注释）。 */
type IpcHandlerOf<A extends readonly unknown[]> = (event: unknown, ...args: A) => unknown;
function refuse(channel: string, options: GuardOptions, info: DenyInfo): unknown {
  const deny = options.deny ?? IPC_DENY_REPLIES[channel] ?? null;
  const message = info.kind === "untrusted" ? `被来源闸挡下：${info.message}` : info.message;
  const payload: DenyInfo = { message, kind: info.kind };
  if (deny !== null) return deny(payload);
  throw new Error(message);
}

/**
 * 把一条 handler 包成「先问来源、再问形状、然后才干活」。
 *
 * 单独导出这个（而不是只有 `handleTrusted`）是因为 `index.ts` 里那四条通道得写成
 * `ipcMain.handle(IPC_CHANNELS.x, trustedHandler(...))`——`export-dialog-wiring.test.ts` 钉着字面量，换注册会让那条测试假红。
 */
export function trustedHandler<A extends readonly unknown[]>(
  channel: string,
  fn: IpcHandlerOf<A>,
  options: GuardOptions = {}
): GuardedCall {
  return (event, ...args) => {
    const verdict = senderTrustVerdict(event);
    if (!verdict.trusted) {
      // 这一句必须进主进程日志：渲染层被劫持时，界面上什么都不会发生，只有这里有痕迹。
      console.warn(`[IPC 来源闸] ${channel} ← ${verdict.reason}`);
      return refuse(channel, options, { message: verdict.reason, kind: "untrusted" });
    }
    // 通道级授权：来源可信后再问"这条通道的档位要求满不满足"（真身在 channel-trust.ts）。
    const channelDeny = channelTrustVerdict(channel);
    if (channelDeny !== null) {
      console.warn(`[IPC 通道档] ${channel} ← ${channelDeny}`);
      return refuse(channel, options, { message: channelDeny, kind: "guard" });
    }
    const rules = options.args ?? argRulesFor(channel);
    for (let index = 0; index < rules.length; index += 1) {
      const rule = rules[index];
      if (rule === undefined) continue;
      const problem = rule(args[index], index);
      if (problem !== null) return refuse(channel, options, { message: problem, kind: "arg" });
    }
    // 全仓唯一一处 `as`：args 过了上面那道形状闸才允许按 handler 自己标注的类型递下去。
    // （`trustedHandler` 的泛型只服务于调用点的参数标注，运行时真正拦得住的是 `IPC_ARG_SHAPES`。）
    // 中间那一跳 `unknown` 不是偷懒：`(...args: A)` 与 `(...args: unknown[])` 在
    // `strictFunctionTypes` 下互不相容（参数逆变），直接 `as GuardedCall` 会被判成「转换写错了」。
    const call = () => (fn as unknown as GuardedCall)(event, ...args);
    const checked = options.check?.(args);
    if (checked === null || checked === undefined) return call();
    if (typeof checked === "string") {
      return refuse(channel, options, { message: checked, kind: "check" });
    }
    // realpath 是异步的：Promise 也必须照同一套回话形状挡回去，不能因为「来不及判」就放行。
    return Promise.resolve(checked).then((reason) =>
      reason === null ? call() : refuse(channel, options, { message: reason, kind: "check" })
    );
  };
}

export function handleTrusted<A extends readonly unknown[]>(
  register: IpcRegistrar,
  channel: string,
  fn: IpcHandlerOf<A>,
  options: GuardOptions = {}
): void {
  register(channel, trustedHandler(channel, fn, options));
}

/* ----------------------------------------------------------------------------------------------- */
/* 三、书根 realpath 判定（doc:* 的「只能写这一本书里面」）                                            */
/* ----------------------------------------------------------------------------------------------- */

export interface RealpathFsLike {
  realpath(target: string): Promise<string>;
}

/**
 * `relPath` 解出来的**真实**路径是否仍在 `root` 之内。
 *
 * 为什么 fs-store 那层词法检查不够：`chapters/01.md` 完全可能是个指向
 * `<appData>/plugins/x/index.js` 的软链——逐字形状检查全对，只有 realpath 看得穿。
 * fs-store 里同一条判据有**两份**内部实现（`changes.ts` 的 `isUnder`、`skills.ts` 的内联判法），
 * 但都没导出；本轮不动 `packages/**`（另有并行改动），所以在主进程侧补齐 doc:* 这一层，
 * **不改 fs-store 的导出语义**——它那道词法闸仍在原地继续生效。
 *
 * 目标还不存在（新建文档）时退到最近的已存在父目录判定：否则「新建一章」会被自己的 ENOENT 挡死。
 * 解不出真实路径一律当作不可用（与 fs-store 的 skills/changes 同一口径）。
 */
export async function relPathStaysInsideRoot(
  root: string,
  relPathText: string,
  fsLike: RealpathFsLike = { realpath }
): Promise<boolean> {
  const posix = typeof relPathText === "string" ? relPathText.replaceAll("\\", "/") : "";
  if (posix === "" || posix.startsWith("/")) return false;
  // 带盘符的绝对路径永远不是「书内的相对路径」。
  if (/^[a-zA-Z]:\//.test(posix)) return false;
  const segments = posix.split("/").filter((segment) => segment !== "" && segment !== ".");
  if (segments.length === 0 || segments.some((segment) => segment === "..")) return false;

  let realRoot: string;
  try {
    realRoot = await fsLike.realpath(root);
  } catch {
    return false;
  }

  const joined = path.join(realRoot, ...segments);
  try {
    return isUnderReal(await fsLike.realpath(joined), realRoot);
  } catch {
    // 目标不存在：退到父目录，逐层往上找到第一个解得出来的祖先。
  }
  let current = path.dirname(joined);
  for (;;) {
    try {
      return isUnderReal(await fsLike.realpath(current), realRoot);
    } catch {
      const parent = path.dirname(current);
      // 只在真的走到盘根时才放弃。早先这里还有一条「parent 等于书根 ⇒ 判外」的捷径，
      // 那是错的：书根自己就是最近的已存在祖先（骨架只建 4 个分类目录，其余 8 类的
      // 第一篇文稿连分类目录都还没有），直接判外等于「新书永远建不出第一篇世界观」。
      // 书根在上面已经 realpath 成功，走到它必然返回 isUnderReal(root, root) = true。
      if (parent === current) return false;
      current = parent;
    }
  }
}

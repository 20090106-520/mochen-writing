/**
 * DSH 插件那一段（2026-12-14）。
 *
 * 【与 `ipc-plugin.ts` 的分工】那一套管的是**本仓自己的插件**（插件目录 + `client.js`，
 * 有工具表、有安装前授权）；这一段管的是 **DSH 官方的 bundle**：装在应用自有的 DSH profile 里，
 * 由 DSH 的 `pluginManager` 用 pnpm 装、由 profile 的层叠挂载。两套并存，界面上也是两块。
 *
 * 【渲染层只递一个字符串】装：一句 pnpm 认得的 spec（包名 / 仓库地址 / 本地目录）；
 * 卸：bundle 名。落到哪个 profile、用哪份 pnpm、失败怎么回滚、要不要重启才生效，
 * 全在主进程（`dsh-plugin-ipc.ts`）。渲染层递不了路径，也就没有第二种写盘通路。
 */
export interface DshPluginRow {
  /** bundle 的包名（`@scope/name` 那种）。 */
  name: string;
  /** 清单里的版本；读不到时是空串（不编一个 0.0.0）。 */
  version: string;
  description: string;
  /** DSH 随包带的官方可选 bundle。 */
  official: boolean;
  /** profile 的依赖表里有没有它。 */
  installed: boolean;
  /** 它这一层在 profile 里选没选中（装了但没启用是合法状态）。 */
  enabled: boolean;
  /** 能不能从应用里卸：官方基础层、被内核用着的都不能。 */
  removable: boolean;
  /** 空串＝这一条没问题；否则是一句中文（翻自 DSH 的错误码 + 它的诊断）。 */
  problem: string;
}

/**
 * 列清单的结果。
 *
 * 【为什么不是「一个数组」】「列不出来」与「一个都没有」必须分得开：前者要用户去看日志/装依赖，
 * 后者只是还没装。`ok:false` 时 `message` 一定有一句中文。
 */
export interface DshPluginList {
  ok: boolean;
  rows: DshPluginRow[];
  message: string;
}

/** 装 / 卸的回执。`ok` 只在「这一份改动真的落盘了」时为 true（要不要重启另说，见 message）。 */
export interface DshPluginChange {
  ok: boolean;
  message: string;
}

/**
 * DSH 界面嵌在主窗口里时的那块区域（2026-12-14）。
 *
 * 【为什么坐标要由渲染层报】DSH 的界面是一棵独立的 web 内容（Electron 的 `WebContentsView`），
 * 它浮在页面之上、不参与 CSS 布局。位置只能由排版的那一侧量出来（`getBoundingClientRect`），
 * 主进程照着摆。单位是 CSS 像素，与窗口内容区的 DIP 一致。
 */
export interface DshUiRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 打开 DSH 界面的回执。`ok:false` 时 `message` 一定是一句中文（内核没起来 / 正在起 / 地址还没出来）。 */
export interface DshUiOpenResult {
  ok: boolean;
  message: string;
}

/**
 * 「免费模型」网关的状态（2026-12-16）。
 *
 * 【on 与 running 分开】`on` 说的是「写作轮此刻是不是在用免费模型」——判据是盘上启用中的
 * 那条档案挂没挂在 Our Free Model 网关那条连接上；`running` 说的是「DSH 内核与 18900 网关
 * 此刻是否在监听」。拨上时两者一起为真；拨下之后 `on:false` 且网关停掉（端口让出来）。
 */
export interface FreeModelStatus {
  /** 现在的写作轮用的是不是免费模型。 */
  on: boolean;
  /** DSH 内核与网关此刻在不在监听。 */
  running: boolean;
  /** 网关根地址（含 `/v1`）：开的时候写作连接写的就是它。 */
  baseUrl: string;
  /** 正在用的免费模型名；没开时是空串。 */
  model: string;
  /** 一句中文状态说明（没开时为什么 / 开着时用哪个模型）。 */
  message: string;
}

/** 拨一次「免费模型」开关的回执。`ok:false` 时 `message` 一定是一句中文，`status` 是当时真实态。 */
export interface FreeModelSwitchResult {
  ok: boolean;
  status: FreeModelStatus;
  message: string;
}

/**
 * 「免费模型」原生页面的一次数据请求（2026-12-16）。
 *
 * 【渲染层递什么】只递**白名单里的端点名**（如 `"/summary"`）、方法与一层对象载荷。
 * 服务器地址、进程 token 换 cookie 的鉴权全在主进程；渲染层递不进 URL，也碰不到密钥。
 */
export interface FreeModelApiRequest {
  /** 插件 `/api/our-free-model` 下的端点路径（如 `"/summary"`）。 */
  path: string;
  /** 默认 `GET`。 */
  method?: "GET" | "POST" | undefined;
  /** `POST` 的 JSON 载荷（对象或省略）。 */
  body?: unknown;
}

/** 一次数据请求的回执：`ok:false` 时 `message` 一定是一句中文（主进程翻好的原因）。 */
export interface FreeModelApiResult {
  ok: boolean;
  /** HTTP 状态码；`0`＝根本没连上（内核没起、超时、地址还没出来）。 */
  status: number;
  /** 解析后的 JSON（非 JSON 时是 `{ error: 前 200 字 }`）。 */
  data: unknown;
  message: string;
}

export interface DshApi {
  /** 列应用自有 DSH profile 里的 bundle。不抛：列不出来走 `ok:false` + 一句中文。 */
  listDshPlugins(): Promise<DshPluginList>;
  /** 装一个 DSH 插件。spec 与 `pnpm add` 同一种写法。 */
  installDshPlugin(spec: string): Promise<DshPluginChange>;
  /** 卸一个已装的 DSH 插件（按包名）。 */
  removeDshPlugin(name: string): Promise<DshPluginChange>;
  /**
   * 在主窗口里打开 DSH 界面（内嵌视图，**不另开窗口**）。
   *
   * `rect` 是页面里留给它的那块区域；主进程把视图摆在那儿，加载的是本机内核的 web 界面
   * （带一次性 token）。插件的前端半身（滑条、挂饰那一类）就在这个界面里。
   */
  openDshUi(rect: DshUiRect): Promise<DshUiOpenResult>;
  /** 面板挪了、或窗口改了大小：把新位置报过去。没打开时是空操作。 */
  moveDshUi(rect: DshUiRect): Promise<void>;
  /** 收起那块内嵌视图。重复调用安全。 */
  closeDshUi(): Promise<void>;
  /** 「免费模型」此刻的开关态与网关地址。不抛：读不到时 `running:false` 带一句中文。 */
  freeModelStatus(): Promise<FreeModelStatus>;
  /**
   * 拨「免费模型」开关（2026-12-16）：`true`＝起 DSH 内核并把启用中的模型切到 Our Free Model
   * 网关那条连接；`false`＝停网关并切回之前用的别的模型。回执带拨完之后的真实状态与一句中文。
   */
  switchFreeModel(on: boolean): Promise<FreeModelSwitchResult>;
  /**
   * 「免费模型」原生页面（2026-12-16）：主进程代问本机插件的 `/api/our-free-model/*`。
   * 只认白名单端点；地址与鉴权都在主进程，渲染层碰不到。
   */
  freeModelApi(request: FreeModelApiRequest): Promise<FreeModelApiResult>;
}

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
}

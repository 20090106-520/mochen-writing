/**
 * DSH 宿主（`@mochen/dsh-host`）对外的形状，以及它与 DeepSeek Harness 内核之间的**最小结构面**。
 *
 * 【为什么要有这一包】本仓原来那套 `@mochen/plugin-kernel` 是照着 Cordis 抄的一份**薄实现**：
 * 它只认得 `defineTool` / `Service` 这两种写法，插件里任何一处 `ctx.llm`、`ctx.inject(...)`、
 * `ctx.effect(...)` 都不存在。于是「按 DSH 官方文档写的插件」能在清单里显示装上，真跑起来就崩。
 *
 * 这里的做法反过来：**不再模拟，直接把内核搬进来**——真 `@deepseek-ai/cordis` + 真
 * `@deepseek-ai/dsh-llm`，插件由 Cordis 自己挂。应用这一侧只做两件事：
 * ① 把 `ctx.llm` 暴露成一个 OpenAI 兼容的本机网关（应用里已有的「本机端点」这一档直接能用）；
 * ② 如实报告「哪些插件挂上了、现在有哪几条通道、哪些模型」。
 *
 * 【为什么用 HTTP 而不是 IPC】应用的模型管道本来就是 OpenAI over HTTP（`provider-client.ts`），
 * 网关让它一行都不用改；而 DSH 插件自己的客户端（`client.js` 那一套）也认 HTTP。
 */

/** 一个插件挂上没挂上。 */
export interface DshPluginState {
  /** 传进来的模块名（npm 包名或绝对路径）。 */
  readonly specifier: string;
  /** 插件自报的名字；拿不到时退回 specifier。 */
  readonly name: string;
  readonly ok: boolean;
  /** 没挂上的中文理由。有这一格就一定是 `ok:false`。 */
  readonly reason?: string;
}

/** 一条通道，以及它此刻能被调用的模型名。 */
export interface DshProviderCatalog {
  readonly id: string;
  readonly name: string;
  readonly models: readonly string[];
}

export interface DshHostStatus {
  readonly running: boolean;
  /** 网关根地址（含 `/v1`）。没起来时给的是「本该在哪个地址」，界面照着它填也不会错。 */
  readonly baseUrl: string;
  readonly plugins: readonly DshPluginState[];
  readonly providers: readonly DshProviderCatalog[];
  /** 没起来的中文理由。 */
  readonly reason?: string;
}

/**
 * 一条 DSH bundle（插件管理器眼里的「一个能装、能卸的东西」）。
 *
 * 【为什么只抄这几格】DSH 的 `BundleInfo` 还有 rows / overrides / meta / installTarget 十来格，
 * 界面一个都用不上；逐字段照抄等于把本仓的构建绑在它的 `.d.ts` 上（与本文件其余结构面同一条理由）。
 * 失败信息拆成「码 + 诊断」两格：码翻成中文的那一步在应用侧（见 `dsh-plugin-ipc.ts`），
 * 这里只管如实搬。
 */
export interface DshBundleInfo {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly official: boolean;
  readonly installed: boolean;
  readonly enabled: boolean;
  readonly removable: boolean;
  /** `installation` / `profile` / `missing`：它的文件从哪读得到。 */
  readonly availability: string;
  /** DSH 的错误码；空串＝这一条读起来没问题。 */
  readonly errorCode: string;
  readonly errorDiagnostic: string;
}

/**
 * 一次装/卸的结果。
 *
 * `application` 是 DSH 给的落点：`applied`（这一轮就生效）/ `restart-required`（下次启动才生效，
 * 本应用的 profile 没有 HMR，所以装上必然是这一档）/ `overridden` / `failed` / `cancelled`。
 */
export interface DshChangeResult {
  readonly changed: boolean;
  readonly application: string;
  readonly stage: string;
  readonly target: string;
  /** 真装上的 bundle 名；没装上时是空串。 */
  readonly bundle: string;
  readonly version: string;
  readonly errorCode: string;
  readonly errorDiagnostic: string;
  /** pnpm 那一步的输出尾部（失败时给用户看的那句真话）。 */
  readonly output: string;
}

/**
 * 应用自有的 DSH profile（2026-12-13）。
 *
 * 【为什么要它】只手挂 `dsh-llm` 时，内核里只有 `llm` 一个服务；插件 `inject` 里写了
 * `systemPrompt` / `agents` / `webServer` / `timer` 的，Cordis 不会报错——它只是永远不 `apply`。
 * 表现是「插件装上了、一声不响、什么也没干」。改成拉起一个真 profile（官方 bundle 层叠出来的
 * 那棵树），这些服务才真的存在，插件才会真的跑。
 *
 * 【为什么目录归应用自己】`~/.dsh/profiles` 是 `dsh` CLI 的地盘，应用往里写会和用户自己的
 * 安装互相踩。这里给一个应用数据目录下的独立 profile，bundle 清单由应用决定。
 */
export interface DshProfileOptions {
  /** profile 目录（绝对路径）。不存在时按 `bundles` 初始化。 */
  readonly dir: string;
  /**
   * 要挂进这棵树的 bundle（npm 包名），顺序即层叠顺序。
   * 里面出现 `@deepseek-ai/dsh-base` 这类官方 bundle 是正常的；应用自己的插件也可以直接列在这里。
   */
  readonly bundles: readonly string[];
  /**
   * 从哪个包的 `package.json` 出发解析 bundle（也就是应用自带的那份 dsh 安装）。
   * bundle 一定先从这里找，找不到才落到 profile 自己的 `node_modules`。
   */
  readonly installAnchor: string;
  /** 传给 DSH 应用层的内层参数，例如 web 应用的 `--no-open` / `--port`。 */
  readonly args?: readonly string[] | undefined;
}

export interface DshHostOptions {
  /**
   * 要挂进内核的 DSH 插件（npm 包名）。
   * 空数组＝只起内核、不挂插件：那时没有通道，网关照常监听但拉模型名单回空。
   */
  plugins: readonly string[];
  /**
   * 传了就走「真 profile」：用官方 `boot()` 拉起整棵 bundle 树，服务的齐备程度由 DSH 自己保证。
   * 不传则是老路子（只挂 `dsh-llm` 与列出的插件），给测试与降级用。
   */
  profile?: DshProfileOptions | undefined;
  /** 网关端口。与 `@mochen/contracts` 里的 `OFM_BASE_URL` 是同一个数，改一处必须同时改两处。 */
  port: number;
  log(line: string): void;
  /**
   * 起内核**之前**写进进程环境。插件是在 `import` 那一刻读 `process.env` 的，
   * 所以这一步必须早于挂载；已经存在的键不覆盖（用户自己设的优先）。
   */
  env?: Readonly<Record<string, string>>;
  /**
   * 从哪个目录解析内核与插件的裸包名（2026-12-13，打包版专用）。不传＝按本模块所在位置解析，
   * 也就是开发态那种「它们就在 node_modules 里」。
   *
   * 【打包版为什么必须换一个目录】electron-builder 收 node_modules 时会剔掉 `*.d.ts`，
   * 而本插件启动时真去读自己那份 SDK 的 `index.d.ts`——收进 asar 就整个 `src/` 都没了，
   * 表现是「插件没挂上：ENOENT」。所以那几包改成用 extraResources 整包摊到
   * `resources/dsh/node_modules`（普通复制，不受那条规则管），这里指过去即可。
   */
  modulesDir?: string | undefined;
}

export interface DshHost {
  /** 起内核 + 挂插件 + 开网关。**永远不抛**：起不来就是 `running:false` 带一句中文理由。 */
  start(): Promise<DshHostStatus>;
  /** 关网关、卸内核。重复调用安全。 */
  stop(): Promise<void>;
  status(): DshHostStatus;
  /**
   * 列 profile 里的 bundle（已装的、官方随带的、能按需装的都在）。
   *
   * 【会抛】profile 没起来、或这个 profile 没加载插件管理器时抛一句中文——
   * 「列不出来」与「一个都没有」是两回事，界面要能分开说。
   */
  listPlugins(): Promise<readonly DshBundleInfo[]>;
  /** 装一个 bundle（spec 就是 `pnpm add` 收的那种）。失败**不抛**：结果里带码与诊断。 */
  installPlugin(spec: string): Promise<DshChangeResult>;
  /** 卸一个已装的 bundle（按包名）。失败**不抛**：结果里带码与诊断。 */
  removePlugin(name: string): Promise<DshChangeResult>;
  /**
   * 取 DSH web 界面的地址（2026-12-14）。
   *
   * 【为什么要它】插件的前端半身（滑条、挂饰那一类）只在 DSH 的 web 界面里画得出来。
   * 应用把整棵 profile 拉起来之后，自己开一块内嵌视图指向这个地址——用户不必另开 DSH。
   * 地址带一次性的 token：DSH 用它换 `SameSite=Strict` 的会话 cookie，之后的请求靠 cookie。
   *
   * 不抛：profile 没起来、或等不到 web 服务与 connection 服务时给 `null`。
   */
  webUrl(): Promise<string | null>;
}

// —— 以下是与 DSH 内核之间的结构面。刻意只写用到的那几格： ——
// 内核是外部包，逐字段抄它的类型等于把我们的构建绑在它的 .d.ts 上；
// 这里只要「用到的形状对得上」，签名不符会在调用处立刻露出来。

export interface DshProviderInfo {
  readonly id: string;
  readonly name: string;
}

export interface DshModelInfo {
  readonly provider: string;
  readonly id: string;
  readonly name: string;
}

/** 与 DSH 的 `TokenUsage` 对齐；缓存两项只在通道报了的时候才有。 */
export interface DshTokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens?: number;
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly reasoningTokens?: number;
}

export interface DshFailure {
  readonly message: string;
  readonly code: string;
  readonly status?: number;
}

export type DshFinishReason =
  | { readonly kind: "stop" }
  | { readonly kind: "tool-calls" }
  | { readonly kind: "max-tokens" }
  | { readonly kind: "aborted"; readonly failure: DshFailure }
  | { readonly kind: "error"; readonly failure: DshFailure };

/** DSH 的流式块（只用得到这七种，其余一律忽略）。 */
export type DshChunk =
  | { readonly type: "block-start"; readonly index: number; readonly blockType: string }
  | { readonly type: "text-delta"; readonly index: number; readonly text: string }
  | { readonly type: "reasoning-delta"; readonly index: number; readonly text: string }
  | {
      readonly type: "tool-call-delta";
      readonly index: number;
      readonly id: string;
      readonly name?: string;
      readonly argumentsDelta: string;
    }
  | { readonly type: "block-end"; readonly index: number; readonly block: unknown }
  | { readonly type: "usage"; readonly usage: DshTokenUsage }
  | { readonly type: "finish"; readonly reason: DshFinishReason };

export interface DshToolSchema {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

/**
 * 一次模型请求。
 *
 * 【为什么每一格都显式允许 `undefined`】本仓开着 `exactOptionalPropertyTypes`，
 * 「没有这一格」与「这一格是 undefined」在类型上是两回事；而这里全部字段都由我们自己拼，
 * 拼的时候本来就逐格有值或无值，显式写出来比到处条件展开清楚。
 */
export interface DshGenerateOptions {
  provider: string;
  model: string;
  messages: readonly unknown[];
  tools: readonly DshToolSchema[] | undefined;
  temperature: number | undefined;
  maxTokens: number | undefined;
  stop: readonly string[] | undefined;
  signal: AbortSignal;
}

/** Cordis 的 Context，只留我们真用到的两格。 */
export interface DshContext {
  plugin(plugin: unknown): unknown;
  get(name: string): unknown;
}

export interface DshLlm {
  listProviders(): readonly DshProviderInfo[];
  listModels(provider: string): Promise<readonly DshModelInfo[]>;
  stream(options: DshGenerateOptions): AsyncIterable<DshChunk>;
}

/**
 * 造 DSH 消息的四个口子。
 *
 * 【为什么由外面递进来而不是自己拼对象】DSH 的消息带 `id`（branded string）与 `source`，
 * 由它自己的 `createUserMessage` / `createAssistantMessage` / … 造出来才带随机 id 与冻结；
 * 手拼一个形状像的普通对象，会在 `forAdapter` / 工具历史那些地方以「没有 id」的形式炸掉。
 * 这四个函数住在 `@deepseek-ai/dsh-llm` 里，本包不静态 import 它们（理由见 `host.ts` 的注释）。
 */
export interface MessageCreators {
  system(text: string): unknown;
  user(text: string): unknown;
  assistant(
    content: readonly unknown[],
    source: { readonly provider: string; readonly model: string }
  ): unknown;
  tool(callId: string, text: string): unknown;
}

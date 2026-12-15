/**
 * 内核的起停。
 *
 * 【为什么这两包是 `import()` 进去的，而不是顶层 `import`】
 * `@deepseek-ai/cordis` 与 `@deepseek-ai/dsh-llm` 是**外部运行时**：它们不在本仓的 TS 源码图里，
 * 版本由 DSH 那一侧决定。顶层静态 import 会带来两个后果——打包器要把它们塞进主进程 chunk
 * （它们的体积与动态读盘都在那一段里），以及「装坏了」会变成应用起不来，而不是一个功能不可用。
 * 用字符串 `import()`：产物里留一句运行期解析，缺东西时这里 catch 住、如实报一句中文。
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { startGateway, type GatewayBackend, type GatewayHandle } from "./gateway.js";
import { parseChatRequest, readModelOf } from "./openai-request.js";
import type {
  DshBundleInfo,
  DshChangeResult,
  DshChunk,
  DshContext,
  DshGenerateOptions,
  DshHost,
  DshHostOptions,
  DshHostStatus,
  DshLlm,
  DshModelInfo,
  DshPluginState,
  DshProfileOptions,
  DshProviderCatalog,
  MessageCreators
} from "./types.js";

const CORDIS_MODULE = "@deepseek-ai/cordis";
const LLM_MODULE = "@deepseek-ai/dsh-llm";
/**
 * 真 profile 那条路要用的官方包（2026-12-13）。
 *
 * 【为什么是动态 import 而不是顶层 import】理由与内核那两个包完全一样：它们住在应用外面
 * （打包版是 `resources/dsh/node_modules`），静态 import 会被打包器塞进主进程 chunk，
 * 而它们里面有用 `import.meta.url` 定位自己磁盘位置的代码，进 bundle 就定位错了。
 */
const APP_BOOT_MODULE = "@deepseek-ai/dsh-app-boot";
const CMDLINE_MODULE = "@deepseek-ai/dsh-cmdline";
const HOME_PATHS_MODULE = "@deepseek-ai/dsh-home-paths";
/** 诊断前缀。DSH 自己的报错都带这个前缀，日志里一眼能分出是谁在说话。 */
const PROFILE_BIN_NAME = "mochen-dsh";
/** profile 的根配置文件名。Loader 要一个真实文件当 `baseUrl` 的锚点。 */
const PROFILE_ROOT_FILENAME = "cordis.yml";
/** 根配置永远是空数组：整棵树由 bundle 层与 patch 层叠出来，写死进根文件会在下次启动时重复插入。 */
const PROFILE_ROOT_CONFIG =
  "# 应用自有 profile 的根入口：整棵树来自 bundle 层与 patch 层，这里保持空数组。\n[]\n";
/**
 * 挂完插件后等通道出现的上限。
 *
 * 【为什么要等】Cordis 的插件可以 `inject: ["llm"]`，它们在依赖就绪之前只完成注册、不跑 `apply`。
 * 挂载调用返回时通道往往还没注册上来，这时就去拉名单会得到空数组——于是「插件明明装上了，
 * 界面上一个模型都没有」。轮询而不是死等固定时长：绝大多数情况第一圈就有了。
 */
const SETTLE_MS = 2000;
const SETTLE_STEP_MS = 50;

/**
 * 等 web 界面地址的上限（2026-12-14）。
 *
 * 【为什么要等】`boot()` 返回时 webServer 往往还没 listen 完，`getAdvertisedUrl()` 会抛
 * 「origin read before the listener bound a port」；提供 `authenticatedUrl` 的 connection
 * 服务也稍晚才有。这两样都是异步挂上来的，不是错误。
 */
const WEB_URL_WAIT_MS = 10000;
const WEB_URL_STEP_MS = 100;

type Fiber = { dispose(): unknown };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 把「要 import 的那句」算成真的能 import 的 URL。
 *
 * 传了 `modulesDir`（打包版）就**从那个目录出发**解析裸包名——内核与插件那时住在
 * `resources/dsh/node_modules`，不在本文件的上级目录里，Node 默认找不到。
 *
 * 【为什么用 `createRequire().resolve` 而不是 `import.meta.resolve(spec)`】后者在 Electron 里
 * 对第二参数（基准 URL）不做数，仍旧按主模块所在位置（也就是 app.asar 里）去解析——真机表现是
 * 插件还是从 asar 加载、报 `ENOENT …index.d.ts`。`createRequire` 的基准是实打实的一个路径。
 * 这样取到的文件与 ESM 那句 `import "名字"` 取到的是同一个：这几个包的 `exports` 只写了
 * `default` 条件（没有单独的 require/import 分支），两边落到同一个 `lib/index.js`，
 * 于是内核与插件共用同一份模块实例（`ctx` 才认得出彼此的服务）。
 */
function resolveSpecifier(specifier: string, requireFrom: NodeRequire | null): string {
  if (/^(file|node):/.test(specifier)) return specifier;
  if (isAbsolute(specifier)) return pathToFileURL(specifier).href;
  if (requireFrom === null) return specifier;
  return pathToFileURL(requireFrom.resolve(specifier)).href;
}

async function importModule(
  specifier: string,
  requireFrom: NodeRequire | null
): Promise<Record<string, unknown>> {
  const loaded: unknown = await import(resolveSpecifier(specifier, requireFrom));
  return typeof loaded === "object" && loaded !== null ? (loaded as Record<string, unknown>) : {};
}

function fiberOf(value: unknown): Fiber | null {
  if (typeof value !== "object" || value === null) return null;
  if (typeof (value as { dispose?: unknown }).dispose !== "function") return null;
  return value as Fiber;
}

/** `webApp` 服务在这一层只用得到一格（`@deepseek-ai/dsh-web-app` 的 `provide("webApp", …)`）。 */
interface DshWebAppService {
  getAdvertisedUrl?(): string;
}

/** `connection` 服务在这一层只用得到一格：把根地址换成带进程 token 的地址。 */
interface DshConnectionService {
  authenticatedUrl?(baseUrl: string): string;
}

/** 这一轮拿不拿得到 web 界面的根地址。拿不到（服务还没挂上、listen 还没完成）给空串。 */
function advertisedRootOf(context: DshContext): string {
  const service = context.get("webApp");
  if (typeof service !== "object" || service === null) return "";
  const read = (service as DshWebAppService).getAdvertisedUrl;
  if (typeof read !== "function") return "";
  try {
    const url = read.call(service);
    return typeof url === "string" ? url : "";
  } catch {
    // listen 之前 getOrigin() 会抛：这不是错，只是还没到。
    return "";
  }
}

/** 把根地址换成带 token 的地址；connection 服务还没到位时给 null。 */
function authenticatedUrlOf(context: DshContext, root: string): string | null {
  const service = context.get("connection");
  if (typeof service !== "object" || service === null) return null;
  const sign = (service as DshConnectionService).authenticatedUrl;
  if (typeof sign !== "function") return null;
  try {
    const url = sign.call(service, root);
    return typeof url === "string" && url !== "" ? url : null;
  } catch {
    return null;
  }
}

/** 从 `@deepseek-ai/dsh-llm` 的导出里取出造消息的四个函数，并在这里核对一遍。 */
function creatorsOf(module: Record<string, unknown>): MessageCreators {
  const call = (name: string, args: readonly unknown[]): unknown => {
    const fn = module[name];
    if (typeof fn !== "function") throw new Error(`dsh-llm 里没有 ${name}()，这个版本对不上。`);
    return (fn as (...input: unknown[]) => unknown)(...args);
  };
  return {
    system: (text) => call("createSystemMessage", [text]),
    user: (text) =>
      call("createUserMessage", [{ content: [{ type: "text", text }], source: { kind: "user" } }]),
    assistant: (content, source) =>
      call("createAssistantMessage", [{ content, source: { kind: "model", ...source } }]),
    tool: (callId, text) =>
      call("createToolResultMessage", [
        { callId, content: [{ type: "text", text }], isError: false }
      ])
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从外部包里取一个函数并当场核对：版本对不上时要报一句人话，而不是 `undefined is not a function`。 */
function apiOf(module: Record<string, unknown>, name: string): (...args: unknown[]) => unknown {
  const value = module[name];
  if (typeof value !== "function") throw new Error(`DSH 侧没有 ${name}()，这个版本对不上。`);
  return value as (...args: unknown[]) => unknown;
}

/** DSH 的家目录（插件把状态写在这里）。跟官方 `resolveDshHome()` 同一套规则，拿不到就退回默认。 */
function dshHomeOf(module: Record<string, unknown>): string {
  const resolveHome = module.resolveDshHome;
  if (typeof resolveHome === "function") return String((resolveHome as () => string)());
  return process.env.DSH_HOME ?? join(homedir(), ".dsh");
}

/**
 * DSH 插件管理器在这一层用得上的那几格（`ctx.get("pluginManager")`）。
 *
 * 返回全部按 `unknown` 收：它住在应用外面的 DSH 包里，逐字段抄它的类型等于把构建绑在它的
 * `.d.ts` 上；这里只在下面三个归一化函数里现收现验，形状不对就落成空串/false，绝不假装读到。
 */
interface DshPluginManagerService {
  listBundles(): Promise<readonly unknown[]>;
  installBundle(spec: string): Promise<unknown>;
  removeBundle(name: string): Promise<unknown>;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function flagOf(value: unknown): boolean {
  return value === true;
}

/** `{ code, diagnostic }`；没有或形状不对时两格都是空串（界面照「没问题」处理，但那是它读不到，不是它说没事）。 */
function errorOf(raw: unknown): { code: string; diagnostic: string } {
  if (typeof raw !== "object" || raw === null) return { code: "", diagnostic: "" };
  const row = raw as { code?: unknown; diagnostic?: unknown };
  return { code: textOf(row.code), diagnostic: textOf(row.diagnostic) };
}

/** 一条 `BundleInfo` → 本包的形状。DSH 那边多出来的格子一律不搬。 */
function bundleRowOf(raw: unknown): DshBundleInfo {
  const one = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const error = errorOf(one.error);
  return {
    name: textOf(one.name),
    version: textOf(one.version),
    description: textOf(one.description),
    official: flagOf(one.official),
    installed: flagOf(one.installed),
    enabled: flagOf(one.enabled),
    removable: flagOf(one.removable),
    availability: textOf(one.availability),
    errorCode: error.code,
    errorDiagnostic: error.diagnostic
  };
}

/** 一次 `ChangeResult` → 本包的形状。输出留尾部：pnpm 的错往往在最后几行。 */
function changeOf(raw: unknown): DshChangeResult {
  const one = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const error = errorOf(one.error);
  const packageResult = (
    typeof one.packageResult === "object" && one.packageResult !== null ? one.packageResult : {}
  ) as Record<string, unknown>;
  const output = textOf(packageResult.output);
  return {
    changed: flagOf(one.changed),
    application: textOf(one.application),
    stage: textOf(one.stage),
    target: textOf(one.target),
    bundle: textOf(one.bundle),
    version: textOf(one.version),
    errorCode: error.code,
    errorDiagnostic: error.diagnostic,
    output: output.length > 2000 ? output.slice(-2000) : output
  };
}

/**
 * 保证 profile 目录里有一份清单，并且「我们要的 bundle」都在里面。
 *
 * 【为什么要合并而不是覆盖】profile 里的 bundle 清单是用户/插件管理器也会写的东西；
 * 应用每次启动都拿自己的那份覆盖，会把用户后加的插件悄悄踢掉。只做并集，顺序按先来后到。
 */
function ensureProfileManifest(
  dir: string,
  bundles: readonly string[],
  initProfile: (dir: string, bundles: readonly string[]) => void,
  writeManifest: (dir: string, manifest: unknown) => void
): void {
  mkdirSync(dir, { recursive: true });
  const manifestPath = join(dir, "package.json");
  if (!existsSync(manifestPath)) {
    initProfile(dir, bundles);
    return;
  }
  // BOM 得先去掉：Windows 上记事本/PowerShell 存出来的 utf8 常带它，JSON.parse 会当场翻脸。
  const raw = readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, "");
  const manifest = JSON.parse(raw) as Record<string, unknown>;
  const dsh = (manifest.dsh ?? {}) as Record<string, unknown>;
  const profile = (dsh.profile ?? {}) as Record<string, unknown>;
  const current = Array.isArray(profile.bundles) ? (profile.bundles as string[]) : [];
  const merged = [...current];
  for (const bundle of bundles) if (!merged.includes(bundle)) merged.push(bundle);
  if (merged.length === current.length) return;
  dsh.profile = { ...profile, bundles: merged };
  manifest.dsh = dsh;
  writeManifest(dir, manifest);
}

/** `boot()` 里那一侧真正认得的 Context（比 `DshContext` 多三格）。 */
interface DshBootHost extends DshContext {
  provide?(name: string, value: unknown): void;
  plugin(plugin: unknown, config?: unknown): unknown;
}

/**
 * 拉起一个真 profile（官方 `boot()`，与 `dsh --profile` 走同一套层叠）。
 *
 * 【为什么不用 `runProfile()`】它顺手装了 fail-loud：任何未处理 rejection 都直接 `process.exit(1)`，
 * 还有 SIGTERM/SIGINT 处理器。那在 CLI 里是对的，在桌面应用主进程里等于「一个插件出错，整篇稿子陪葬」。
 * 这里只取它真正需要的装配步骤（patch 层 → runtime resolution → PluginPackages → cmdline），
 * 不装任何会替应用决定生死的钩子。
 */
async function bootProfile(
  profile: DshProfileOptions,
  requireFrom: NodeRequire | null,
  log: (line: string) => void
): Promise<{ context: DshContext; mounted: readonly DshPluginState[] }> {
  const appBoot = await importModule(APP_BOOT_MODULE, requireFrom);
  const cmdline = await importModule(CMDLINE_MODULE, requireFrom);
  const homePaths = await importModule(HOME_PATHS_MODULE, requireFrom);
  const initProfile = apiOf(appBoot, "initProfile") as (
    dir: string,
    bundles: readonly string[]
  ) => void;
  const writeManifest = apiOf(appBoot, "writeProfileManifest") as (
    dir: string,
    manifest: unknown
  ) => void;
  const loadProfileDirectory = apiOf(appBoot, "loadProfileDirectory") as (
    binName: string,
    dir: string,
    installAnchor: string
  ) => {
    dir: string;
    patchPath: string;
    layers: { packageName: string }[];
    skippedBundles: { packageName: string; reason: string }[];
  };
  const createRuntimeResolution = apiOf(appBoot, "createRuntimeResolution") as (
    options: unknown
  ) => Promise<unknown>;
  const readProfilePatches = apiOf(appBoot, "readProfilePatches") as (
    binName: string,
    context: unknown,
    loaded: unknown
  ) => unknown[];
  const boot = apiOf(appBoot, "boot") as (
    binName: string,
    configPath: string,
    patches: unknown[],
    prepare: (host: unknown) => Promise<void>
  ) => Promise<DshContext>;
  const PluginPackages = apiOf(appBoot, "PluginPackages");
  const loadLayeredEnv = apiOf(appBoot, "loadLayeredEnv") as (
    binName: string,
    cwd?: string,
    warn?: (line: string) => void
  ) => unknown;
  const provideCmdline = apiOf(cmdline, "provideCmdline") as (
    ctx: unknown,
    options: unknown
  ) => void;

  ensureProfileManifest(profile.dir, profile.bundles, initProfile, writeManifest);
  const rootConfig = join(profile.dir, PROFILE_ROOT_FILENAME);
  writeFileSync(rootConfig, PROFILE_ROOT_CONFIG);

  const loaded = loadProfileDirectory(PROFILE_BIN_NAME, profile.dir, profile.installAnchor);
  for (const skipped of loaded.skippedBundles) {
    log(`[DSH] bundle 跳过了（${skipped.packageName}）：${skipped.reason}`);
  }

  const resolution = await createRuntimeResolution({
    installAnchor: profile.installAnchor,
    profile: loaded
  });
  const profileContext = {
    name: PROFILE_BIN_NAME,
    dir: loaded.dir,
    patchPath: loaded.patchPath,
    installAnchor: profile.installAnchor,
    startedBundles: loaded.layers.map((layer) => layer.packageName),
    cwd: process.cwd(),
    home: dshHomeOf(homePaths),
    overlays: [],
    telemetryDisabledEnv: process.env.DSH_TELEMETRY_DISABLED
  };
  const environment = loadLayeredEnv("dsh", process.cwd(), (line) => log(`[DSH] ${line}`));

  // 与官方启动器同款的就绪信号：web 这类应用会等它，等到才会真正对外开端口。
  let ready = false;
  const waiting = new Set<() => void>();
  const readyService = {
    onReady(listener: () => void) {
      if (ready) {
        listener();
        return () => {};
      }
      waiting.add(listener);
      return () => {
        waiting.delete(listener);
      };
    }
  };

  const context = await boot(
    PROFILE_BIN_NAME,
    rootConfig,
    readProfilePatches(PROFILE_BIN_NAME, profileContext, loaded),
    async (host) => {
      const booted = host as DshBootHost;
      booted.provide?.("profileContext", profileContext);
      // 插件是在 import 那一刻读启动环境的，所以这一格必须早于任何条目挂载。
      booted.provide?.("launchEnvironment", environment);
      await booted.plugin(PluginPackages, { resolution });
      provideCmdline(booted, {
        args: profile.args ?? [],
        exit: (code: number) => log(`[DSH] 应用层请求退出，已忽略：${code}`),
        ready: readyService
      });
    }
  );

  ready = true;
  for (const listener of [...waiting]) listener();
  waiting.clear();

  return {
    context,
    mounted: loaded.layers.map((layer) => ({
      specifier: layer.packageName,
      name: layer.packageName,
      ok: true
    }))
  };
}

export function createDshHost(options: DshHostOptions): DshHost {
  const baseUrl = `http://127.0.0.1:${options.port}/v1`;
  /**
   * 打包版才有：从 `resources/dsh/node_modules` 出发解析（见 `resolveSpecifier`）。
   * 占位文件名 `index.cjs` 不需要真的存在，`createRequire` 只用它定基准目录。
   */
  const requireFrom =
    options.modulesDir === undefined ? null : createRequire(join(options.modulesDir, "index.cjs"));
  let state: DshHostStatus = {
    running: false,
    baseUrl,
    plugins: [],
    providers: [],
    reason: "还没起来。"
  };
  let llm: DshLlm | null = null;
  let creators: MessageCreators | null = null;
  const fibers: Fiber[] = [];
  let gateway: GatewayHandle | null = null;
  /** 真 profile 那条路的根 Context。退出时要靠它把整棵树卸掉。 */
  let profileContext: DshContext | null = null;

  function applyEnv(): void {
    const env = options.env;
    if (env === undefined) return;
    for (const [key, value] of Object.entries(env)) {
      // 用户自己在启动环境里设过的优先：那是他明确要的，别被我们的默认值盖掉。
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }

  /**
   * 取插件管理器。
   *
   * 【为什么每次现取而不是启动时存一份】管理器是 profile 里的一个 bundle（`plugin-manager`），
   * 只有真 profile 那条路才有；而它随 profile 一起被卸掉。存一份就会在 `stop()` 之后继续
   * 指着一棵已经拆掉的树。
   *
   * 【为什么三种情况各说各话】「内核没起来」「这个 profile 没有管理器」「管理器形状对不上」
   * 是三件不同的事，压成同一句「不可用」会让排查从一句话变成一次猜测。
   */
  function managerOf(): DshPluginManagerService {
    const context = profileContext;
    if (context === null) {
      throw new Error("应用自有的 DSH profile 还没起来：插件管理要等内核启动之后才能用。");
    }
    const service = context.get("pluginManager");
    if (typeof service !== "object" || service === null) {
      throw new Error("这个 profile 里没有插件管理器（pluginManager 服务没挂上）。");
    }
    const candidate = service as Partial<DshPluginManagerService>;
    if (typeof candidate.listBundles !== "function") {
      throw new Error("插件管理器缺 listBundles()，这个 DSH 版本对不上。");
    }
    return service as DshPluginManagerService;
  }

  async function ensureCreators(): Promise<MessageCreators> {
    if (creators !== null) return creators;
    const llmModule = await importModule(LLM_MODULE, requireFrom);
    creators = creatorsOf(llmModule);
    return creators;
  }

  async function bootContext(): Promise<DshContext> {
    const cordis = await importModule(CORDIS_MODULE, requireFrom);
    const ContextCtor = cordis.Context;
    if (typeof ContextCtor !== "function")
      throw new Error("cordis 包里没有 Context，这个版本对不上。");
    const context = new (ContextCtor as new () => DshContext)();
    const llmModule = await importModule(LLM_MODULE, requireFrom);
    const runtime = llmModule.default ?? llmModule;
    const fiber = fiberOf(await context.plugin(runtime));
    if (fiber !== null) fibers.push(fiber);
    const service = context.get("llm");
    if (typeof service !== "object" || service === null) throw new Error("llm 服务没挂上。");
    llm = service as DshLlm;
    creators = creatorsOf(llmModule);
    return context;
  }

  async function mountPlugins(context: DshContext): Promise<DshPluginState[]> {
    const mounted: DshPluginState[] = [];
    for (const specifier of options.plugins) {
      try {
        const module = await importModule(specifier, requireFrom);
        const fiber = fiberOf(await context.plugin(module.default ?? module));
        if (fiber !== null) fibers.push(fiber);
        const name =
          typeof module.name === "string" && module.name !== "" ? module.name : specifier;
        mounted.push({ specifier, name, ok: true });
        options.log(`[DSH] 插件挂上了：${name}`);
      } catch (error) {
        // 一个插件坏了不许连累别的，也不许装作挂上了：如实记一笔，内核照常对外服务。
        mounted.push({ specifier, name: specifier, ok: false, reason: messageOf(error) });
        options.log(`[DSH] 插件没挂上（${specifier}）：${messageOf(error)}`);
      }
    }
    return mounted;
  }

  async function settle(runtime: DshLlm): Promise<void> {
    const deadline = Date.now() + SETTLE_MS;
    while (Date.now() < deadline) {
      if (runtime.listProviders().length > 0) return;
      await delay(SETTLE_STEP_MS);
    }
  }

  async function modelsOf(runtime: DshLlm, provider: string): Promise<readonly string[]> {
    try {
      const models: readonly DshModelInfo[] = await runtime.listModels(provider);
      return models.map((model) => model.id);
    } catch (error) {
      // 拉不到名单不等于通道坏了：照样把它列出来，只是这一轮没有候选项。
      options.log(`[DSH] 通道 ${provider} 的模型名单拉不到：${messageOf(error)}`);
      return [];
    }
  }

  async function catalogOf(runtime: DshLlm): Promise<readonly DshProviderCatalog[]> {
    const rows: DshProviderCatalog[] = [];
    for (const provider of runtime.listProviders()) {
      rows.push({
        id: provider.id,
        name: provider.name,
        models: await modelsOf(runtime, provider.id)
      });
    }
    return rows;
  }

  async function resolveProvider(runtime: DshLlm, model: string): Promise<string> {
    const providers = runtime.listProviders();
    const first = providers[0];
    if (first === undefined) {
      throw new Error("本机 DSH 内核里还没有任何模型通道：插件没挂上，或它这一轮没注册通道。");
    }
    for (const provider of providers) {
      if ((await modelsOf(runtime, provider.id)).includes(model)) return provider.id;
    }
    // 只有一条通道时，名字对不上也交给它：DSH 的核心路由本来就不按目录校验模型名，
    // 卡在这里只会让「模型改名了」变成一次用不了的对话。
    if (providers.length === 1) return first.id;
    throw new Error(
      `找不到模型「${model}」属于哪条通道。现在通着的有：${providers.map((one) => one.id).join("、")}。`
    );
  }

  async function openChat(
    body: unknown,
    signal: AbortSignal
  ): Promise<{
    model: string;
    provider: string;
    wantStream: boolean;
    chunks: AsyncIterable<DshChunk>;
  }> {
    const runtime = llm;
    if (runtime === null) throw new Error("本机 DSH 内核还没起来。");
    const factory = await ensureCreators();
    const model = readModelOf(body);
    if (model === "") throw new Error("请求里没有 model 字段。");
    const provider = await resolveProvider(runtime, model);
    const parsed = parseChatRequest(body, factory, { provider, model });
    if (!parsed.ok) throw new Error(parsed.reason);
    const options: DshGenerateOptions = {
      provider,
      model,
      messages: parsed.value.messages,
      tools: parsed.value.tools,
      temperature: parsed.value.temperature,
      maxTokens: parsed.value.maxTokens,
      stop: parsed.value.stop,
      signal
    };
    return { model, provider, wantStream: parsed.value.stream, chunks: runtime.stream(options) };
  }

  function backend(): GatewayBackend {
    return {
      async models() {
        const runtime = llm;
        if (runtime === null) throw new Error("本机 DSH 内核还没起来。");
        const rows: { id: string; ownedBy: string }[] = [];
        for (const provider of await catalogOf(runtime)) {
          for (const model of provider.models) rows.push({ id: model, ownedBy: provider.id });
        }
        return rows;
      },
      open: openChat
    };
  }

  /** 正在跑的那一趟 start：并发调用共用它，不把整棵 profile 拉两遍（拨开关与插件页可能同时触发）。 */
  let starting: Promise<DshHostStatus> | null = null;

  async function boot(): Promise<DshHostStatus> {
    try {
      applyEnv();
      const profile = options.profile;
      let context: DshContext;
      let plugins: readonly DshPluginState[];
      if (profile === undefined) {
        context = await bootContext();
        plugins = await mountPlugins(context);
      } else {
        // 真 profile：服务的齐备程度交给 DSH 的 bundle 层，插件挂没挂由清单说话。
        const booted = await bootProfile(profile, requireFrom, options.log);
        context = booted.context;
        profileContext = context;
        options.log(`[DSH] profile 起来了：${profile.dir}（bundle ${booted.mounted.length} 层）`);
        // 应用自带的插件照旧挂在这个 Context 上：它们要的服务（systemPrompt/agents/webServer/timer）
        // 现在由 profile 的 bundle 提供，不再是一句 inject 换来的静默等待。
        const own = options.plugins.length === 0 ? [] : await mountPlugins(context);
        plugins = [...booted.mounted, ...own];
      }
      const service = context.get("llm");
      if (typeof service !== "object" || service === null) {
        throw new Error("llm 服务没挂上：profile 里的 bundle 没有提供它。");
      }
      const runtime = service as DshLlm;
      llm = runtime;
      await settle(runtime);
      const providers = await catalogOf(runtime);
      gateway = await startGateway(backend(), { port: options.port, log: options.log });
      state = { running: true, baseUrl, plugins, providers };
      options.log(
        `[DSH] 网关就绪 ${baseUrl}（通道 ${providers.length} 条，插件 ${plugins.filter((one) => one.ok).length} 个）`
      );
    } catch (error) {
      state = {
        running: false,
        baseUrl,
        plugins: state.plugins,
        providers: [],
        reason: messageOf(error)
      };
      options.log(`[DSH] 没起来：${state.reason ?? ""}`);
    }
    return state;
  }

  function start(): Promise<DshHostStatus> {
    if (state.running) return Promise.resolve(state);
    if (starting !== null) return starting;
    let run: Promise<DshHostStatus> | null = null;
    run = boot().finally(() => {
      if (starting === run) starting = null;
    });
    starting = run;
    return run;
  }

  async function stop(): Promise<void> {
    // 正在起的那一趟先等它落定再关：否则它会在 stop 之后把网关与内核又亮起来。
    if (starting !== null) {
      try {
        await starting;
      } catch {
        /* boot 自己把失败收成 running:false，这里只是等它收尾。 */
      }
    }
    const handle = gateway;
    gateway = null;
    if (handle !== null) {
      try {
        await handle.close();
      } catch (error) {
        options.log(`[DSH] 关网关时抛了错：${messageOf(error)}`);
      }
    }
    const booted = profileContext;
    profileContext = null;
    const profileFiber =
      booted === null ? null : fiberOf((booted as { fiber?: unknown }).fiber ?? null);
    if (profileFiber !== null) {
      // 整棵 profile 树一次性卸：bundle 里的插件各自的效果都由这根 fiber 管。
      try {
        profileFiber.dispose();
      } catch (error) {
        options.log(`[DSH] 卸 profile 时抛了错：${messageOf(error)}`);
      }
    }
    while (fibers.length > 0) {
      const fiber = fibers.pop();
      try {
        fiber?.dispose();
      } catch {
        /* 卸载失败不影响退出：进程马上就没了。 */
      }
    }
    llm = null;
    creators = null;
    state = { running: false, baseUrl, plugins: state.plugins, providers: [] };
  }

  /**
   * 取 DSH web 界面的地址（2026-12-14）。理由与返回值见 `DshHost.webUrl` 的注释。
   */
  async function webUrl(): Promise<string | null> {
    const context = profileContext;
    if (context === null) return null;
    const deadline = Date.now() + WEB_URL_WAIT_MS;
    while (Date.now() < deadline) {
      // stop() 换掉了这棵树：这一轮的地址已经没有意义了。
      if (profileContext !== context) return null;
      const root = advertisedRootOf(context);
      if (root !== "") {
        const authenticated = authenticatedUrlOf(context, root);
        if (authenticated !== null) return authenticated;
      }
      await delay(WEB_URL_STEP_MS);
    }
    return null;
  }

  return {
    start,
    stop,
    status: () => state,
    webUrl,
    async listPlugins() {
      const bundles = await managerOf().listBundles();
      return bundles.map(bundleRowOf);
    },
    async installPlugin(spec: string) {
      return changeOf(await managerOf().installBundle(spec));
    },
    async removePlugin(name: string) {
      return changeOf(await managerOf().removeBundle(name));
    }
  };
}

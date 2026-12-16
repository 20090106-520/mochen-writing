/**
 * DSH 内核的装配点（2026-12-13）。
 *
 * 【它是什么】真 DeepSeek Harness 内核跑在主进程里：官方 `boot()` 按 bundle 层叠拉起应用自有的
 * 一个 profile（`dsh-base` + `dsh-web-app` + 应用自己的插件）。这样插件 `inject` 里写的
 * `systemPrompt` / `agents` / `webServer` / `timer` 都真的存在，插件才会真的 `apply`。
 *
 * 【它不是什么】不是本仓 `plugin-kernel` 那一套的替代品：那一套管的是**本仓自己**的插件
 * （工具注册、读书、授权），这边管的是**外部 DSH 插件**（`ctx.llm` 那一族服务）。两套并存。
 *
 * 【为什么全部是 fire-and-forget】内核起不来（依赖没装齐、端口被占、插件自己崩）只该是
 * 「这一档功能不可用」，绝不该让应用起不来——顺手把理由记进日志，用户的那支笔不受影响。
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { app } from "electron";
import { createDshHost, type DshHost } from "@mochen/dsh-host";
import { registerDshFreeModelIpc } from "./dsh-free-model.js";
import { installOfmEngineProtocol, registerOfmEngineScheme } from "./ofm-engine-protocol.js";

// 模型工作台（magpie）的本地协议必须在 app ready 之前登记（2026-12-16）。
// 本模块由 main/index.ts 顶层 import，求值时机正好在 whenReady 之前；处理器装配在 startDshHost 里。
registerOfmEngineScheme();
import { registerDshPluginIpc } from "./dsh-plugin-ipc.js";
import type { ProviderSettings } from "./provider-settings.js";
import { createSkillHubService, registerSkillHubIpc } from "./skillhub-service.js";

/**
 * 网关端口。**与 `@mochen/contracts` 的 `OFM_BASE_URL` 是同一个数**：
 * 那边是界面上「一键填网关」写进 baseURL 的，这里是真监听的那个；改一处必须同时改另一处。
 */
export const DSH_GATEWAY_PORT = 18900;

/**
 * 打包版从哪个目录解析内核与插件的包（开发态是 undefined，走 node_modules 那条默认解析）。
 *
 * 那里是 `afterPack` 钩子整包拷过去的 `resources/dsh/node_modules`（普通复制）：
 * 内核与插件不能进 asar，否则插件启动要读的 `*.d.ts` 会被 electron-builder 剔掉。
 *
 * 【为什么还要判 `existsSync`】`electron-vite dev` 是用 `electron out/main/index.js` 起的，
 * 这时 `app.isPackaged` **是 true**（argv 指到一个文件而不是默认 app 目录），
 * `process.resourcesPath` 却指向 Electron 自己的 dist/resources——那份 dsh 目录不存在。
 * 只看 `isPackaged` 会在开发态把解析锚点指到一个空目录，表现为「内核一声不响地没起来」。
 */
const PACKAGED_MODULES_DIR = path.join(process.resourcesPath, "dsh", "node_modules");
const DSH_MODULES_DIR =
  app.isPackaged && existsSync(PACKAGED_MODULES_DIR) ? PACKAGED_MODULES_DIR : undefined;

/** 应用自有 profile 的 bundle 层：基础能力 + web 服务（插件里 `inject: webServer` 的那一类靠它）。 */
const DSH_PROFILE_BUNDLES: readonly string[] = [
  "@deepseek-ai/dsh-base",
  "@deepseek-ai/dsh-web-app"
];

/**
 * 要挂进内核的 DSH 插件（npm 包名）。
 *
 * 【以后要加一个插件，就在这一行后面加一项】前提是它已经进了 `package.json` 的 dependencies
 * ——主进程从产物目录解析裸包名，只认得应用自己声明的依赖。
 */
export const DSH_PLUGINS: readonly string[] = ["@ebony-vinyl/dsh-our-free-model"];

/**
 * 应用自有 profile 目录。
 *
 * 【为什么不放 `~/.dsh/profiles`】那是 `dsh` CLI 的地盘：用户自己装的一份 DSH 和应用会互相
 * 覆盖 bundle 清单、互相锁 `package.json`。放 userData 里，备份/卸载都跟着应用走。
 */
function profileDir(): string {
  return path.join(app.getPath("userData"), "dsh-profile");
}

/**
 * profile 里是不是已经装了 Our Free Model 插件（2026-12-16）。
 *
 * 【为什么它决定要不要挂自带的那份】profile 的 bundle 与 `DSH_PLUGINS` 各挂一份宿主半边时，
 * 第二份会撞「adapter for provider "our-free-model" is already registered」而整个挂不上。
 * 用户按 SkillHub 计划把官方仓库装进 profile 之后，那棵树就以 profile 里装的为准；
 * 只有 profile 里没有时，才退回应用自带的那份 @ebony-vinyl 包当兜底。
 */
function profileProvidesFreeModel(dir: string): boolean {
  try {
    const manifest = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      dsh?: { profile?: { bundles?: unknown } };
    };
    const bundles = manifest.dsh?.profile?.bundles;
    return (
      Array.isArray(bundles) &&
      bundles.some(
        (one) => one === "dsh-our-free-model" || one === "@ebony-vinyl/dsh-our-free-model"
      )
    );
  } catch {
    return false;
  }
}

/**
 * 应用自带的那份 dsh 安装在哪儿（bundle 一定先从它解析）。
 *
 * 【为什么解析 `/profile-boot` 而不是包名本身】这个包的 `exports` 里没有 `"."`——只暴露
 * 若干子路径，`require.resolve("@deepseek-ai/dsh")` 会直接 `ERR_PACKAGE_PATH_NOT_EXPORTED`。
 * 落到 `lib/profile-boot.js` 之后，它的上一级就是包根。
 *
 * 【为什么是两个候选、一个一个试】打包版在 `resources/dsh/node_modules`，开发态在
 * `app.getAppPath()/node_modules`（Node 会替我们往上走几层，最后落到 `apps/desktop/node_modules`）。
 * 判错一个就会把锚点指到空目录，而那种错**听不见**——所以宁可试，试不出来再抛一句人话。
 */
function installAnchor(): string {
  const candidates = [DSH_MODULES_DIR, path.join(app.getAppPath(), "node_modules")];
  for (const base of candidates) {
    if (base === undefined) continue;
    try {
      const require = createRequire(path.join(base, "index.cjs"));
      const entry = require.resolve("@deepseek-ai/dsh/profile-boot");
      return path.resolve(path.dirname(entry), "..", "package.json");
    } catch {
      // 换下一个候选：开发态与打包版各有一处，另一个找不到是正常的一半情况。
    }
  }
  throw new Error("找不到 @deepseek-ai/dsh 的安装位置：profile 的 bundle 没有地方解析。");
}

/**
 * `MOCHEN_PNPM`（2026-12-14）：把一份不在 PATH 上的 pnpm 的目录插到 PATH 最前面。
 *
 * 【为什么动 PATH 而不是给插件管理器传 config】真跑 pnpm 的是 DSH 的 `pluginManager`，
 * 它按自己的配置解析（默认就是 PATH 里的 `pnpm`）。插 PATH 是唯一一处改动，
 * 管理器与主进程那侧的预检（`dsh-plugin-ipc.ts` 的 `resolvePnpm`）看到的是同一份答案；
 * 反过来往 profile 的 patch 层写一行 `plugin-manager` 配置，就是去改插件管理器自己的东西。
 */
function prependPnpmDir(): void {
  const explicit = process.env.MOCHEN_PNPM;
  if (explicit === undefined || explicit.trim() === "") return;
  const dir = path.dirname(explicit);
  const current = process.env.PATH ?? "";
  if (current.split(path.delimiter).includes(dir)) return;
  process.env.PATH = current === "" ? dir : `${dir}${path.delimiter}${current}`;
}

/** 只用来登记 IPC 通道（装配层递进来的 `ipcMain.handle`），这一份仍不直接依赖 electron。 */
type DshIpcHandler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/**
 * 起内核。返回的 host 只用来在退出时收尾（关网关、卸 profile）。
 *
 * 【为什么插件那三条 IPC 也在这里挂】它们要的就是这一个 host 单例（应用自有 profile 的唯一入口），
 * 在装配层再拆一次只是把同一个 host 传两遍。
 *
 * 【免费模型开关（2026-12-16）】这里不再无条件 `void host.start()`：默认只在「启用中的模型
 * 就是免费模型」时亮起来（见 `dsh-free-model.ts` 的启动那一段）；别的场景要用内核（DSH 插件页、
 * 拨开关）时各自按需拉起。这样关掉开关就是真关掉——18900 端口与整棵 profile 一起放掉。
 *
 * 【`OUR_FREE_MODEL_FREE_TRANSPORT=node` 是干什么的】这个插件的免费车道默认走 Bun 发的请求
 * （上游认那个客户端指纹）。Electron 里没有 Bun，而它自己留了一条 `node` 传输的退路——
 * 不设这一格，装了插件也每条请求都回「请安装 Bun」。用户自己设过就不覆盖（见 host 那边）。
 */
export function startDshHost(handle: DshIpcHandler, settings: ProviderSettings): DshHost | null {
  /**
   * SkillHub 广场那三条只读通道（2026-12-14）先登记：它只是公开目录的转接，
   * 与 DSH 内核起不起得来无关——内核没起来时仍能让用户先看有什么插件，
   * 真正安装那一步会被 DSH 插件管理器如实拒绝。
   */
  registerSkillHubIpc(handle, createSkillHubService());
  /**
   * 装配失败只该是「这一档不可用」，而且必须留下一句能查的话。
   *
   * 【为什么要这一层 try】装配是同步的（解析 bundle 锚点、登记三条 IPC），任何一处抛出都会变成
   * 主进程的未处理异常——那时日志里**什么也看不到**，表现成「内核一声不响地没起来」。
   * 包住之后，真出问题至少有一行 `[DSH] 装配没成：…`。
   */
  try {
    prependPnpmDir();
    const dir = profileDir();
    const host = createDshHost({
      // profile 里已装 Our Free Model 时以它为准；没有才挂应用自带的那份兜底。
      plugins: profileProvidesFreeModel(dir) ? [] : DSH_PLUGINS,
      profile: {
        dir,
        // 只列 bundle：应用自带的插件走 host 的 `plugins`（挂在同一个 Context 上），
        // 不写进 profile 的依赖表——那样会让 profile 误以为它自己装过这个包。
        bundles: DSH_PROFILE_BUNDLES,
        installAnchor: installAnchor(),
        // 应用里不弹浏览器、端口交给系统挑：DSH 的 web 服务只是插件路由的宿主，不是要人看的界面。
        args: ["--no-open", "--port", "0"]
      },
      port: DSH_GATEWAY_PORT,
      modulesDir: DSH_MODULES_DIR,
      env: { OUR_FREE_MODEL_FREE_TRANSPORT: "node" },
      log: (line) => console.log(line)
    });
    // DSH 插件三条（2026-12-14）：装进应用自有的 profile 里，由 DSH 的 pluginManager 用 pnpm 装/卸。
    // 与本仓那套插件（插件目录 + client.js）并行存在——两套装的不是同一种东西。
    registerDshPluginIpc(handle, host);
    // 免费模型两枚（2026-12-16）：开关只管拨「用免费模型 / 用别的模型」——起停在主进程。
    registerDshFreeModelIpc(handle, host, settings);
    // 模型工作台（magpie）引擎界面的本地协议：只代理 /api/our-free-model/engine/ui 前缀。
    installOfmEngineProtocol(host);
    return host;
  } catch (error) {
    console.error(`[DSH] 装配没成：${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

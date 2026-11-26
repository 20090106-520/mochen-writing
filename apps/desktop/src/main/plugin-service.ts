/**
 * 插件运行时（主进程那一侧，2026-10-07 批次 5-㉘）。
 *
 * 【它做的事】
 * 扫 `<appData>/plugins/` 下每个子目录 → 走 plugin-loader 改写并 import → 交给内核挂载 →
 * 把插件注册的工具**叠加**到智能体的工具表后面。
 *
 * 【三条不许省的规矩】
 * ① **只读全局目录**，绝不往书目录里塞东西（与技能市场同一条铁律）。
 * ② **一个插件坏了不许连累别的**：内核按插件隔离，失败那条记成 ok:false + 中文理由，
 *    其余照常用。静默跳过会让用户以为装上了。
 * ③ **重启要重挂**：插件是进程内状态，应用重启后必须自己把目录扫回来——
 *    这条最容易被漏，漏了的表现是「昨天还好好的」。
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { readDocFile } from "@mochen/fs-store";
import type { DocRef } from "@mochen/contracts";
import {
  createPluginApp,
  defineTool,
  Service,
  type DocsService,
  type MountedPlugin,
  type PluginDoc,
  type ToolDefinition
} from "@mochen/plugin-kernel";
import { unifiedDiff, type ChatToolSpec, type ToolOutcome } from "@mochen/agent-runtime";
import { IPC_CHANNELS } from "@mochen/contracts";
import type { PluginConsentChanges, PluginConsentDiff, PluginListResult } from "@mochen/contracts";
import { entryOf, loadPluginFrom } from "./plugin-loader.js";
import { BUILTIN_PLUGINS } from "./builtin-plugins.js";
// 来源闸（P1-7）：`plugins:list` 会真的 `import()` 插件目录里的 js，
// 「谁发的这条」不看，就等于渲染层（或被导航出去的那个页面）能直接叫主进程执行任意代码。
import { handleTrusted } from "./ipc-guard.js";

/** 与 skill-market-service.ts 同款：只用来登记通道，不直接依赖 electron。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/** 适配层文件名。启动时生成一次，插件里的 `@deepseek-ai/*` import 全部改写到它。 */
export const SHIM_NAME = ".mochen-cordis-shim.mjs";

/**
 * 适配层的内容。
 *
 * 【为什么不 import 本仓的 kernel 源码】主进程构建把依赖 externalize 掉了，
 * kernel 被打进主进程 chunk，磁盘上**没有**一个能被 import 的文件。
 * 而插件 import 的是 `@deepseek-ai/cordis`——那句话必须落到某个真实文件上。
 * ⇒ 生成一个薄适配层，从全局取**同一个** kernel 实例。
 *
 * 【为什么不是重新实现一份】再写一份 `defineTool`/`Service` 就是第二份实现，
 * 将来 kernel 改了而 shim 没改，插件会以一份**永远不变的旧语义**运行，
 * 且没有任何测试会红。
 */
const SHIM_SOURCE = `// 墨宸为插件生成的适配层（自动写出的，不要手改）。
const k = globalThis.__mochen_plugin_kernel;
if (!k) throw new Error("插件适配层先于内核就绪了，这不该发生。");
export const defineTool = k.defineTool;
export const Service = k.Service;
`;

export interface PluginServiceOptions {
  /** 全局插件目录（`<appData>/plugins`）。不存在会在 mountAll 时建出来。 */
  pluginsDir: string;
  /**
   * 现取当前书。**每次调用都现取，绝不在这里拍快照**（理由见 kernel 的 DocsService 注释）：
   * 插件挂载在启动时，那时通常还没开书；用户随时会换书。
   */
  book(): { root: string; docs: readonly DocRef[]; title: string } | null;
  /**
   * 要不要走「安装前授权」（2026-11-26）。
   *
   * 默认 **true**：生产装配点一个都不传，所有用户插件都得先允许一次。
   * 传 false 只给两类地方用：**测试夹具**（它们的插件全是临时目录里现写的，
   * 逐个点允许会把每条用例变成测授权本身），以及将来若有一天要做「受控脚本/企业托管」。
   * 这不是一条运行时开关，没有 IPC 能改到它。
   */
  requireConsent?: boolean;
}

/** 授权状态。`required` 为 false 的只有内置且未被改动的那几份。 */
export interface PluginConsent {
  /** 这份代码需不需要用户点头（内置原样 = 不需要）。 */
  required: boolean;
  /** 这一刻的指纹在不在已允许清单里。 */
  approved: boolean;
  /** 目录内全部可执行文件的内容指纹（sha256）。 */
  fingerprint: string;
  /**
   * 上次允许之后改在哪几个文件（2026-11-26）。
   * 只有「允许过、这次指纹又对不上」时才有；第一次见到的插件没有值。
   */
  changes?: PluginConsentChanges;
}

export interface PluginService {
  /** 扫目录并挂载。启动时调一次；之后再调是「重挂」（换插件后刷新用）。 */
  mountAll(): Promise<readonly MountedPlugin[]>;
  /** 交给模型的工具规格；没有插件就是空数组。 */
  extraSpecs(): ChatToolSpec[];
  has(name: string): boolean;
  call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
  list(): MountedPlugin[];
  /** 被停用的安装名（停用的那些这一轮没挂）。 */
  disabled(): string[];
  isDisabled(dirName: string): boolean;
  /**
   * 停用/启用一个插件。**改完不会自动重挂**——
   * 界面要拿到一句如实的回执，所以由调用方决定要不要 `mountAll()` 刷新。
   */
  setDisabled(dirName: string, disabled: boolean): void;
  /** 卸一个插件（删掉它整个目录）。目录名不合法或不存在时抛。 */
  removePlugin(dirName: string): void;
  /** 读一个插件的 `client.js` 源码（给界面上的预览）。只读、限长、截断时如实标。 */
  readSource(dirName: string): Promise<{ content: string; truncated: boolean }>;
  /**
   * 这份插件此刻要不要允许、允不允许过（2026-11-26）。
   * 指纹现算——盘上文件刚被改过，这里立刻就能看出来。
   */
  consentOf(dirName: string): PluginConsent;
  /** 记下「这一刻的这一份代码」被允许了，返回当时的指纹。要重挂由调用方自己再调 `mountAll`。 */
  approveConsent(dirName: string): { fingerprint: string };
  /** 上次允许之后改了什么（文件清单 + 逐行对比）。没快照时 `hasSnapshot:false`，不冒充没改过。 */
  consentDiff(dirName: string): PluginConsentDiff;
  /**
   * 插件目录本身（只读）。列清单要在主进程扫盘，而目录不是构造参数以外的东西——
   * 所以由 service 自己交出来，而不是 IPC 层去猜路径。
   */
  pluginsDir(): string;
}

/** 停用清单的文件名（落在插件目录里，与那些插件目录平级，所以扫目录时会跳过它）。 */
export const DISABLED_FILE = ".mochen-plugins-disabled.json";

/**
 * 授权清单的文件名（2026-11-26）。与停用清单同放插件目录、同为点开头，
 * 于是 `pluginListRows` 的三条排除判据（点开头/非目录/无入口）一条都不用改就把它挡住了。
 *
 * 内容是 `{ [dirName]: { fingerprint, at } }`；**只记指纹，不记路径**——
 * 允许的是「这一份内容」，不是「这个人」。
 */
export const CONSENT_FILE = ".mochen-plugins-consent.json";

/**
 * 授权清单里一条的样子。
 * `files` 是允许那一刻每个代码文件的 sha256（2026-11-26 加的）：指纹只说「变了」，
 * 这一格才能回答「哪几个文件变了」。老记录没有这一格时仍能读，只是给不出改动清单。
 */
interface ConsentRecord {
  fingerprint: string;
  at: string;
  files?: Record<string, string>;
}

/** 插件源码的预览上限（字符）。超出截断并如实标 truncated。 */
export const SOURCE_MAX_CHARS = 8000;

/**
 * 没允许过的插件在清单里的那句理由（2026-11-26）。
 *
 * 【为什么把「它能干什么」写进理由，而不是只说「需要授权」】
 * 用户点的不是「允许一个功能」，是「允许一段能读写本机文件的代码」。说清楚代价，
 * 那个点头才有意义；只说「需要授权」等于逼人闭眼按同意。
 */
export const CONSENT_REASON =
  "还没允许它运行：插件是与应用同权的真代码，能读写本机文件、发网络请求。点「允许运行」之后才会装上。";

/**
 * 授权盯的代码后缀：能被 Node 直接执行/装载的那几种。
 * 数据/缓存/日志不算——插件跑起来写出来的东西，不该让它每次启动都被问一次。
 */
const CODE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".node", ".wasm"]);
/** 其中能按行读的那几类：`.node`/`.wasm` 只算哈希，快照与逐行对比都跳过它们。 */
const TEXT_CODE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"]);

/**
 * 允许时的代码快照目录（2026-11-26）。
 *
 * 放在插件目录下、点开头，因此被三条列清单判据与指纹扫描天然排除。
 * 只为一件事：下次指纹变了能回答「改在哪一行」，而不是只报「内容不一样」。
 * 单份 256KB、合计 4MB 封顶——超过就不留快照并明说拿不出逐行对比，免得用户可写目录里再开一个占盘口子。
 */
export const CONSENT_SNAPSHOT_DIR = ".mochen-plugin-consent";
const SNAPSHOT_FILE_MAX = 256 * 1024;
const SNAPSHOT_TOTAL_MAX = 4 * 1024 * 1024;
/** 一次回给界面的 diff 上限：够看清改了什么，又不至于把渲染层撑爆。 */
export const CONSENT_DIFF_MAX_CHARS = 20000;

export function createPluginService(options: PluginServiceOptions): PluginService {
  const app = createPluginApp({ services: { docs: createDocsService(options.book) } });
  // 适配层从这里取实现：一个 kernel，两个入口。
  (globalThis as Record<string, unknown>).__mochen_plugin_kernel = { defineTool, Service };
  const requireConsent = options.requireConsent !== false;
  function ensureShim(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const shim = join(dir, SHIM_NAME);
    if (!existsSync(shim)) writeFileSync(shim, SHIM_SOURCE, "utf8");
    return shim;
  }

  async function mountAll(): Promise<readonly MountedPlugin[]> {
    mkdirSync(options.pluginsDir, { recursive: true });
    // 停用清单**必须在挂载之前**读：停用的插件压根不挂，它的工具也就不进工具表。
    // 【为什么不能「挂着但回失败」】那样模型仍看得见那个工具名，于是会反复调它、
    // 反复拿到失败——一个看得见却永远调不通的工具比看不见更糟。
    const disabled = readDisabled();
    // 传 **file:// URL**，不是路径：Windows 上 Node 的 ESM loader 只认 URL，
    // 直接塞 `C:\…\shim.mjs` 会报「absolute paths must be valid file:// URLs」
    //（真机第一次跑就撞在这句上——报错来自内核之外的链路，报出来才看得见）。
    const shim = pathToFileURL(ensureShim(options.pluginsDir)).href;
    // **先把上一轮挂的全卸掉**，再扫这一轮。
    // 【这一行是「停用」能不能真生效的关键】漏了它，停用就只是「这一轮不重新挂」——
    // 而上一轮挂上去的那份工具**还留在表里**，于是模型照样调得到。
    // 症状与界面撒谎完全一样：用户点了停用，界面也变了，能力却还在。
    // mount() 内部会对同名插件先 unmount 一次，但那只覆盖「这轮要挂的」，
    // 停用的、这轮压根不碰的那些没人替它清。
    for (const one of app.list()) app.unmount(one.name);
    const results: MountedPlugin[] = [];
    for (const name of readdirSync(options.pluginsDir)) {
      const dir = join(options.pluginsDir, name);
      // 只认目录：用户随手丢一个 .txt 进来，不该被当成插件而报一条错。
      if (!statSync(dir).isDirectory()) continue;
      if (name.startsWith(".")) continue;
      // 停用的：**静默跳过**，不记成「装不上」。
      // 【为什么不给它记一笔】markFailed 会把 ok 置成 false，界面就会说它「装不上」——
      // 而用户自己刚点的停用。这是一句彻头彻尾的谎：东西好好的，是用户不要它跑。
      // 「在册但没挂」这件事由 describe() 那一层如实告诉界面。
      if (disabled.has(name)) continue;
      // 2026-11-26：没允许过的**不 import**。import 那一刻代码就跑了，先问后跑才是这道闸的意义；
      // 记成 markFailed 而不是静默跳过——清单里要看得见「有一份在等你点头」。
      const consent = consentOf(name);
      if (consent.required && !consent.approved) {
        results.push(app.markFailed(name, CONSENT_REASON));
        continue;
      }
      try {
        const module = await loadPluginFrom(dir, shim);
        results.push(app.mount(name, module));
      } catch (err) {
        // 加载失败要说出来（官方文档同款要求）：一句中文，不带堆栈。
        // 这一步还没拿到模块，所以不走 mount（mount 需要一个模块），
        // 由内核的 markFailed 记一笔——清单里要看得见「装过但没装上」。
        const message = err instanceof Error ? err.message : String(err);
        results.push(app.markFailed(name, `这个插件没装上：${message}`));
      }
    }
    return results;
  }

  const defs = new Map<string, ToolDefinition>();
  const sync = (): void => {
    defs.clear();
    for (const tool of app.tools()) defs.set(tool.name, tool);
  };
  // 挂载会改变工具表：这里用它做「每次读都重算一次」的兜底，
  // 免得再维护一份缓存（缓存与真实表漂开，症状是「装完插件模型还是看不见它」）。
  sync();

  return {
    mountAll,
    extraSpecs: () => {
      sync();
      return [...defs.values()].map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: toSpecParameters(tool.parameters)
      }));
    },
    has: (name) => app.tools().some((tool) => tool.name === name),
    async call(name, args) {
      const tool = app.tools().find((t) => t.name === name);
      if (tool === undefined) {
        return { ok: false, text: `插件工具 ${name} 不在了（插件可能被卸了）。`, proposals: [] };
      }
      try {
        const result = await tool.execute(args);
        return { ok: result.ok, text: result.text, proposals: [] };
      } catch (err) {
        // 插件工具抛错**不是**本轮失败：它是一次失败的工具调用，模型看得见才换得掉。
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, text: `插件工具 ${name} 自己抛了错：${message}`, proposals: [] };
      }
    },
    list: () => [...app.list()],
    pluginsDir: () => options.pluginsDir,
    disabled: () => [...readDisabled()],
    isDisabled,
    setDisabled,
    removePlugin,
    readSource,
    consentOf,
    approveConsent,
    consentDiff
  };

  /** 授权清单落在插件目录里的那一份（点开头，所以列清单时天然被排除）。 */
  function consentPath(): string {
    return join(options.pluginsDir, CONSENT_FILE);
  }
  function readConsents(): Record<string, ConsentRecord> {
    try {
      const parsed = JSON.parse(readFileSync(consentPath(), "utf8")) as unknown;
      if (parsed === null || typeof parsed !== "object") return {};
      const out: Record<string, ConsentRecord> = {};
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (value === null || typeof value !== "object") continue;
        const fingerprint = (value as { fingerprint?: unknown }).fingerprint;
        if (typeof fingerprint !== "string") continue;
        const at = (value as { at?: unknown }).at;
        const files = (value as { files?: unknown }).files;
        const cleanFiles: Record<string, string> = {};
        if (files !== null && typeof files === "object") {
          for (const [rel, hash] of Object.entries(files as Record<string, unknown>)) {
            if (typeof hash === "string") cleanFiles[rel] = hash;
          }
        }
        out[key] = {
          fingerprint,
          at: typeof at === "string" ? at : "",
          ...(Object.keys(cleanFiles).length > 0 ? { files: cleanFiles } : {})
        };
      }
      return out;
    } catch {
      // 读不到/坏了 = 一份都没允许过。**保守方向**：宁可多问一次，不要默认放行。
      return {};
    }
  }
  function writeConsents(map: Record<string, ConsentRecord>): void {
    if (Object.keys(map).length === 0) {
      rmSync(consentPath(), { force: true });
      return;
    }
    writeFileSync(consentPath(), JSON.stringify(map, null, 2), "utf8");
  }

  /**
   * 目录里所有**可执行**的文件，相对路径（正斜杠），排序后返回。
   *
   * 【为什么只算这些后缀】授权盯的是「会跑起来的代码」：`.js/.mjs/.cjs/.ts/.node/.wasm`。
   * 插件在自己目录里写一个缓存、日志、数据 `.json`，那是它跑起来的**结果**，不是被换掉的代码；
   * 把它们一起算进指纹，插件一写缓存就「看起来被改过」——2026-11-26 真机用一份顶层写
   * `marker.txt` 的插件验收时撞上了：刚点「允许运行」，回执说挂上了，下一行清单又变回「待允许」，
   * 工具名也空了。同一份代码被问第二次，用户只会学会闭眼点同意。
   * 【为什么不干脆连子目录一起算】插件可以 `import "./helper.js"`；只算入口文件的话，
   * 改 helper 就绕过了「允许的是这一份代码」。
   * 【为什么新增一个 `.js` 也算改】新文件同样会被 import 到，不能让它悄悄溜进来。
   * 【后缀表为什么放在模块顶层】下面这些写法都在 `return` 之后：函数声明会提升，
   * `const` 不会——写在这里就轮不到执行，第一次调用当场 TDZ（2026-11-26 测试红过）。
   */
  function isCodeFile(rel: string): boolean {
    const dot = rel.lastIndexOf(".");
    return dot >= 0 && CODE_EXTENSIONS.has(rel.slice(dot).toLowerCase());
  }
  function isTextCode(rel: string): boolean {
    const dot = rel.lastIndexOf(".");
    return dot >= 0 && TEXT_CODE_EXTENSIONS.has(rel.slice(dot).toLowerCase());
  }
  function codeFilesOf(dir: string): string[] {
    const out: string[] = [];
    const walk = (current: string, prefix: string, depth: number): void => {
      if (depth > 4 || out.length > 300) return;
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        if (entry.name.startsWith(".")) continue;
        const next = join(current, entry.name);
        if (entry.isDirectory()) walk(next, `${prefix}${entry.name}/`, depth + 1);
        else if (entry.isFile() && isCodeFile(entry.name)) out.push(`${prefix}${entry.name}`);
      }
    };
    walk(dir, "", 0);
    return out.sort();
  }

  function fingerprintOf(dirName: string): string {
    const dir = join(options.pluginsDir, dirName);
    const hash = createHash("sha256");
    for (const rel of codeFilesOf(dir)) {
      hash.update(rel);
      hash.update("\u0000");
      hash.update(readFileSync(join(dir, ...rel.split("/"))));
      hash.update("\u0000");
    }
    return hash.digest("hex");
  }

  /** 每个代码文件的 sha256：只用来回答「哪几个文件变了」，不参与指纹本身。 */
  function fileHashesOf(dirName: string): Record<string, string> {
    const dir = join(options.pluginsDir, dirName);
    const out: Record<string, string> = {};
    for (const rel of codeFilesOf(dir)) {
      out[rel] = createHash("sha256")
        .update(readFileSync(join(dir, ...rel.split("/"))))
        .digest("hex");
    }
    return out;
  }

  function snapshotRoot(dirName: string): string {
    return join(options.pluginsDir, CONSENT_SNAPSHOT_DIR, dirName);
  }

  /**
   * 把这一份文本代码留一份快照，供下次「改了什么」对比。
   * 超限就整份不留（并返回 false）——宁可不给 diff，也不在插件目录里再堆一份大副本。
   */
  function writeSnapshot(dirName: string): boolean {
    const root = snapshotRoot(dirName);
    rmSync(root, { recursive: true, force: true });
    const dir = join(options.pluginsDir, dirName);
    const files = codeFilesOf(dir).filter((rel) => isTextCode(rel));
    let total = 0;
    for (const rel of files) {
      const size = statSync(join(dir, ...rel.split("/"))).size;
      if (size > SNAPSHOT_FILE_MAX || total + size > SNAPSHOT_TOTAL_MAX) return false;
      total += size;
    }
    mkdirSync(root, { recursive: true });
    for (const rel of files) {
      const to = join(root, ...rel.split("/"));
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, readFileSync(join(dir, ...rel.split("/"))), "utf8");
    }
    return true;
  }

  function readSnapshot(dirName: string, rel: string): string | null {
    const file = join(snapshotRoot(dirName), ...rel.split("/"));
    try {
      return readFileSync(file, "utf8");
    } catch {
      return null;
    }
  }

  /** 上次允许那一份与现在差在哪几个文件；没记录 / 完全一致时返回 null。 */
  function changesOf(dirName: string): PluginConsentChanges | null {
    const saved = readConsents()[dirName]?.files;
    if (saved === undefined) return null;
    const current = fileHashesOf(dirName);
    const added = Object.keys(current)
      .filter((rel) => saved[rel] === undefined)
      .sort();
    const removed = Object.keys(saved)
      .filter((rel) => current[rel] === undefined)
      .sort();
    const modified = Object.keys(current)
      .filter((rel) => saved[rel] !== undefined && saved[rel] !== current[rel])
      .sort();
    if (added.length + removed.length + modified.length === 0) return null;
    return { added, removed, modified };
  }

  function consentDiff(dirName: string): PluginConsentDiff {
    assertPluginDirName(dirName);
    if (!existsSync(join(options.pluginsDir, dirName))) throw new Error("这个插件已经不在了。");
    const changes = changesOf(dirName) ?? { added: [], removed: [], modified: [] };
    const hasSnapshot = existsSync(snapshotRoot(dirName));
    if (
      !hasSnapshot ||
      changes.added.length + changes.removed.length + changes.modified.length === 0
    ) {
      return { changes, diff: "", truncated: false, hasSnapshot };
    }
    const dir = join(options.pluginsDir, dirName);
    let text = "";
    for (const rel of [...changes.modified, ...changes.added, ...changes.removed]) {
      if (!isTextCode(rel)) {
        text += `（${rel} 是二进制，没法逐行对比）\n`;
        continue;
      }
      const before = readSnapshot(dirName, rel) ?? "";
      const file = join(dir, ...rel.split("/"));
      const after = existsSync(file) ? readFileSync(file, "utf8") : "";
      text += `${unifiedDiff(before, after, rel)}\n`;
      if (text.length > CONSENT_DIFF_MAX_CHARS) {
        return {
          changes,
          diff: text.slice(0, CONSENT_DIFF_MAX_CHARS),
          truncated: true,
          hasSnapshot: true
        };
      }
    }
    return { changes, diff: text.trimEnd(), truncated: false, hasSnapshot: true };
  }

  /**
   * 内置且**逐字未被改动**的那一份：只有 `client.js` 一个文件、且与出厂源码完全相同。
   *
   * 【为什么不按目录名直接信任】目录名是用户可写的：把 `rhythm/` 换成自己的代码，
   * 按名字信任就等于留了一条「伪装成内置」的后门。多了 helper.js 也不算——
   * 那说明跑的已经不是出厂那一份了。（只看代码文件：目录里多一个运行时缓存不影响判定。）
   */
  function isUntouchedBuiltin(dirName: string): boolean {
    const shipped = BUILTIN_PLUGINS.find((one) => one.dir === dirName);
    if (shipped === undefined) return false;
    const dir = join(options.pluginsDir, dirName);
    const files = codeFilesOf(dir);
    if (files.length !== 1 || files[0] !== "client.js") return false;
    try {
      return readFileSync(join(dir, "client.js"), "utf8") === shipped.source;
    } catch {
      return false;
    }
  }

  function consentOf(dirName: string): PluginConsent {
    assertPluginDirName(dirName);
    const dir = join(options.pluginsDir, dirName);
    if (!existsSync(dir)) throw new Error("这个插件已经不在了。");
    const fingerprint = fingerprintOf(dirName);
    // requireConsent=false 是测试/受控装配的显式例外（没有 IPC 能改到它）。
    if (!requireConsent) return { required: false, approved: true, fingerprint };
    if (isUntouchedBuiltin(dirName)) return { required: false, approved: true, fingerprint };
    const approved = readConsents()[dirName]?.fingerprint === fingerprint;
    // 只有「允许过、这会儿又对不上」才谈「改了什么」；从没允许过的东西没有改动可言。
    const changes = approved ? undefined : (changesOf(dirName) ?? undefined);
    return {
      required: true,
      approved,
      fingerprint,
      ...(changes === undefined ? {} : { changes })
    };
  }

  function approveConsent(dirName: string): { fingerprint: string } {
    assertPluginDirName(dirName);
    if (!existsSync(join(options.pluginsDir, dirName))) throw new Error("这个插件已经不在了。");
    const fingerprint = fingerprintOf(dirName);
    // 先留快照再记指纹：下次指纹变了，才有「上次那一份」可比。
    const files = fileHashesOf(dirName);
    const map = readConsents();
    map[dirName] = { fingerprint, at: new Date().toISOString(), files };
    writeConsents(map);
    writeSnapshot(dirName);
    return { fingerprint };
  }

  /** 只许「插件目录的直接子目录名」：名字里带分隔符或点开头的一律拒。 */
  function assertPluginDirName(dirName: string): void {
    if (dirName.includes("/") || dirName.includes("\\") || dirName.startsWith(".")) {
      throw new Error("这不是一个插件目录名。");
    }
  }

  /** 停用清单落在插件目录**外面**的那一个文件里。 */
  function disabledPath(): string {
    return join(options.pluginsDir, DISABLED_FILE);
  }
  function readDisabled(): Set<string> {
    try {
      const parsed = JSON.parse(readFileSync(disabledPath(), "utf8")) as { disabled?: unknown };
      if (!Array.isArray(parsed.disabled)) return new Set();
      return new Set(parsed.disabled.filter((one): one is string => typeof one === "string"));
    } catch {
      // 读不到/坏了 = 什么都没停用。这是**保守方向**：宁可全开，不要用户以为停用了其实还在跑。
      return new Set();
    }
  }
  function isDisabled(dirName: string): boolean {
    return readDisabled().has(dirName);
  }
  /** 启用是「从清单里删掉它」，停用是「加进去」。停用清单为空时把文件删掉，别留一个空壳。 */
  function setDisabled(dirName: string, disabled: boolean): void {
    const next = readDisabled();
    if (disabled) next.add(dirName);
    else next.delete(dirName);
    if (next.size === 0) rmSync(disabledPath(), { force: true });
    else writeFileSync(disabledPath(), JSON.stringify({ disabled: [...next] }, null, 2), "utf8");
  }
  /**
   * 卸一个插件：删掉它整个目录。
   *
   * 【为什么不复用 mavis-trash 那类回收站】插件目录在**用户的** appData 下，
   * 而本函数跑在应用里，用户点「卸载」要的是立刻少一个工具，不是进回收站等他自己去清。
   * 内置插件被卸掉也没关系：下次启动 `seedBuiltinPlugins` 会重新种（这是恢复出厂那条路）。
   */
  function removePlugin(dirName: string): void {
    const dir = join(options.pluginsDir, dirName);
    // 只许删插件目录的**直接子目录**，且必须真的存在。
    // 名字里带路径分隔符的一律拒：否则 "../" 能把删的动作递到插件目录外面去。
    assertPluginDirName(dirName);
    if (!existsSync(dir)) throw new Error("这个插件已经不在了。");
    rmSync(dir, { recursive: true, force: true });
    // 授权记录跟着目录一起走：目录没了、清单里还留着一条指纹，将来同名插件会被
    // 悄悄当成「允许过」——这正是「允许的是这一份代码」最容易被绕过的地方。
    const consents = readConsents();
    if (consents[dirName] !== undefined) {
      delete consents[dirName];
      writeConsents(consents);
    }
    // 快照也得跟着走：留着它等于把「上一次允许的那份代码」留在盘上。
    rmSync(snapshotRoot(dirName), { recursive: true, force: true });
  }
  /**
   * 读一个插件的源码。只读、只读插件目录内，且限长。
   *
   * 【为什么限长】界面要摆「看一眼它写了什么」，一份三千行的插件源码能把浮层撑到视口外。
   * 截断时如实标 truncated——摆一半而不说，用户会以为那就是全部。
   */
  async function readSource(dirName: string): Promise<{ content: string; truncated: boolean }> {
    assertPluginDirName(dirName);
    const file = join(options.pluginsDir, dirName, "client.js");
    const full = readFileSync(file, "utf8");
    return full.length > SOURCE_MAX_CHARS
      ? { content: full.slice(0, SOURCE_MAX_CHARS), truncated: true }
      : { content: full, truncated: false };
  }
}

/**
 * 装配 `docs` service：插件读当前书的唯一入口。
 *
 * 【`read` 为什么必须走 `readDocFile` 而不自己 join 路径】
 * `readDocFile` 内部第一步就是 `assertSafeRelPath`：绝对路径、`..` 越界、空路径全被拒。
 * 这一层是**书目录边界**的执行点，所以判定只能有一份实现（铁律 6）。
 * 自己 `path.join(root, relPath)` 看着少两行，代价是插件递一个 `../../.ssh/id_rsa`
 * 就能读到书外的文件——而插件与主进程同权，这个门是唯一的一道。
 *
 * 【失败一律 null，不抛】
 * 插件拿到 null 会自己换个路径/说「没读到」，插件拿到 throw 会连带整个插件判定装失败。
 * 后者把「这一篇读不到」放大成「这个插件坏了」，是更大的谎。
 */
function createDocsService(book: PluginServiceOptions["book"]): DocsService {
  return {
    serviceName: "docs",
    bookTitle: () => book()?.title ?? null,
    list: (): readonly PluginDoc[] => {
      const current = book();
      if (current === null) return [];
      // 每一项都是**新对象**：直接把 DocRef 那份交出去，插件改一下就等于改了主进程持有的名稿清单。
      return current.docs.map((doc) => ({
        relPath: doc.relPath,
        title: doc.title,
        kind: doc.kind
      }));
    },
    async read(relPath) {
      const current = book();
      if (current === null) return null;
      try {
        return (await readDocFile(current.root, relPath)).content;
      } catch {
        // 路径非法、文件不存在、被占用——对插件是同一件事：这一篇读不到。
        return null;
      }
    }
  };
}

/**
 * 四条通道：列 / 停用启用 / 卸载 / 读源码（2026-10-07 批次 5-㉚）。
 *
 * 与技能市场同一条铁律：**渲染层只递安装名**，路径由主进程拼。
 * 传路径等于让渲染层决定读写哪，而渲染层是唯一不可信的一层（它跑在用户能改的文件里）。
 *
 * 【停用/启用/卸载之后一律重挂】
 * 「停用之后模型那一轮调不到」这句话要成立，重挂就不能省：不停重挂的话，
 * 用户点了停用、界面也变了，而工具还在表里——那是最坏的一种：界面说停了，实际没停。
 * 重挂的失败要如实回给界面，不许假装成功。
 */
export function registerPluginIpc(handle: Handler, plugins: PluginService): void {
  handleTrusted(handle, IPC_CHANNELS.pluginsList, async () => {
    await plugins.mountAll();
    return pluginListRows(plugins);
  });
  handleTrusted(handle, IPC_CHANNELS.pluginsToggle, async (_event, dirName, enabled) => {
    plugins.setDisabled(String(dirName), enabled !== true);
    await plugins.mountAll();
    return enabled === true
      ? `已启用「${dirName}」。`
      : `已停用「${dirName}」，这一轮它带的工具模型调不到了。`;
  });
  handleTrusted(handle, IPC_CHANNELS.pluginsUninstall, async (_event, dirName) => {
    const name = String(dirName);
    plugins.removePlugin(name);
    // 顺手把它从停用清单里摘掉：否则目录没了、清单里还留着一条幽灵。
    if (plugins.isDisabled(name)) plugins.setDisabled(name, false);
    await plugins.mountAll();
    return `已卸载「${name}」。`;
  });
  handleTrusted(handle, IPC_CHANNELS.pluginsSource, (_event, dirName) =>
    plugins.readSource(String(dirName))
  );
  handleTrusted(handle, IPC_CHANNELS.pluginsConsentDiff, (_event, dirName) =>
    plugins.consentDiff(String(dirName))
  );
  // 2026-11-26：允许之后**立刻重挂**，并把「挂上没有」如实回给界面——
  // 只回「已记录」等于让用户以为能力来了，而它可能因为别的原因仍然装不上。
  handleTrusted(handle, IPC_CHANNELS.pluginsConsent, async (_event, dirName) => {
    const name = String(dirName);
    plugins.approveConsent(name);
    await plugins.mountAll();
    const one = plugins.list().find((mounted) => mounted.name === name);
    return one?.ok === true
      ? `已允许「${name}」运行，它的工具已经挂上。`
      : `已允许「${name}」，但它没装上：${one?.reason ?? "挂载没有返回结果。"}`;
  });
}

/**
 * 列一张插件清单（**纯函数**，不碰 electron，所以能在单测里直接验）。
 *
 * 【这一段逐条排除的都是**应用自己写在插件目录里的文件**，不是「不像插件的东西」】
 * 真机第一版把它们当插件列了出来（探针 P530 量到两条：适配层 shim 与停用清单），
 * 于是用户看到「你有 4 个插件」而实际只有 2 个，另外两条他还停不掉、卸不掉。
 *
 * 三条判据，缺一不可：
 * ① 点开头的目录跳过——适配层与改写产物都在那儿（它们本来就该藏）。
 * ② 非目录跳过——停用清单那个 `.json` 由这条挡住。
 * ③ **要有入口文件**才算数，入口名复用 loader 的 `entryOf`——
 *   那是判定「什么算一个插件」的**唯一一份**实现，另写一份就会与装载时漂开。
 *   用户随手丢一个空目录进来，不给它一颗按了没反应的钮。
 *
 * 【为什么按「盘上有入口文件」列，而不按「这一轮挂没挂」】
 * 停用的插件这一轮压根没挂。按挂载筛会把它整条抹掉——而用户找的恰恰是
 * 「我停用了什么」。真机 P530 那条「已停用」分组就是靠这条才列得出来的。
 */
export function pluginListRows(plugins: PluginService): PluginListResult {
  const disabled = new Set(plugins.disabled());
  const mounted = new Map(plugins.list().map((one) => [one.name, one]));
  const builtin = new Map(BUILTIN_PLUGINS.map((one) => [one.dir, one]));
  const entries: PluginListResult["entries"] = readdirSync(plugins.pluginsDir()).flatMap(
    (dirName): PluginListResult["entries"] => {
      if (dirName.startsWith(".")) return [];
      if (!statSync(join(plugins.pluginsDir(), dirName)).isDirectory()) return [];
      if (entryOf(join(plugins.pluginsDir(), dirName)) === null) return [];
      const one = mounted.get(dirName);
      const isOff = disabled.has(dirName);
      // 授权状态现算：盘上刚被改过的插件，这一列立刻就能看出「指纹变了、要重新允许」。
      // 算不出来（权限/竞态）按「需要允许」处理——保守方向永远是多问一次，不是默认放行。
      let consent: PluginConsent;
      try {
        consent = plugins.consentOf(dirName);
      } catch {
        consent = { required: true, approved: false, fingerprint: "" };
      }
      const needsConsent = consent.required && !consent.approved;
      return [
        {
          dirName,
          title: one?.name ?? dirName,
          toolNames: one?.ok === true ? [...one.toolNames] : [],
          // 停用的、等授权的、装不上的**是三回事**，界面上要分开摆（面板的分组），
          // 所以这里给的理由也不同：停用说「你停的」，等授权说「还没点头」，装不上说「它自己没装上」。
          ok: needsConsent ? false : (one?.ok ?? false),
          reason: isOff
            ? "你停用了它，这一轮没挂。"
            : needsConsent
              ? CONSENT_REASON
              : one?.ok === true
                ? ""
                : (one?.reason ?? "这一轮没挂它。"),
          builtin: builtin.has(dirName),
          version: builtin.get(dirName)?.version ?? 0,
          disabled: isOff,
          needsConsent,
          fingerprint: consent.fingerprint,
          // 「改了什么」只在等授权那一档有意义：已允许的指纹一致、没有改动可谈。
          consentChanges: needsConsent ? (consent.changes ?? null) : null
        }
      ];
    }
  );
  return { entries, listed: true };
}

/** 插件的 JSON Schema 子集 → ChatToolSpec 要的 parameters。 */
function toSpecParameters(schema: ToolDefinition["parameters"]): ChatToolSpec["parameters"] {
  const base = {
    type: schema.type,
    ...(schema.description === undefined ? {} : { description: schema.description })
  };
  switch (schema.type) {
    case "array":
      return { ...base, items: toSpecParameters(schema.items) };
    case "object":
      return {
        ...base,
        properties: Object.fromEntries(
          Object.entries(schema.properties).map(([key, value]) => [key, toSpecParameters(value)])
        )
      };
    case "string":
      return { ...base, ...(schema.enum === undefined ? {} : { enum: [...schema.enum] }) };
    default:
      return base;
  }
}

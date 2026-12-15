/**
 * DSH 插件的 IPC（2026-12-14）。
 *
 * 【它管的是哪一套】应用自有的 DSH profile 里的**外部 bundle**：由 DSH 的 `pluginManager`
 * 用 pnpm 装、卸，由 profile 的层叠挂载。与 `plugin-service.ts` 那一套（本仓插件目录 +
 * `client.js`）并行存在，互不相干——两边都能装插件，但装到的地方与生效方式完全不同。
 *
 * 【为什么这一层只做翻译】装什么、装到哪、失败怎么回滚、要不要重启才生效，全由 DSH 的
 * 插件管理器判。主进程这边只做三件事：把渲染层递来的一个字符串转手、把 DSH 的错误码翻成
 * 中文、在没有 pnpm 的时候给一句人话（而不是让用户对着 `spawn pnpm ENOENT` 发愣）。
 */
import { existsSync } from "node:fs";
import path from "node:path";
import {
  IPC_CHANNELS,
  type DshPluginChange,
  type DshPluginList,
  type DshPluginRow
} from "@mochen/contracts";
import type { DshBundleInfo, DshChangeResult, DshHost } from "@mochen/dsh-host";
import { handleTrusted } from "./ipc-guard.js";

/** 与 plugin-service.ts 同款：只用来登记通道，不直接依赖 electron。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/**
 * DSH 的 `ManagementError.code` → 一句中文。
 *
 * 【为什么翻而不是原样透出】那些码是 DSH 的协议词汇（`not-bundle` / `stale-approval` …），
 * 对用户等于一串英文；而码背后的含义是稳定的，翻一次就能一直用。认不出来的码也不吞掉，
 * 后面把原名带上——那样至少能在 DSH 的 issue 里搜得到。
 */
const ERROR_TEXT: Record<string, string> = {
  "management-required": "这一条只能从 DSH 官方那一侧管理，应用改不了。",
  unaddressable: "这一条找不到对应位置，改不了。",
  "unknown-plugin": "这个 profile 里没有它。",
  "invalid-spec": "这不像一个包名、仓库地址或本地目录。",
  "already-installed": "它已经装上了。",
  "ambiguous-install": "这一句 spec 指到不止一个包，写全一点（包名或完整仓库地址）。",
  "not-bundle": "这个包装上了，但它没有声明 dsh.bundle，profile 挂不出任何东西。",
  "not-removable": "这一条不能从应用里卸（官方基础层或正被内核用着）。",
  "stop-profile": "要先把内核停下来才能改这一条。",
  "bundle-in-use": "它正被内核用着，现在卸不了。",
  "stale-approval": "这次安装要重新确认一次脚本权限。",
  "incompatible-version": "它的 DSH 版本要求与内置内核对不上。",
  "unsupported-platform": "它的平台要求与本机不符。",
  "unexpected-package": "这次装进来的不是它本身，已经回滚。",
  "operation-error": "pnpm 那一步没成功。"
};

/** 没有 pnpm 时的那一句。装和卸都要它——两条都是 pnpm 在跑。 */
const PNPM_MISSING =
  "找不到 pnpm：DSH 插件是用它装包的。装上 pnpm（或把 MOCHEN_PNPM 指到 pnpm 上）之后重启应用再试。";

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * pnpm 在不在：`MOCHEN_PNPM` 先答（它是一份显式指定），没有就扫 PATH。
 *
 * 【为什么先看 MOCHEN_PNPM】它由 `dsh-host-boot.ts` 在起内核时插进 PATH 最前面，
 * 所以这里答「有」的时候，DSH 的插件管理器也一定找得到同一份。反过来，
 * 这个环境变量指向一个不存在的文件时诚实地说「没有」，而不是让 pnpm 自己抛一句英文。
 */
export function resolvePnpm(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env.MOCHEN_PNPM;
  if (explicit !== undefined && explicit.trim() !== "") {
    return existsSync(explicit) ? explicit : null;
  }
  const dirs = (env.PATH ?? "").split(path.delimiter).filter((one) => one !== "");
  const names = process.platform === "win32" ? ["pnpm.cmd", "pnpm.exe", "pnpm.bat"] : ["pnpm"];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/** 码 + 诊断 → 一句中文；没问题时是空串。 */
function problemOf(code: string, diagnostic: string): string {
  if (code === "") return "";
  const text = ERROR_TEXT[code] ?? `DSH 那边报了一个没能认出来的错（${code}）。`;
  return diagnostic === "" ? text : `${text}（${diagnostic}）`;
}

function rowOf(one: DshBundleInfo): DshPluginRow {
  return {
    name: one.name,
    version: one.version,
    description: one.description,
    official: one.official,
    installed: one.installed,
    enabled: one.enabled,
    removable: one.removable,
    problem: problemOf(one.errorCode, one.errorDiagnostic)
  };
}

/** pnpm 输出里最后一行非空文本：真正的错通常在这一行，前面全是进度。 */
function lastLineOf(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return lines.at(-1) ?? "";
}

function failureOf(result: DshChangeResult): string {
  const mapped = problemOf(result.errorCode, result.errorDiagnostic);
  if (mapped !== "") return mapped;
  const tail = lastLineOf(result.output);
  return tail === "" ? "DSH 没有给出原因。" : tail;
}

/**
 * 一次 `ChangeResult` → 渲染层要的那句回执。
 *
 * 【`changed` 不当成成败判据】「没改」在 DSH 那边也可能是合法结局（这一条本来就对），
 * 真正说话的是 `application`：`failed` 才是失败。把「没改」当失败会让一次成功的
 * 幂等安装显示成红的。
 */
function changeReply(result: DshChangeResult, target: string): DshPluginChange {
  const name = result.bundle === "" ? target : result.bundle;
  const version = result.version === "" ? "" : ` ${result.version}`;
  if (result.application === "cancelled") {
    return { ok: false, message: `「${name}」这次改动被取消了，profile 的文件已经恢复。` };
  }
  if (result.application === "failed" || result.errorCode !== "") {
    return { ok: false, message: `没成（${target}）：${failureOf(result)}` };
  }
  const what = result.stage === "remove" ? `已经卸掉「${name}」` : `已经装好「${name}」${version}`;
  if (result.application === "restart-required") {
    return { ok: true, message: `${what}：重启应用之后才会挂上（这个 profile 不热载）。` };
  }
  if (result.application === "overridden") {
    return { ok: true, message: `${what}，但它的层被 profile 自己的 patch 盖住了，这一轮不生效。` };
  }
  return { ok: true, message: `${what}。` };
}

/**
 * 三条通道：列 / 装 / 卸。
 *
 * 【列无参、装只收 spec、卸只收包名】与插件那六条同一条铁律：渲染层递不了路径，
 * 也就没有第二种写盘通路。spec 本身由 DSH 的 `parseInstallSpec` 判，这里不抄第二份。
 */
export function registerDshPluginIpc(handle: Handler, host: DshHost): void {
  handleTrusted(handle, IPC_CHANNELS.dshPluginsList, async (): Promise<DshPluginList> => {
    try {
      // 内核可能被「免费模型」开关关着：插件清单从 profile 读，按需把它拉起来（已起时是空操作）。
      await host.start();
      const rows = (await host.listPlugins()).map(rowOf);
      return { ok: true, rows, message: "" };
    } catch (error) {
      // 「列不出来」与「一个都没有」是两件事：前者带一句话，后者是 ok 的空表。
      return { ok: false, rows: [], message: `DSH 插件清单没有列出来：${reasonOf(error)}` };
    }
  });
  handleTrusted(
    handle,
    IPC_CHANNELS.dshPluginsInstall,
    async (_event, spec): Promise<DshPluginChange> => {
      const wanted = String(spec).trim();
      if (resolvePnpm() === null) return { ok: false, message: PNPM_MISSING };
      try {
        await host.start();
        return changeReply(await host.installPlugin(wanted), wanted);
      } catch (error) {
        return { ok: false, message: `没装上「${wanted}」：${reasonOf(error)}` };
      }
    }
  );
  handleTrusted(
    handle,
    IPC_CHANNELS.dshPluginsRemove,
    async (_event, name): Promise<DshPluginChange> => {
      const bundle = String(name).trim();
      if (resolvePnpm() === null) return { ok: false, message: PNPM_MISSING };
      try {
        await host.start();
        return changeReply(await host.removePlugin(bundle), bundle);
      } catch (error) {
        return { ok: false, message: `没卸掉「${bundle}」：${reasonOf(error)}` };
      }
    }
  );
}

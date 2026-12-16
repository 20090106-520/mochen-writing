/**
 * 「免费模型」开关（2026-12-16）。
 *
 * 【它管什么】用户要的是一句话：用免费模型的时候打开，不用的时候关掉、换回别的模型。
 * 这一枚开关把三件事绑成同一个动作——
 *   开：起 DSH 内核（本机网关 `OFM_BASE_URL` 就监听在它上面）→ 确保存在那条网关连接 →
 *       把启用中的档案切到它名下（记得先前启用的是哪一条，关的时候切回去）；
 *   关：停内核（网关与 18900 端口一起放掉）→ 把先前那条别的模型切回来。
 *
 * 【判据只在主进程】「开没开」以盘上的配置为准：启用中的档案是不是挂在 Our Free Model
 * 网关那条连接上。渲染层只递一个布尔值——地址、连接、档案全由主进程按存储自己认。
 *
 * 【启动不盲目起内核】应用起来时只有「启用中的就是免费模型」才自动把内核拉起来；
 * 否则网关先歇着，等用户真去拨开关（或 DSH 插件页按需拉起）。
 */
import {
  CUSTOM_PROVIDER_ID,
  IPC_CHANNELS,
  OFM_BASE_URL,
  type FreeModelStatus,
  type FreeModelSwitchResult,
  type ProviderConnectionView,
  type ProviderView
} from "@mochen/contracts";
import type { DshHost, DshHostStatus } from "@mochen/dsh-host";
import { handleTrusted } from "./ipc-guard.js";
import type { ProviderSettings } from "./provider-settings.js";
import { closeDshUiView } from "./dsh-ui-view.js";
import { registerFreeModelApiIpc } from "./free-model-api.js";

/** 与 `dsh-plugin-ipc.ts` 同款：只用来登记通道，不直接依赖 electron。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/** 网关一时给不出模型清单时的兜底名（插件免费车道里那条 DeepSeek）。 */
const FALLBACK_MODEL = "deepseek-v4.1-flash-free";

/** 拨开关前启用着的那条别的模型：关的时候原样切回去。只在这一次进程内记得。 */
let previousProfileId: string | null = null;
/** 上一次用过的免费模型名：再次打开时优先切回它，而不是又建一条。 */
let lastFreeModel = "";

/** 开关与自动拉起串成一条队：拨得快也不会两趟 start/stop 交叠。 */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

function normalized(baseURL: string): string {
  return baseURL.trim().replace(/\/+$/, "");
}

/** 这一条连接是不是指向 Our Free Model 网关（尾斜杠不算差别）。 */
function isOfmConnection(connection: ProviderConnectionView): boolean {
  return normalized(connection.baseURL) === OFM_BASE_URL;
}

/** 网关这次起来后给的模型清单里挑一个默认的：先认 DeepSeek，再认名字带 free 的，再退第一条。 */
function defaultModelOf(status: DshHostStatus): string {
  const models = status.providers.flatMap((provider) => provider.models);
  if (models.includes(FALLBACK_MODEL)) return FALLBACK_MODEL;
  const free = models.find((model) => /free/i.test(model));
  return free ?? models[0] ?? FALLBACK_MODEL;
}

async function statusOf(
  host: DshHost | null,
  settings: ProviderSettings
): Promise<FreeModelStatus> {
  let view: ProviderView | null = null;
  try {
    view = await settings.view();
  } catch {
    // 读不到配置就当没开：状态条宁可说「没开」，也不冒充在用免费模型。
  }
  const ofmIds = new Set((view?.connections ?? []).filter(isOfmConnection).map((one) => one.id));
  const enabled = view?.profiles.find((profile) => profile.enabled) ?? null;
  const on = enabled !== null && ofmIds.has(enabled.connectionId);
  const running = host?.status().running === true;
  const message = on
    ? running
      ? `免费模型在用：写作轮走 ${OFM_BASE_URL}（${enabled?.model ?? ""}）。`
      : "免费模型开着，但网关此刻没在跑：把开关关掉再打开一次。"
    : running
      ? "免费模型没开：写作轮用的是别的模型；本机 DSH 网关此刻在跑（DSH 插件页需要它）。"
      : "免费模型没开：写作轮用的是别的模型，本机网关也歇着。";
  return {
    on,
    running,
    baseUrl: OFM_BASE_URL,
    model: on ? (enabled?.model ?? "") : "",
    message
  };
}

async function turnOn(host: DshHost, settings: ProviderSettings): Promise<FreeModelSwitchResult> {
  const booted = await host.start();
  if (!booted.running) {
    return {
      ok: false,
      status: await statusOf(host, settings),
      message: `免费模型网关没起来：${booted.reason ?? "原因见日志里 [DSH] 那几行。"}`
    };
  }
  let view = await settings.view();
  // 先把「原本启用中的那条别的模型」记下来：关的时候要切回它。
  const enabled = view.profiles.find((profile) => profile.enabled) ?? null;
  const known = new Set(view.connections.filter(isOfmConnection).map((one) => one.id));
  if (enabled !== null && !known.has(enabled.connectionId)) previousProfileId = enabled.id;

  let connectionId = view.connections.find(isOfmConnection)?.id ?? "";
  if (connectionId === "") {
    const saved = await settings.saveConnection({
      providerId: CUSTOM_PROVIDER_ID,
      baseURL: OFM_BASE_URL,
      authHeader: "bearer",
      thinkingWire: "standard",
      // 本机网关不需要密钥：留空（provider-client 空串不发 Authorization 头）。
      apiKey: ""
    });
    connectionId = saved.connectionId;
    view = await settings.view();
  }
  const existing = view.profiles.filter((profile) => profile.connectionId === connectionId);
  let model: string;
  if (existing.length > 0) {
    const pick = existing.find((profile) => profile.model === lastFreeModel) ?? existing[0]!;
    model = pick.model;
    await settings.enableProfile(pick.id, true);
  } else {
    model = defaultModelOf(booted);
    await settings.upsertProfile({ model, connectionId });
  }
  lastFreeModel = model;
  return {
    ok: true,
    status: await statusOf(host, settings),
    message: `免费模型打开了：写作轮走 ${OFM_BASE_URL}（${model}）；关掉会切回你原来的模型。`
  };
}

async function turnOff(host: DshHost, settings: ProviderSettings): Promise<FreeModelSwitchResult> {
  // 内嵌页面靠网关那棵树活着：先收起视图，再停内核，免得留一块连不回去的白板。
  closeDshUiView();
  await host.stop();
  const view = await settings.view();
  const ofmIds = new Set(view.connections.filter(isOfmConnection).map((one) => one.id));
  const others = view.profiles.filter((profile) => !ofmIds.has(profile.connectionId));
  const restore = others.find((profile) => profile.id === previousProfileId) ?? others[0] ?? null;
  const enabled = view.profiles.find((profile) => profile.enabled) ?? null;
  if (restore !== null) {
    await settings.enableProfile(restore.id, true);
  } else if (enabled !== null && ofmIds.has(enabled.connectionId)) {
    // 一条别的模型都没配过：把免费那条停掉，界面如实显示「还没配模型」，不假装还开着。
    await settings.enableProfile(enabled.id, false);
  }
  previousProfileId = null;
  return {
    ok: true,
    status: await statusOf(host, settings),
    message:
      restore !== null
        ? `免费模型关掉了：网关已停，写作轮切回 ${restore.model}。`
        : "免费模型关掉了：网关已停。你还没配过别的模型，去模型设置里加一条就能用别的模型。"
  };
}

async function switchOf(
  host: DshHost | null,
  settings: ProviderSettings,
  on: boolean
): Promise<FreeModelSwitchResult> {
  if (host === null) {
    return {
      ok: false,
      status: await statusOf(host, settings),
      message: "DSH 内核没装配起来（原因见日志里 [DSH] 那几行），免费模型用不了。"
    };
  }
  return on ? turnOn(host, settings) : turnOff(host, settings);
}

/** 两条通道：读状态（无参）/ 拨开关（一个布尔值）。 */
export function registerDshFreeModelIpc(
  handle: Handler,
  host: DshHost | null,
  settings: ProviderSettings
): void {
  handleTrusted(handle, IPC_CHANNELS.dshFreeModelStatus, () => statusOf(host, settings));
  handleTrusted(handle, IPC_CHANNELS.dshFreeModelSwitch, (_event, on) =>
    enqueue(() => switchOf(host, settings, on === true))
  );
  // 免费模型原生页面的数据与动作（2026-12-16）：白名单端点由主进程现判，地址与鉴权不出主进程。
  registerFreeModelApiIpc(handle, host);
  // 启动时按配置决定亮不亮：只有启用中的就是免费模型才把内核拉起来，否则等用户拨开关。
  void enqueue(async () => {
    if (host === null) return;
    const view = await settings.view();
    const ofmIds = new Set(view.connections.filter(isOfmConnection).map((one) => one.id));
    const enabled = view.profiles.find((profile) => profile.enabled) ?? null;
    if (enabled !== null && ofmIds.has(enabled.connectionId)) {
      lastFreeModel = enabled.model;
      await host.start();
    }
  }).catch(() => undefined);
}

import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";
import type {
  ConnectionDraft,
  ModelCapability,
  ModelListQuery,
  ModelListResult,
  ProfileDraft,
  ProviderView,
  QuotaResult,
  ThinkingLevel,
  ThinkingWire,
  VerifyResult
} from "@mochen/contracts";
import {
  capabilityOf,
  defaultThinkingLevelOf,
  effectiveContextWindowOf,
  thinkingLevelsOf
} from "@mochen/contracts";
import { presentableProviderError } from "../utils/provider-error";
import { modelSwitchDraft } from "../utils/model-switch";
import { useAgentStore } from "./useAgentStore";

function toReason(caught: unknown): string {
  return presentableProviderError(caught instanceof Error ? caught.message : String(caught));
}

/**
 * 额度自动轮询的间隔。
 *
 * 余额不是秒级变化的量，1 分钟足够「实时」；再密只会白白给上游加压，
 * 而每一次都要拿密钥出网——这条通道没有缓存，频率就是成本。
 */
const QUOTA_POLL_MS = 60_000;

/**
 * 模型配置在渲染层的唯一真身（#104；2026-10-06 批次 5-⑤ 改成多连接并存）。
 *
 * 输入区的「模型 ▾」、模型面板、切模型这三条通路读同一个 `view`。
 * 明文密钥不经过这里：草稿里的 apiKey 只往主进程送，回来的视图只有掩码。
 *
 * **地址与密钥不再是全局一份**：每条连接（一家供应商）各带各的，档案挂在某条连接上。
 * 「同时存着 DeepSeek 和 OpenAI、随时切」是这轮改动的目的。
 *
 * **体检结果不进 view**：view 是「盘上有什么」，出网是「现在连不连得上」，两件事分开存。
 * 把体检结果混进 view 会逼着每次读设置都出网一次——那既慢又会在离线时把设置页卡住。
 */
export const useProviderStore = defineStore("provider", () => {
  const view = ref<ProviderView | null>(null);
  const error = ref("");
  /** null = 这一版配置下还没拉过列表；换过地址或被强制刷新时会回到 null。 */
  const models = ref<ModelListResult | null>(null);
  const modelsLoading = ref(false);
  const switching = ref(false);
  /**
   * 「当前模型的能力」正在写回（2026-11-21）。
   *
   * **与 `switching` 分开**：那条说的是「正在写回**模型名**」，
   * 这一条说的是「正在写回**这个模型的设置**」——两件事在同一块浮层里，
   * 共用一句话就会有一半是假的（写窗口时闪「正在写回模型名…」）。
   */
  const capabilityWriting = ref(false);
  /**
   * 「这一轮切模型」这一次尝试的失败理由（空串 = 没失败）。
   *
   * 与 `error` 分开是**因为消费者不同**：`error` 给模型设置页（整页范围的读），
   * 这一个给输入卡那个下拉浮层——浮层关着的时候用户在设置页，反过来也一样，
   * 同一个字段铺到两边会露出与当前操作无关的旧理由。
   * 摆出来的是**同一句话**（不是第二份文案）：`switchModel` 把 `error` 原样搬过来。
   *
   * 2026-10-08 真机：这个字段不存在的时候，切换失败在浮层里**一个字都没有**——
   * 点一行、chip 不变、浮层不关、屏上毫无动静（这正是用户报的「不能切换模型」）。
   */
  const switchError = ref("");
  /** 每条连接的体检结果（软校验，见 `providerVerify`）。 */
  const verify = ref<Record<string, VerifyResult>>({});

  /* ─────────────────── 模型额度（2026-12-05） ─────────────────── */

  /**
   * 当前连接剩下的额度。
   *
   * **为什么按连接存而不是全局一份**：额度是账号的事实，换一家供应商就是另一个账号，
   * 沿用上一家的数字等于把别人的余额安在自己头上。
   *
   * **为什么不进 `view`**：与体检结果同理——view 是「盘上有什么」，额度是「出网才知道」，
   * 混进去会逼着每次读设置都出网一次，离线时把设置页卡住。
   */
  const quota = ref<Record<string, QuotaResult>>({});
  const quotaLoading = ref(false);
  /** 只让最新那次轮询收结果：切连接/换模型时慢的那一趟回来不能覆盖新的。 */
  let quotaTicket = 0;
  let quotaTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * 拉一次当前连接的额度。
   *
   * 没启用模型时直接不拉：主进程那边根本没有「当前连接」可查，
   * 硬拉只会换回一句「没启用」，然后被当成额度异常摆到界面上。
   */
  async function loadQuota(): Promise<void> {
    const connectionId = activeConnectionId.value;
    if (connectionId === "") return;
    const ticket = ++quotaTicket;
    quotaLoading.value = true;
    try {
      const result = await window.mochen.providerQuota(connectionId);
      if (ticket !== quotaTicket) return;
      quota.value = { ...quota.value, [connectionId]: result };
    } catch (caught) {
      if (ticket !== quotaTicket) return;
      // IPC 层本身被拒（通道没注册之类）才走到这里；主进程的业务失败已经收成 state/reason 了。
      quota.value = {
        ...quota.value,
        [connectionId]: {
          state: "unreachable",
          reason: toReason(caught),
          checkedAt: new Date().toISOString()
        }
      };
    } finally {
      if (ticket === quotaTicket) quotaLoading.value = false;
    }
  }

  /**
   * 开始自动拉额度（用户要的「实时」就是这一条）。
   *
   * **为什么是定时轮询而不是等事件**：额度是上游账号的余额，应用里没有任何一个动作能让它变，
   * 只能去问。不问就永远是打开那一刻的旧数字。
   *
   * **为什么先拉一次再起定时器**：用户点开浮层那一下就要看到数，不能等第一个周期。
   *
   * **为什么失败不重试到炸**：拉不到额度不影响写作，轮询继续走即可，
   * 慢的是上游那侧，不该让它把界面拖住。
   */
  function startQuotaPolling(intervalMs = QUOTA_POLL_MS): void {
    if (quotaTimer !== null) return;
    void loadQuota();
    quotaTimer = setInterval(() => void loadQuota(), intervalMs);
  }

  /** 停轮询。组件卸载时必须调，否则定时器会跟着已经不存在的界面一直跑。 */
  function stopQuotaPolling(): void {
    if (quotaTimer === null) return;
    clearInterval(quotaTimer);
    quotaTimer = null;
  }

  /** 当前连接那一份额度（没拉过就是 null，界面上据此决定摆「—」还是摆数字）。 */
  const activeQuota = computed<QuotaResult | null>(
    () => quota.value[activeConnectionId.value] ?? null
  );

  /** 启用中那条模型档案。**找它的动作只在这里发生一次**（下面三个 computed 都从它派生）。 */
  const enabledProfile = computed(
    () => view.value?.profiles.find((profile) => profile.enabled) ?? null
  );
  /** 发请求用的模型 = 启用中那条档案；一条都没启用就是空串（configured 判定它）。 */
  const modelLabel = computed(() => enabledProfile.value?.model ?? "");
  /** 判的是「有没有一个能发出去的模型名」，不是「读没读到视图」。 */
  const configured = computed(() => modelLabel.value !== "");
  /**
   * 启用中那条模型**自己那条连接**的 id。
   *
   * 「切模型」要把它一起发下去（ProfileDraft = 模型名 + 走哪条连接），而它跟
   * `activeBaseURL` 读的是同一条事实——所以两者从同一个 `enabledProfile` 派生，
   * 不许各自再 find 一遍（那是同一件事的第二份实现）。
   */
  const activeConnectionId = computed(() => enabledProfile.value?.connectionId ?? "");
  /**
   * 启用中那条连接把「深度」在线上叫什么（Agnes 那类端点叫 xhigh）。
   * chip 的提示要报真实出站值，而它属于**连接**——一条都没启用时回落成通用档。
   */
  const activeThinkingWire = computed<ThinkingWire>(
    () => connectionOf(activeConnectionId.value)?.thinkingWire ?? "standard"
  );

  /**
   * 连接一变就立刻拉一次额度（2026-12-05 真机反馈）。
   *
   * 【为什么必须有这一条】`startQuotaPolling` 只在挂载时拉一次，而那一刻 provider 视图
   * 往往还没读回来，`activeConnectionId` 是空的 ⇒ `loadQuota` 早退 ⇒ 界面挂着「未获取」，
   * 要等下一个 60 秒周期才补上。用户看到的就是「明明配好了却显示无法获取」。
   * watch 保证视图一到位、或用户切换模型/连接时，额度立刻跟上。
   *
   * 只在轮询已开启（有界面宿主）时才拉：没挂载时不该替用户出网。
   */
  watch(activeConnectionId, (connectionId) => {
    if (connectionId !== "" && quotaTimer !== null) void loadQuota();
  });

  /* ─────────────────── 模型级能力（2026-11-21） ─────────────────── */

  /**
   * 当前模型在**能力表**里那一格（不知道就是 null）。
   *
   * 它回答两件事：这个模型的上游窗口多大、它认哪几档思考深度。
   * 表是手写的**事实集**（对着厂商文档抄的），不是从 `/models` 推出来的——
   * 上游那份接口不给这些，猜出来的就是编，编出来的会让占用条的分母说谎。
   */
  const activeCapability = computed<ModelCapability | null>(() => capabilityOf(modelLabel.value));

  /**
   * 当前模型认的思考档集合。
   *
   * **空数组 ≠ 通用四档**：空数组是「这个模型不认 `reasoning_effort`」
   * （百炼用 `enable_thinking`、智谱与 MiMo 用 `thinking.type`、gpt-4o 根本不是推理模型），
   * 界面对它把思考那一枚置灰并说明原因，而不是摆一个按下去没反应的东西。
   */
  const activeThinkingLevels = computed<readonly ThinkingLevel[]>(() =>
    thinkingLevelsOf(modelLabel.value)
  );

  /**
   * 当前模型**自己那一档**（档案上存的 ⇒ 没有就用该模型的默认档）。
   *
   * 「每模型一档，切模型带着走」的那一份：切到另一个模型时读的是新模型这一格。
   * MiniMax-M3.1-Flash 的默认档是 `max`（官方：省略时默认 max）。
   */
  const activeThinkingLevel = computed<ThinkingLevel>(
    () => enabledProfile.value?.thinkingLevel ?? defaultThinkingLevelOf(modelLabel.value)
  );

  /**
   * 当前模型的**有效上下文窗口**（档案填过 ⇒ 能力表 ⇒ 连接级）。
   *
   * 判据在 contracts 的 `effectiveContextWindowOf` 一处：主进程算预算、界面显示
   * 同一个数，两边不许各算一遍。
   */
  const activeContextWindow = computed<number | undefined>(() =>
    effectiveContextWindowOf({
      model: modelLabel.value,
      profileContextWindow: enabledProfile.value?.contextWindow,
      connectionContextWindow: connectionOf(activeConnectionId.value)?.contextWindow
    })
  );

  /**
   * 把运行态的思考档换成**当前模型自己那一档**（2026-11-21）。
   *
   * 切模型、读配置之后都要过这一下：不然输入卡上那枚 chip 显示的还是上一个模型的档，
   * 而这一轮发出去的档位也跟着错。
   */
  function adoptActiveThinkingLevel(): void {
    useAgentStore().adoptThinkingLevel(activeThinkingLevel.value);
  }

  /**
   * 写当前模型的**两格能力**（窗口 / 思考档），落到档案上（模型级）。
   *
   * 走的是 `profileUpsert` 那条已有通路（同连接同名幂等）：不新造一条 IPC，
   * 也不新造一份「模型能力表」——能力只存在档案里。
   */
  async function setModelCapability(patch: {
    contextWindow?: number | null;
    thinkingLevel?: ThinkingLevel | null;
  }): Promise<boolean> {
    const outcome = modelSwitchDraft(activeConnectionId.value, modelLabel.value);
    if (!outcome.ok) {
      error.value = outcome.reason;
      // 失败必须看得见：这块浮层只摆 `switchError`（`error` 给设置页，浮层里看不见）。
      switchError.value = outcome.reason;
      return false;
    }
    // **不动 `switching`**：那是「正在写回模型名」的标记，这一刀写的是模型自己的设置。
    // 共用一个标记 ⇒ 写窗口时屏幕上闪「正在写回模型名…」，那是一句与当前动作无关的假话。
    capabilityWriting.value = true;
    switchError.value = "";
    try {
      view.value = await window.mochen.profileUpsert({ ...outcome.draft, ...patch });
      error.value = "";
      // 档位改了 ⇒ 运行态跟着换（否则 chip 与实际发出去的值对不上）。
      if (patch.thinkingLevel !== undefined) adoptActiveThinkingLevel();
      return true;
    } catch (caught) {
      error.value = toReason(caught);
      // 同样搬进浮层看得到的那个通道：写档位失败而屏上零解释，就是「点了没反应」。
      switchError.value = error.value;
      return false;
    } finally {
      capabilityWriting.value = false;
    }
  }

  /**
   * 启用中那条模型**自己那条连接**的地址（空串 = 没有启用中的模型，或那条连接已被删）。
   *
   * **2026-10-06 真机逮到的假提示**：输入卡那枚模型 chip 过去问的是 `provider.view?.baseURL`，
   * 而 `ProviderView` 里**根本没有 `baseURL` 这个字段**（只有 `connections` 与 `profiles`）——
   * 于是它恒为 `undefined`，`?? ''` 变成空串，chip 于是**永远**说
   * 「配置里还没有 API 地址……此刻拉不到名单」。哪怕配置完全正确也一样。
   * 与「把 TLS 证书失败说成地址填错」是同一类病：控件的提示在说自己都不信的话。
   *
   * 走连接才是对的：地址是**连接**的属性，模型档案只是挂在某条连接下。
   * 判定放这里（不在模板里写 `?? ''`）是铁律——`modelLabel` 也走的是同一份「找启用中那条」。
   */
  const activeBaseURL = computed(() => {
    const enabled = enabledProfile.value;
    if (enabled === null) return "";
    return connectionOf(enabled.connectionId)?.baseURL ?? "";
  });

  function connectionOf(connectionId: string) {
    return view.value?.connections.find((connection) => connection.id === connectionId) ?? null;
  }

  async function refresh(): Promise<void> {
    try {
      view.value = await window.mochen.providerView();
      error.value = "";
      // 读回来的档案带的是**当前模型自己那一档**思考档 ⇒ 运行态跟着换。
      // 少了这一下，应用一启动，输入卡上那枚 chip 显示的还是「关闭」，
      // 而实际该模型（例如 MiniMax-M3.1-Flash）默认是 `max`。
      adoptActiveThinkingLevel();
    } catch (caught) {
      // 读失败不等于配置变了：留着上一次已知的视图，只把这一轮的错误摆出来。
      error.value = toReason(caught);
    }
  }

  /**
   * 新建或改一条连接。**不删旧连接**——切供应商是「再加一条」，不是「把原来那条改掉」，
   * 否则用户只是临时想用另一家，却把自己配好的那家弄丢了。
   *
   * 回执是**刚存那条的 id**（失败为 null）。调用方要拿它去挂模型、去做体检，
   * 别自作聪明回头按地址在 view 里认：同地址的两条连接并存时那必然认错。
   */
  async function saveConnection(draft: ConnectionDraft): Promise<string | null> {
    try {
      const saved = await window.mochen.providerSave(draft);
      view.value = saved;
      error.value = "";
      models.value = null;
      // 改过的连接要清掉旧体检结果：它现在的地址/密钥与刚存进去的可能完全不同，
      // 摆着上一次「连得上」等于骗人。
      if (draft.connectionId !== undefined) {
        const next = { ...verify.value };
        delete next[draft.connectionId];
        verify.value = next;
      }
      return saved.connectionId;
    } catch (caught) {
      error.value = toReason(caught);
      return null;
    }
  }

  async function removeConnection(connectionId: string): Promise<void> {
    try {
      view.value = await window.mochen.providerConnectionRemove(connectionId);
      error.value = "";
      const next = { ...verify.value };
      delete next[connectionId];
      verify.value = next;
    } catch (caught) {
      error.value = toReason(caught);
    }
  }

  /**
   * query = 对话框里还没保存的草稿：带草稿就绕过缓存现拉一把；
   * 不带草稿（输入卡「模型 ▾」）走启用中那条。
   *
   * **丢弃过期回包**：边打边拉会同时在飞两个请求（地址框失焦那一个还没密钥、
   * 防抖那一个已经带上了密钥）。谁先回谁说了算的话，先发的那个慢一拍回来
   * 就会把后发的正确结果盖掉——界面上于是挂着一句「密钥无效」，
   * 而密钥其实是对的。2026-10-06 真机上就是这么撞出来的（两次跑出来一次空一次 12 个）。
   */
  let modelsTicket = 0;

  async function loadModels(
    force = false,
    query?: ModelListQuery,
    background = false
  ): Promise<void> {
    if (query === undefined && models.value !== null && !force) return;
    const ticket = ++modelsTicket;
    modelsLoading.value = true;
    try {
      const result = await window.mochen.listModels(query);
      if (ticket !== modelsTicket) return; // 已经有更新的请求了，这包不要了
      // 失败理由在进门时剥壳（经 toReason → presentableProviderError 唯一真身）：主进程收进
      // reason 的 credential/配置错误带英文括注，对话框与输入卡浮层两个消费方不该各自再剥。
      // 后台预拉失败**不落缓存**：启动时的网络抖动不该把「拉不到名单」钉死在缓存里，
      // 用户真正点开下拉时（loadModels 不带 force）还要再试一次。
      models.value = result.ok
        ? result
        : background
          ? null
          : { ok: false, reason: toReason(result.reason) };
    } catch (caught) {
      if (ticket !== modelsTicket) return;
      // 主进程已经把出网失败收成理由了；走到这里的只剩 IPC 层本身被拒，同样摆成一句人话。
      if (!background) models.value = { ok: false, reason: toReason(caught) };
    } finally {
      // 只有最新那一次能收 loading，否则慢的会把还在飞的标记收掉。
      if (ticket === modelsTicket) modelsLoading.value = false;
    }
  }

  /**
   * 启动预拉（2026-10-11）：应用一挂载就把模型清单拉进缓存。
   *
   * 过去名单只在「点开模型 ▾」那一刻才拉——用户按下浮层的瞬间才开始等网络往返
   * （模型清单超时 10 秒），首开必转圈。预拉之后，点开那一下读的是缓存，秒开。
   * 前提是已有启用中的模型（没有启用模型时主进程只会回一句「没启用」，预拉它没意义）；
   * 失败不落缓存（loadModels 的 background 档），真正的打开仍是干净的首次尝试。
   */
  async function warmModelCache(): Promise<void> {
    await refresh();
    if (enabledProfile.value === null || models.value !== null) return;
    await loadModels(false, undefined, true);
  }

  /**
   * 连通性体检（软校验）。**只回答连不连得上，不决定能不能存**——
   * 2026-10-06 之前的「添加模型」不校验也不提示，用户存完以为配好了，
   * 直到真发请求才发现全挂；而那句唯一的红色提示还随对话框一起消失了。
   */
  async function verifyConnection(connectionId: string): Promise<VerifyResult> {
    try {
      const result = await window.mochen.providerVerify(connectionId);
      verify.value = { ...verify.value, [connectionId]: result };
      return result;
    } catch (caught) {
      const reason = toReason(caught);
      const result: VerifyResult = {
        state: "unreachable",
        reason,
        checkedAt: new Date().toISOString()
      };
      verify.value = { ...verify.value, [connectionId]: result };
      return result;
    }
  }

  /** 「改用」= 加档案并启用（同一条连接里同名幂等）：模型面板由此多出一张卡，chip 徽章跟到新模型。 */
  async function select(draft: ProfileDraft): Promise<boolean> {
    switching.value = true;
    try {
      view.value = await window.mochen.profileUpsert(draft);
      error.value = "";
      // 换模型 ⇒ 思考档跟着换（每模型一档，切模型带着走）。
      adoptActiveThinkingLevel();
      return true;
    } catch (caught) {
      error.value = toReason(caught);
      return false;
    } finally {
      switching.value = false;
    }
  }

  /**
   * 从输入卡那个下拉切模型 = **只收一个模型名**（2026-10-08 批次 5-㊺）。
   *
   * 这一层就是为「线格式」而存在的。组件（`.vue`）不经过类型程序，让它自己拼
   * `{model, connectionId}` 迟早会拼错形状——本仓已经为此付过一次代价：
   * `CenterColumn.chooseModel` 把裸模型名当草稿发下去，主进程 zod 拒收，
   * 抛错被吞进只在设置页渲染的 `error`，于是「点一行没反应」且屏上零解释（真机实测）。
   * 现在线格式只有 `utils/model-switch.ts` 一处，形状由 tsc 守。
   *
   * 连接取 `activeConnectionId`（= 启用中那条档案的连接）：名单就是按它拉的，
   * 写回同一条不是推断，是复述名单的来路。
   *
   * 失败一律**摆进 `switchError`**：浮层不会自动关，用户必须看见为什么没切过去。
   */
  async function switchModel(model: string): Promise<boolean> {
    switchError.value = "";
    const outcome = modelSwitchDraft(activeConnectionId.value, model);
    if (!outcome.ok) {
      switchError.value = outcome.reason;
      return false;
    }
    const ok = await select(outcome.draft);
    // 主进程那句人话（已剥过 IPC 外壳）原样搬到浮层上——不是另写一句。
    if (!ok) switchError.value = error.value;
    return ok;
  }

  async function removeProfile(id: string): Promise<void> {
    try {
      view.value = await window.mochen.profileRemove(id);
      error.value = "";
    } catch (caught) {
      error.value = toReason(caught);
    }
  }

  /** 启停互斥在主进程保证；这里只把返回的新视图收下来。 */
  async function enableProfile(id: string, enabled: boolean): Promise<void> {
    try {
      view.value = await window.mochen.profileEnable(id, enabled);
      error.value = "";
    } catch (caught) {
      error.value = toReason(caught);
    }
  }

  /**
   * 指定后台杂活模型（章末摘要 / 全书状态卡）。`null` = 跟随主模型。
   * 写作轮永远用启用中的主档案，这里改的只是后台那条更便宜的通路。
   */
  async function setUtility(profileId: string | null): Promise<void> {
    try {
      view.value = await window.mochen.setUtility(profileId);
      error.value = "";
    } catch (caught) {
      error.value = toReason(caught);
    }
  }

  return {
    view,
    error,
    models,
    modelsLoading,
    switching,
    capabilityWriting,
    switchError,
    verify,
    quota,
    quotaLoading,
    activeQuota,
    modelLabel,
    activeBaseURL,
    activeConnectionId,
    activeThinkingWire,
    activeCapability,
    activeThinkingLevels,
    activeThinkingLevel,
    activeContextWindow,
    configured,
    connectionOf,
    refresh,
    warmModelCache,
    saveConnection,
    removeConnection,
    loadModels,
    verifyConnection,
    loadQuota,
    startQuotaPolling,
    stopQuotaPolling,
    select,
    switchModel,
    removeProfile,
    enableProfile,
    setUtility,
    setModelCapability,
    adoptActiveThinkingLevel
  };
});

/** 界面上按连接摆模型时用：某条连接下面挂着哪些档案。 */
export function profilesOfConnection(
  view: ProviderView | null,
  connectionId: string
): { id: string; model: string; enabled: boolean }[] {
  return view?.profiles.filter((profile) => profile.connectionId === connectionId) ?? [];
}

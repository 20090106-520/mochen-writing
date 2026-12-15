import { shell } from "electron";
import {
  firstIssueMessage,
  IPC_CHANNELS,
  presetOf,
  setUtilityProfileInputSchema,
  type ConnectionDraft,
  type ContextPreviewQuery,
  type DecideInput,
  type DiscardDraftsInput,
  type ModelListQuery,
  type PickDraftInput,
  type ProfileDraft,
  type StartTurnInput,
  type VerifyResult
} from "@mochen/contracts";
import type { ProviderSettings } from "./provider-settings.js";
import type { ModelLister } from "./provider-models.js";
import type { QuotaReader } from "./provider-quota.js";
import type { AgentService } from "./agent-service.js";
// 来源闸与形状闸（2026-10-10 全仓扫描 P1-7）：这十六道原先都是 `(_event, …)` 直接放行，
// 其中 `agent:start-turn` 能让模型读书、写盘，`app:open-external` 能把地址交给系统浏览器——
// 「谁发的」不看，就等于默认渲染层永远可信，而渲染层是唯一一层跑着用户可见文件的。
import { handleTrusted } from "./ipc-guard.js";

/** electron 的 ipcMain.handle 的窄形状：装配处传进来，测试处传注册表。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/** 只注册 IPC_CHANNELS 白名单里那九条 agent 通道，一条不多一条不少。 */
export function registerAgentIpc(handle: Handler, service: AgentService): void {
  handleTrusted(handle, IPC_CHANNELS.agentStartTurn, (_event, input) =>
    service.startTurn(input as StartTurnInput)
  );
  handleTrusted(handle, IPC_CHANNELS.agentInterrupt, (_event, turnId) =>
    service.interrupt(turnId as string)
  );
  handleTrusted(handle, IPC_CHANNELS.agentDecide, (_event, input) =>
    service.decide(input as DecideInput)
  );
  // 多稿择优（P0-②）：只递候选集句柄与稿序号，正文一律取主进程存的那一份事件，渲染层递不进字。
  handleTrusted(handle, IPC_CHANNELS.agentPickDraft, (_event, input) =>
    service.pickDraft(input as PickDraftInput)
  );
  handleTrusted(handle, IPC_CHANNELS.agentDiscardDrafts, (_event, input) =>
    service.discardDrafts(input as DiscardDraftsInput)
  );
  handleTrusted(handle, IPC_CHANNELS.agentDiff, (_event, proposalId) =>
    service.diffOf(proposalId as string)
  );
  // sessionId 可能是 undefined（没指名 = 读最近那条）：原样转交，由 service 归一，不在这里替它决定。
  handleTrusted(handle, IPC_CHANNELS.agentLoadSession, (_event, threadKey, sessionId) =>
    service.loadSession(threadKey as string, sessionId as string | undefined)
  );
  handleTrusted(handle, IPC_CHANNELS.agentListSessions, () => service.listSessions());
  // 上下文占用条：渲染层只问「会装多少」，正文由 service 自己在 startTurn 时装配。
  handleTrusted(handle, IPC_CHANNELS.agentContextPreview, (_event, query) =>
    service.contextPreview(query as ContextPreviewQuery)
  );
}

/**
 * 视图与保存只回掩码，明文密钥在这些线上都是单向的（spec §8）。
 * list-models 的草稿参数只放宽到「草稿密钥配草稿地址」：已存密钥仍只发往它自己那条连接的地址
 * （守卫在 provider-models 的 resolveModelListTarget），渲染层递任意 URL 骗不出存好的密钥。
 */
export function registerProviderIpc(
  handle: Handler,
  settings: ProviderSettings,
  models: ModelLister,
  quota: QuotaReader
): void {
  handleTrusted(handle, IPC_CHANNELS.providerGet, () => settings.view());
  handleTrusted(handle, IPC_CHANNELS.providerSave, (_event, draft) =>
    settings.saveConnection(draft as ConnectionDraft)
  );
  // 删连接会连它下面的档案一起删（主进程保证外键不留悬空）。
  handleTrusted(handle, IPC_CHANNELS.providerConnectionRemove, (_event, id) =>
    settings.removeConnection(id as string)
  );
  handleTrusted(handle, IPC_CHANNELS.providerListModels, (_event, query) =>
    models.list(query as ModelListQuery | undefined)
  );
  // 剩余额度（只读）：只收 connectionId，地址与密钥都由主进程按这条连接自己存的那一对取。
  // 失败一律收成 `{state, reason}`，这条通道不该变成渲染层的 unhandled rejection。
  handleTrusted(handle, IPC_CHANNELS.providerQuota, (_event, connectionId) =>
    quota.read(connectionId as string)
  );
  // 软校验：回答「现在连不连得上」，**不**决定能不能存（硬校验会把「服务没起」变成死路）。
  handleTrusted(handle, IPC_CHANNELS.providerVerify, async (_event, connectionId) => {
    const checkedAt = new Date().toISOString();
    try {
      const target = await settings.connectionTarget(connectionId as string);
      if (target === null) {
        return {
          state: "unverified",
          reason: "没有找到这条连接。",
          checkedAt
        } satisfies VerifyResult;
      }
      const result = await models.list({ connectionId: connectionId as string });
      return result.ok
        ? ({ state: "ok", modelCount: result.models.length, checkedAt } satisfies VerifyResult)
        : ({ state: "unreachable", reason: result.reason, checkedAt } satisfies VerifyResult);
    } catch (error) {
      return {
        state: "unreachable",
        reason: error instanceof Error ? error.message : "体检没跑成，稍后再试。",
        checkedAt
      } satisfies VerifyResult;
    }
  });
  handleTrusted(handle, IPC_CHANNELS.providerProfileUpsert, (_event, draft) =>
    settings.upsertProfile(draft as ProfileDraft)
  );
  handleTrusted(handle, IPC_CHANNELS.providerProfileRemove, (_event, id) =>
    settings.removeProfile(id as string)
  );
  handleTrusted(handle, IPC_CHANNELS.providerProfileEnable, (_event, id, enabled) =>
    settings.enableProfile(id as string, enabled as boolean)
  );
  // 后台杂活模型（2026-11-20）：null = 跟随主模型。形状在这道口收住，别把脏值写进 config.json。
  handleTrusted(handle, IPC_CHANNELS.providerSetUtility, (_event, input) => {
    const parsed = setUtilityProfileInputSchema.safeParse(input);
    if (!parsed.success)
      throw new Error(firstIssueMessage(parsed.error, "后台杂活模型没保存：选择的内容不对。"));
    return settings.setUtilityProfile(parsed.data.profileId);
  });
  // 「获取 API 密钥」：只收 providerId，地址由主进程从预设表查出来。
  // 渲染层递不了任意 URL 出去——那条路会把 file:// 与内网地址一并放行。
  handleTrusted(handle, IPC_CHANNELS.appOpenExternal, async (_event, providerId) => {
    const preset = presetOf(providerId as string);
    if (preset === null) {
      throw new Error("这家没有可跳转的密钥页面，请自己到服务商官网取。");
    }
    await shell.openExternal(preset.keyUrl);
    return true;
  });
}

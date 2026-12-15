import { describe, expect, it } from "vitest";
import {
  IPC_CHANNELS,
  type ConnectionDraft,
  type ContextPreviewQuery,
  type DecideInput,
  type DiscardDraftsInput,
  type PickDraftInput,
  type ProfileDraft,
  type ProviderView,
  type StartTurnInput
} from "@mochen/contracts";
import { registerAgentIpc, registerProviderIpc } from "./agent-ipc.js";
// 来源闸（P1-7）装上之后，handler 只认「我们那一帧发来的事件」；夹具只造形状，不比判据。
import { trustedRendererEvent } from "./ipc-trust-fixture.js";
import type { ModelLister } from "./provider-models.js";
import type { QuotaReader } from "./provider-quota.js";
import type { AgentService } from "./agent-service.js";
import type { ProviderSettings } from "./provider-settings.js";

type Fn = (...args: unknown[]) => unknown;

const CONNECTION_ID = "c-1";

/** 一条连接 + 一条挂在它上面的档案：地址与密钥都按连接取（config.json v3）。 */
const view: ProviderView = {
  connections: [
    {
      id: CONNECTION_ID,
      providerId: "custom",
      label: "自定义（自己填地址）",
      baseURL: "https://mock/v1",
      authHeader: "bearer",
      thinkingWire: "standard",
      hasKey: true,
      keyMask: "••••2c9f"
    }
  ],
  profiles: [{ id: "p-1", connectionId: CONNECTION_ID, model: "test-model", enabled: true }]
};

function registry(): {
  order: string[];
  fns: Map<string, Fn>;
  handle: (channel: string, fn: Fn) => void;
} {
  const order: string[] = [];
  const fns = new Map<string, Fn>();
  return {
    order,
    fns,
    handle: (channel, fn) => {
      order.push(channel);
      fns.set(channel, fn);
    }
  };
}

/** 按 electron 的调用形状触发：第一个实参是 IpcMainInvokeEvent。 */
async function fire(fns: Map<string, Fn>, channel: string, ...args: unknown[]): Promise<unknown> {
  const fn = fns.get(channel);
  if (fn === undefined) throw new Error(`通道 ${channel} 没有注册`);
  // `senderId` 保留：它证明「事件里除了 senderFrame 还有别的字段」不影响判定，判据只看那一帧。
  return fn({ senderId: 1, ...trustedRendererEvent() }, ...args);
}

function stubService(seen: unknown[]): AgentService {
  return {
    async startTurn(turnInput: StartTurnInput) {
      seen.push(turnInput);
      return { turnId: "t1" };
    },
    async interrupt(turnId: string) {
      seen.push(turnId);
      return true;
    },
    hasRunningTurn() {
      // 不走 IPC 派发，所以不记 seen：通道级授权 sensitive 档才用它（不在本文件的范围里）。
      return false;
    },
    async decide(input: DecideInput) {
      seen.push(input);
      return { ok: false, reason: "not-pending", message: "" };
    },
    async pickDraft(input: PickDraftInput) {
      // 整个 input 一起记：只记 draftSetId 的话，handler 把 index 悄悄丢掉照样绿。
      seen.push(["pickDraft", input]);
      return { ok: true as const };
    },
    async discardDrafts(input: DiscardDraftsInput) {
      seen.push(["discardDrafts", input]);
      return { ok: true as const };
    },
    diffOf(proposalId: string) {
      seen.push(proposalId);
      return `diff:${proposalId}`;
    },
    async loadSession(threadKey: string, sessionId?: string) {
      // 两个实参一起记：只记 threadKey 的话，handler 把 sessionId 悄悄丢掉照样绿。
      seen.push([threadKey, sessionId ?? null]);
      return {
        found: false as const,
        reason: "no-session",
        message: "这本书里没有这条线程的历史。"
      };
    },
    async listSessions() {
      seen.push("list-sessions");
      return [];
    },
    async contextPreview(query: ContextPreviewQuery) {
      // 整个 query 一起记：只记 docRelPath 的话，handler 把 profileId 悄悄丢掉照样绿。
      seen.push(query);
      return {
        profileId: query.profileId ?? "",
        profileName: "",
        items: [],
        chars: 0,
        approxTokens: 0,
        empty: true
      };
    },
    dispose() {
      seen.push("dispose");
    }
  };
}

function stubSettings(seen: unknown[]): ProviderSettings {
  return {
    async view() {
      seen.push("view");
      return view;
    },
    async reload() {
      seen.push("reload");
      return view;
    },
    async configFor(role: "chat" | "utility") {
      const connection = view.connections[0];
      if (connection === undefined) throw new Error("夹具里少了一条连接");
      return {
        config: {
          baseURL: connection.baseURL,
          model: view.profiles[0]?.model ?? "",
          authHeader: connection.authHeader,
          thinkingWire: "standard"
        },
        apiKey: `sk-${role}`
      };
    },
    async config() {
      const connection = view.connections[0];
      if (connection === undefined) throw new Error("夹具里少了一条连接");
      return {
        baseURL: connection.baseURL,
        model: view.profiles[0]?.model ?? "",
        authHeader: connection.authHeader,
        thinkingWire: "standard"
      };
    },
    async apiKey() {
      return "sk-never-crosses-ipc";
    },
    async connectionTarget(connectionId: string) {
      seen.push(["connectionTarget", connectionId]);
      const connection = view.connections.find((item) => item.id === connectionId);
      if (connection === undefined) return null;
      return {
        baseURL: connection.baseURL,
        authHeader: connection.authHeader,
        thinkingWire: "standard",
        key: "sk-never-crosses-ipc"
      };
    },
    async saveConnection(draft: ConnectionDraft) {
      seen.push(draft);
      return { ...view, connectionId: view.connections[0]?.id ?? "conn-new" };
    },
    async removeConnection(connectionId: string) {
      seen.push(["removeConnection", connectionId]);
      return view;
    },
    async upsertProfile(draft: ProfileDraft) {
      seen.push(draft);
      return view;
    },
    async removeProfile(id: string) {
      seen.push(id);
      return view;
    },
    async enableProfile(id: string, enabled: boolean) {
      seen.push([id, enabled]);
      return view;
    },
    async setUtilityProfile(profileId: string | null) {
      seen.push(["utility", profileId]);
      return view;
    }
  };
}

function stubLister(seen: unknown[]): ModelLister {
  return {
    async list(query?: { baseURL?: string; apiKey?: string }) {
      seen.push(query === undefined ? "list" : ["list", query]);
      return { ok: true, models: ["mochen-8B"] };
    }
  };
}

/** 额度桩：只记「按哪条连接查」，回执给一份固定数字（真身判定住在 provider-quota）。 */
function stubQuota(seen: unknown[]): QuotaReader {
  return {
    async read(connectionId: string) {
      seen.push(["quota", connectionId]);
      return {
        state: "ok",
        remaining: 12.34,
        total: 20,
        used: 7.66,
        currency: "USD",
        source: "user/balance",
        checkedAt: "2026-12-05T00:00:00.000Z"
      };
    }
  };
}

describe("registerAgentIpc", () => {
  it("注册九条 agent 通道，一条都不漏也不多余", () => {
    const { order, handle } = registry();
    registerAgentIpc(handle, stubService([]));
    expect(order).toEqual([
      IPC_CHANNELS.agentStartTurn,
      IPC_CHANNELS.agentInterrupt,
      IPC_CHANNELS.agentDecide,
      IPC_CHANNELS.agentPickDraft,
      IPC_CHANNELS.agentDiscardDrafts,
      IPC_CHANNELS.agentDiff,
      IPC_CHANNELS.agentLoadSession,
      IPC_CHANNELS.agentListSessions,
      IPC_CHANNELS.agentContextPreview
    ]);
  });

  it("每条 handler 都把参数原样转给 service，并把 service 的返回值带回渲染层", async () => {
    const seen: unknown[] = [];
    const { fns, handle } = registry();
    registerAgentIpc(handle, stubService(seen));
    const startTurnInput: StartTurnInput = {
      threadKey: "chapters/01.md",
      docRelPath: "chapters/01.md",
      stageId: "draft",
      userText: "改紧",
      thinkingLevel: "off",
      webSearchEnabled: false,
      skillPaths: [],
      sampleCount: 1
    };
    expect(await fire(fns, IPC_CHANNELS.agentStartTurn, startTurnInput)).toEqual({ turnId: "t1" });
    expect(await fire(fns, IPC_CHANNELS.agentInterrupt, "t1")).toBe(true);
    const decideInput: DecideInput = { proposalId: "p1", decision: "cancel", guidance: "" };
    expect(await fire(fns, IPC_CHANNELS.agentDecide, decideInput)).toEqual({
      ok: false,
      reason: "not-pending",
      message: ""
    });
    const pickInput: PickDraftInput = { draftSetId: "set-1", index: 1 };
    expect(await fire(fns, IPC_CHANNELS.agentPickDraft, pickInput)).toEqual({ ok: true });
    const discardInput: DiscardDraftsInput = { draftSetId: "set-1" };
    expect(await fire(fns, IPC_CHANNELS.agentDiscardDrafts, discardInput)).toEqual({ ok: true });
    expect(await fire(fns, IPC_CHANNELS.agentDiff, "p1")).toBe("diff:p1");
    expect(await fire(fns, IPC_CHANNELS.agentLoadSession, "chapters/01.md")).toEqual({
      found: false,
      reason: "no-session",
      message: "这本书里没有这条线程的历史。"
    });
    expect(await fire(fns, IPC_CHANNELS.agentListSessions)).toEqual([]);
    expect(seen).toEqual([
      startTurnInput,
      "t1",
      decideInput,
      ["pickDraft", pickInput],
      ["discardDrafts", discardInput],
      "p1",
      ["chapters/01.md", null],
      "list-sessions"
    ]);
  });

  it("指名 sessionId 的那条通道参数原样带过去：面板点第几条就读第几条", async () => {
    const seen: unknown[] = [];
    const { fns, handle } = registry();
    registerAgentIpc(handle, stubService(seen));
    await fire(fns, IPC_CHANNELS.agentLoadSession, "chapters/02-潮信.md", "s-9");
    expect(seen).toEqual([["chapters/02-潮信.md", "s-9"]]);
  });
});

describe("registerProviderIpc", () => {
  it("注册十一条 provider 通道并按白名单转交，返回的视图里没有密钥字段", async () => {
    const seen: unknown[] = [];
    const reg = registry();
    registerProviderIpc(reg.handle, stubSettings(seen), stubLister(seen), stubQuota(seen));
    expect(reg.order).toEqual([
      IPC_CHANNELS.providerGet,
      IPC_CHANNELS.providerSave,
      IPC_CHANNELS.providerConnectionRemove,
      IPC_CHANNELS.providerListModels,
      IPC_CHANNELS.providerQuota,
      IPC_CHANNELS.providerVerify,
      IPC_CHANNELS.providerProfileUpsert,
      IPC_CHANNELS.providerProfileRemove,
      IPC_CHANNELS.providerProfileEnable,
      IPC_CHANNELS.providerSetUtility,
      // 密钥页那条也在这份白名单里：它走 electron 的 shell，不是转交 settings/lister，
      // 本仓没有 electron 桩，所以这里只钉「注册了这一条、位置没变」。
      IPC_CHANNELS.appOpenExternal
    ]);
    expect(await fire(reg.fns, IPC_CHANNELS.providerGet)).toEqual(view);
    const draft: ConnectionDraft = {
      providerId: "custom",
      baseURL: "https://mock/v1",
      authHeader: "bearer",
      thinkingWire: "standard",
      apiKey: null
    };
    // 存连接的回执比视图多一个 connectionId（刚存那条是谁）——别把它当成裸视图。
    expect(await fire(reg.fns, IPC_CHANNELS.providerSave, draft)).toEqual({
      ...view,
      connectionId: CONNECTION_ID
    });
    expect(await fire(reg.fns, IPC_CHANNELS.providerConnectionRemove, CONNECTION_ID)).toEqual(view);
    expect(await fire(reg.fns, IPC_CHANNELS.providerListModels)).toEqual({
      ok: true,
      models: ["mochen-8B"]
    });
    // 额度只递连接 id：地址与密钥主进程自己取，渲染层递不进任何一个字。
    expect(await fire(reg.fns, IPC_CHANNELS.providerQuota, CONNECTION_ID)).toMatchObject({
      state: "ok",
      remaining: 12.34
    });
    // 体检是软校验：走 connectionTarget + 名单那一趟，只回答「连不连得上」。
    expect(await fire(reg.fns, IPC_CHANNELS.providerVerify, CONNECTION_ID)).toMatchObject({
      state: "ok",
      modelCount: 1
    });
    const profileDraft: ProfileDraft = { model: "深渊-8B", connectionId: CONNECTION_ID };
    expect(await fire(reg.fns, IPC_CHANNELS.providerProfileUpsert, profileDraft)).toEqual(view);
    expect(await fire(reg.fns, IPC_CHANNELS.providerProfileRemove, "p-1")).toEqual(view);
    expect(await fire(reg.fns, IPC_CHANNELS.providerProfileEnable, "p-1", true)).toEqual(view);
    expect(await fire(reg.fns, IPC_CHANNELS.providerSetUtility, { profileId: "p-1" })).toEqual(
      view
    );
    expect(Object.keys(view).sort()).toEqual(["connections", "profiles"]);
    expect(JSON.stringify(view)).not.toContain("sk-never-crosses-ipc");
    expect(seen).toEqual([
      "view",
      draft,
      ["removeConnection", CONNECTION_ID],
      "list",
      ["quota", CONNECTION_ID],
      ["connectionTarget", CONNECTION_ID],
      ["list", { connectionId: CONNECTION_ID }],
      profileDraft,
      "p-1",
      ["p-1", true],
      ["utility", "p-1"]
    ]);
  });

  it("list-models 的草稿参数原样转交：守卫在 resolveModelListTarget（存好的密钥只发往存好的地址）", async () => {
    const seen: unknown[] = [];
    const reg = registry();
    registerProviderIpc(reg.handle, stubSettings(seen), stubLister(seen), stubQuota(seen));
    await fire(reg.fns, IPC_CHANNELS.providerListModels, {
      baseURL: "https://draft.test/v1",
      apiKey: "sk-draft"
    });
    expect(seen).toEqual([["list", { baseURL: "https://draft.test/v1", apiKey: "sk-draft" }]]);
    // 不传草稿 = undefined 原样到 lister（走已存配置那一条路）。
    await fire(reg.fns, IPC_CHANNELS.providerListModels);
    expect(seen[1]).toBe("list");
  });
});

/**
 * 「对话里的 AI 能直接读到朱雀检测读数并改」（2026-12-16）的接线契约。
 *
 * 单位测试已经钉住读数块怎么拼（`prompt-zhuque.test.ts`）与缓存怎么分账（`zhuque-reading.test.ts`）；
 * 这里跑真正的 `startTurn` 到出站请求体：软件里刚测过的那份结果必须出现在系统提示里，
 * 没测过 / 换了一本书时一个字都不许出现。用的就是生产默认路径（不注入 `zhuqueReport`）——
 * 读数真身来自 `latestZhuqueReading`，书根来自 `channel-trust` 那枚查询器。
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CHANGE_RETENTION,
  DEFAULT_PERMISSION_MODE,
  type AgentOutbound,
  type StartTurnInput,
  type ZhuqueReport
} from "@mochen/contracts";
import type { ProviderFetch } from "@mochen/agent-runtime";
import { createBookService, type BookService } from "./book-service.js";
import { createCredentialStore } from "./credential-store.js";
import { createProviderSettings } from "./provider-settings.js";
import { createAgentService, type AgentService } from "./agent-service.js";
import { defaultPromptFor } from "./prompt-assembly.js";
import { installChannelTrustDeps } from "./channel-trust.js";
import { rememberZhuqueReading, resetZhuqueReading } from "./zhuque-reading.js";

const CHAPTER = "chapters/01-开局.md";
const CHAPTER_TEXT = "第一段\n雾从海面涌上来。\n第三段\n";
const API_KEY = "sk-canary-zhuque-1";

const tempDirs: string[] = [];
const bodies: string[] = [];

afterAll(async () => {
  installChannelTrustDeps(null);
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  resetZhuqueReading();
  bodies.length = 0;
});

const report: ZhuqueReport = {
  ready: true,
  hasResult: true,
  processing: false,
  verdict: "人工创作特征较弱",
  level: "suspect",
  aiRate: 73.7,
  humanRate: 26.3,
  aiGeneratedRate: 51.2,
  suspectRate: 22.5,
  segments: [
    {
      order: 1,
      label: 1,
      level: "ai",
      confidence: 0.998,
      text: "在这个瞬息万变的时代，我们常常会感到迷茫。"
    },
    { order: 2, label: 0, level: "human", confidence: 0.99, text: "他蹲在门槛上，把烟灰磕进鞋底。" }
  ],
  remaining: 2,
  chars: 680,
  isExample: false
};

function turn(userText: string): StartTurnInput {
  return {
    threadKey: CHAPTER,
    docRelPath: CHAPTER,
    stageId: "draft",
    userText,
    thinkingLevel: "off",
    webSearchEnabled: false,
    skillPaths: [],
    sampleCount: 1
  };
}

const STOP: Record<string, unknown>[] = [{ choices: [{ delta: {}, finish_reason: "stop" }] }];

function capturingFetch(): ProviderFetch {
  const enc = new TextEncoder();
  return async (input) => {
    bodies.push(input.body);
    const stream = (async function* () {
      for (const chunk of STOP) yield enc.encode(`data: ${JSON.stringify(chunk)}\n\n`);
    })();
    return { status: 200, stream, errorText: "" };
  };
}

/** 出站请求体里系统消息的文字（字符串或分段数组两种形状都认）。 */
function systemTextOf(body: string): string {
  const parsed = JSON.parse(body) as { messages?: { role?: string; content?: unknown }[] };
  const sys = parsed.messages?.find((message) => message.role === "system");
  const content = sys?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        typeof part === "object" && part !== null && "text" in part
          ? String((part as { text: unknown }).text)
          : ""
      )
      .join("");
  }
  return "";
}

async function build(): Promise<{ service: AgentService; book: BookService }> {
  const dir = await mkdtemp(path.join(tmpdir(), "mochen-zq-"));
  const secrets = await mkdtemp(path.join(tmpdir(), "mochen-zq-secret-"));
  tempDirs.push(dir, secrets);
  await mkdir(path.join(dir, "chapters"), { recursive: true });
  await writeFile(path.join(dir, CHAPTER), CHAPTER_TEXT, "utf8");
  await writeFile(
    path.join(dir, "book.json"),
    JSON.stringify(
      {
        id: "b1",
        title: "深渊之下",
        schemaVersion: 1,
        stages: [{ id: "draft", name: "正文" }],
        activeStage: "draft",
        permissionMode: DEFAULT_PERMISSION_MODE,
        chapterOrder: []
      },
      null,
      2
    ),
    "utf8"
  );
  const book = createBookService({ retention: () => DEFAULT_CHANGE_RETENTION });
  const opened = await book.open(dir);
  await book.saveMeta({ ...opened.meta, permissionMode: "full-access" });
  const credentials = createCredentialStore(secrets, {
    available: true,
    encrypt: (plain) => `enc:${Buffer.from(plain, "utf8").toString("base64url")}`,
    decrypt: (text) => Buffer.from(text.slice(4), "base64url").toString("utf8")
  });
  const settings = createProviderSettings({ dir: secrets, credentials });
  const seeded = await settings.saveConnection({
    providerId: "custom",
    baseURL: "https://mock/v1",
    authHeader: "bearer",
    thinkingWire: "standard",
    apiKey: null
  });
  const connectionId = seeded.connections[0]?.id ?? "";
  if (connectionId === "") throw new Error("连接没建起来");
  await credentials.save(connectionId, API_KEY);
  await settings.upsertProfile({ model: "test-model", connectionId });
  installChannelTrustDeps({ currentBookRoot: () => dir, turnRunning: () => false });
  let counter = 0;
  const outbound: AgentOutbound[] = [];
  const service = createAgentService({
    book,
    settings: createProviderSettings({ dir: secrets, credentials }),
    fetchImpl: capturingFetch(),
    emit: (payload) => outbound.push(payload),
    newId: () => `id${(counter += 1)}`,
    isoNow: () => "2026-10-01T08:00:00.000Z",
    promptFor: defaultPromptFor
  });
  return { service, book };
}

describe("startTurn · 系统提示里带不带朱雀检测读数", () => {
  it("刚测过：结论、问题段原文都进系统提示（人工段不进）；改完收尾时 dispose 干净", async () => {
    const { service } = await build();
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    await service.startTurn(turn("按朱雀检测结果把 AI 味重的地方改掉"));
    const system = systemTextOf(bodies[0] ?? "");
    expect(system).toContain("【朱雀 AI 味检测读数】");
    expect(system).toContain("结论：人工创作特征较弱");
    expect(system).toContain("AI 生成占比：73.7%");
    expect(system).toContain("在这个瞬息万变的时代");
    expect(system).toContain("propose_patch");
    expect(system).not.toContain("他蹲在门槛上");
    service.dispose();
  });

  it("没测过：系统提示里没有这一段（与升级前逐字一致）", async () => {
    const { service } = await build();
    await service.startTurn(turn("帮我看看这一章"));
    const system = systemTextOf(bodies[0] ?? "");
    expect(system).not.toContain("朱雀 AI 味检测读数");
    service.dispose();
  });

  it("把书根换成另一本书：上一本测的读数不会混进来", async () => {
    const { service } = await build();
    rememberZhuqueReading(report, "2026-12-16T08:20:00.000Z");
    installChannelTrustDeps({
      currentBookRoot: () => "C:/books/another",
      turnRunning: () => false
    });
    await service.startTurn(turn("按朱雀检测结果改"));
    const system = systemTextOf(bodies[0] ?? "");
    expect(system).not.toContain("朱雀 AI 味检测读数");
    service.dispose();
  });
});

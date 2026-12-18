import { describe, expect, it } from "vitest";
import {
  IPC_CHANNELS,
  createDefaultAppearanceSettings,
  createDefaultWorkspaceAgentPrompts,
  type AgentOutbound,
  type AppearanceSettings,
  type BookMeta,
  type ContextPreviewQuery,
  type DecideInput,
  type ExportableDoc,
  type ExportOptions,
  type ConnectionDraft,
  type ProfileDraft,
  type RendererApi,
  type StartTurnInput
} from "@mochen/contracts";
import { createIpcOn, createRendererApi } from "./renderer-api.js";

function harness() {
  const calls: { channel: string; args: unknown[] }[] = [];
  const listeners = new Set<(payload: unknown) => void>();
  const api: RendererApi = createRendererApi(
    (channel, ...args) => {
      calls.push({ channel, args });
      // Invoke 的返回类型是 Promise<never>（工厂要它赋给任何 RendererApi 方法）；
      // 夹具桩返回真实对象，在此边界显式收口，不改任何断言。
      return Promise.resolve({ ok: true, turnId: "t1" }) as Promise<never>;
    },
    (channel, listener) => {
      listeners.add(listener);
      calls.push({ channel, args: ["subscribe"] });
      return () => listeners.delete(listener);
    }
  );
  return { api, calls, listeners };
}

describe("createRendererApi", () => {
  it("每个方法只走自己的通道", async () => {
    const { api, calls } = harness();
    await api.startTurn({
      threadKey: "a",
      docRelPath: "a",
      stageId: "draft",
      userText: "改",
      thinkingLevel: "off",
      webSearchEnabled: false,
      skillPaths: [],
      sampleCount: 1
    });
    await api.interruptTurn("t1");
    await api.decideProposal({ proposalId: "p1", decision: "cancel", guidance: "" });
    await api.proposalDiff("p1");
    await api.providerView();
    await api.providerSave({
      providerId: "custom",
      baseURL: "http://a/v1",
      authHeader: "bearer",
      thinkingWire: "standard",
      apiKey: null
    });
    expect(calls.map((call) => call.channel)).toEqual([
      IPC_CHANNELS.agentStartTurn,
      IPC_CHANNELS.agentInterrupt,
      IPC_CHANNELS.agentDecide,
      IPC_CHANNELS.agentDiff,
      IPC_CHANNELS.providerGet,
      IPC_CHANNELS.providerSave
    ]);
    expect(calls[3]?.args).toEqual(["p1"]);
  });

  it("订阅 agentEvent 后能收到推送，取消订阅后不再收到", () => {
    const { api, listeners, calls } = harness();
    const got: AgentOutbound[] = [];
    const off = api.onAgentEvent((payload) => got.push(payload));
    expect(calls.at(-1)?.channel).toBe(IPC_CHANNELS.agentEvent);
    const listener = [...listeners][0];
    listener?.({ type: "turn-end", turnId: "t1", threadKey: "a", status: "done", message: "" });
    expect(got.length).toBe(1);
    off();
    expect(listeners.size).toBe(0);
  });

  it("订阅 bookRecap 后能收到摘要推送，取消订阅后不再收到", () => {
    const { api, listeners, calls } = harness();
    const got: unknown[] = [];
    const off = api.onBookRecap((payload) => got.push(payload));
    expect(calls.at(-1)?.channel).toBe(IPC_CHANNELS.bookRecap);
    const listener = [...listeners][0];
    listener?.({ bookId: "b1", relPath: "chapters/01-开局.md", recap: "林夜拿到船票。" });
    expect(got).toEqual([
      { bookId: "b1", relPath: "chapters/01-开局.md", recap: "林夜拿到船票。" }
    ]);
    off();
    expect(listeners.size).toBe(0);
  });

  it("其余 77 条通道各调一次：通道与参数逐条钉死（期望值全是字面量，不从 IPC_CHANNELS 派生）", async () => {
    const { api, calls } = harness();
    const meta: BookMeta = {
      id: "b1",
      title: "深渊之下",
      schemaVersion: 1,
      stages: [{ id: "draft", name: "正文" }],
      activeStage: "draft",
      permissionMode: "read-only",
      chapterOrder: []
    };
    const startInput: StartTurnInput = {
      threadKey: "chapters/01-开局.md",
      docRelPath: "chapters/01-开局.md",
      stageId: "draft",
      userText: "改紧一点",
      thinkingLevel: "off",
      webSearchEnabled: false,
      skillPaths: [],
      sampleCount: 1
    };
    const decideInput: DecideInput = { proposalId: "p-1", decision: "cancel", guidance: "" };
    // 导出那组：三个实参逐个留位。EPUB 的 bytes 走主进程，这层只证明「原样出网、顺序不乱」。
    const exportDocs: ExportableDoc[] = [
      { relPath: "chapters/01-开局.md", kind: "chapter", title: "开局", content: "正文一" }
    ];
    const exportOptions: Partial<ExportOptions> = { format: "epub" };
    const contextPreviewQuery: ContextPreviewQuery = {
      docRelPath: "chapters/01-开局.md",
      profileId: null,
      pinned: ["materials/潮汐表.md"]
    };
    const draft: ConnectionDraft = {
      providerId: "custom",
      baseURL: "http://127.0.0.1:8787/v1",
      authHeader: "bearer",
      thinkingWire: "standard",
      apiKey: null
    };
    // 建档按连接走（模型名 + 挂哪条连接），不再是一个裸模型名。
    const profileDraft: ProfileDraft = { model: "深渊-8B", connectionId: "c-1" };
    // 2026-12-17：外观夹具改由 contracts 出厂工厂给（与渲染层真正递出去的那份同源），
    // 不再手抄一份容易与默认值漂移的快照。
    const appearanceSettings: AppearanceSettings = createDefaultAppearanceSettings();

    await api.pickBookDirectory();
    await api.openBook("/book");
    await api.createBook({ directory: "/new-book", title: "新书" });
    // 作品库（2026-10-21）：读回整份清单 / 只递书根划掉一条（不删书）。
    await api.listRecentBooks();
    await api.forgetRecentBook("/book");
    // 删除作品（2026-11-24）：只递书根，整本书目录由主进程移进系统回收站——
    // 先关书、清单同步移除都在主进程一次做完，preload 不判不拼。
    await api.trashBook("/book");
    // 读另一本书的设定条目（2026-11-24）：只递书根、只读；合并与写盘在渲染层当前书那侧。
    await api.biblePeek("/book-two");
    await api.saveMeta(meta);
    await api.readDoc("chapters/01-开局.md");
    await api.writeDoc("chapters/01-开局.md", "正文", "fp-1");
    await api.createDoc("chapters/02-新章.md", "新章");
    // 改文件名（2026-11-20）：只递旧路径与新标题；新路径与 chapterOrder/recaps 的迁移在主进程一次做完。
    await api.renameDoc("chapters/01-开局.md", "第一章 开局");
    // 只重算一篇（2026-10-10 P1-4 后半）：递的必须**只是**那一条相对路径——多递一个整本清单、或接到 book:open 上，点名当场红。
    await api.refreshDoc("chapters/01-开局.md");
    // 设定数据两枚（2026-10-09 P0-7）：**只递键**，路径由主进程按白名单拼。
    // 这里多递一个参数、或者把键换成路径，下面的实参点名当场红。
    await api.readBookData("notes");
    await api.writeBookData("story-bible", "[]");
    await api.startTurn(startInput);
    await api.interruptTurn("t-1");
    await api.decideProposal(decideInput);
    // 多稿两枚（P0-②）：只递**候选集句柄 + 稿序号**（多递一个正文参数，下面的实参点名当场红）。
    await api.pickDraft({ draftSetId: "set-1", index: 0 });
    await api.discardDrafts({ draftSetId: "set-1" });
    await api.proposalDiff("p-1");
    await api.loadSession("chapters/01-开局.md");
    await api.notify("title", "body");
    await api.saveFile("content", "file.txt");
    await api.buildExport(exportDocs, meta, exportOptions);
    await api.listSessions();
    await api.contextPreview(contextPreviewQuery);
    await api.providerView();
    await api.providerSave(draft);
    await api.providerConnectionRemove("c-1");
    await api.listModels();
    await api.providerQuota("c-1");
    await api.providerVerify("c-1");
    await api.openProviderKeyPage("mimo");
    await api.openWebSource("https://baike.so.com/doc/5586742.html");
    await api.openZhuqueUi({ x: 30, y: 40, width: 900, height: 640 });
    await api.moveZhuqueUi({ x: 32, y: 42, width: 900, height: 640 });
    await api.closeZhuqueUi();
    await api.readZhuqueUi();
    await api.profileUpsert(profileDraft);
    await api.profileRemove("m-1");
    await api.profileEnable("m-1", true);
    // 后台杂活模型（2026-11-20）：只递档案 id；写作轮不受这一格影响。
    await api.setUtility("m-1");
    await api.appearanceGet();
    await api.appearanceSave(appearanceSettings);
    // 创作空间主智能体提示词（2026-12-17）：读无参、存整份、复位无参。
    await api.workspaceAgentPromptsGet();
    await api.workspaceAgentPromptsSave(createDefaultWorkspaceAgentPrompts());
    await api.workspaceAgentPromptsReset();
    // 壁纸三条（2026-12-14）：都不带实参——选图框、缩放、落盘全在主进程，路径递不出去。
    await api.appearancePickWallpaper();
    await api.appearanceLoadWallpaper();
    await api.appearanceClearWallpaper();
    // 参考图 OCR（2026-12-15）：同样**不带实参**——选图框与识别都在主进程。
    await api.pickImageOcr();
    await api.listChanges();
    await api.readChange(".mochen/changes/2026-10-05T12-00-00-000Z/chapters/01-开局.md.bak");
    // 逐行对比（2026-10-13）：两枚实参一枚都不能少——备份在前、文稿在后，少一枚或调倒就比错了对象。
    await api.diffChange(
      ".mochen/changes/2026-10-05T12-00-00-000Z/chapters/01-开局.md.bak",
      "chapters/01-开局.md"
    );
    await api.restoreChange(
      ".mochen/changes/2026-10-05T12-00-00-000Z/chapters/01-开局.md.bak",
      "fp-now"
    );
    // 保留上限三枚：通道与实参逐条钉死（save 递的是**整个对象**，一个字都不许在 preload 里拆）。
    await api.changesRetentionGet();
    await api.changesRetentionSave({ maxCount: 10, maxBytes: 5 * 1024 * 1024 });
    await api.changesPruneNow();
    // 退出握手两枚（2026-10-09 P0-6）：回话只递 { ok, blocked }——渲染层能说「哪一篇落不下去」，说不出写哪儿。
    await api.quitFlushDone({
      ok: false,
      blocked: [{ relPath: "chapters/01-开局.md", message: "盘满" }]
    });
    api.onAgentEvent(() => {});
    api.onQuitFlushRequest(() => {});
    // 章末摘要推送（2026-12-18）：渲染层只能订阅，主进程推来的一格里没有可写入口。
    api.onBookRecap(() => {});
    // 整书备份三条（2026-10-10）：create 只递档位；restore 只递备份目录名——渲染层永远不决定写哪儿。
    await api.createBookBackup("daily");
    await api.listBookBackups();
    await api.restoreBookBackup("book-2026-10-10-19-52-30");
    // 整本备份文件两条（2026-12-02）：导出无参；恢复只递 merge / overwrite，选文件框与落点都在主进程。
    await api.exportBookArchive();
    await api.restoreBookArchive("overwrite");
    // TXT 导入两条（2026-10-11）：预览无参；提交递一章目清单（路径由主进程拼）。
    await api.importTxtPreview();
    await api.importTxtCommit({ chapters: [{ title: "第一章", content: "正文" }] });
    // 全书替换（2026-10-15）：只递「找什么 + 换成什么」——**一个 relPath 都递不出去**，
    // 要动哪几篇由主进程按自己的快照决定（这一列就是那道形状的证明）。
    await api.replaceAllInBook({ query: "小明", replacement: "阿明" });
    // WebDAV 远程备份六条（2026-10-15）：config-get / verify / push / list 无参；
    // config-save 只递配置草稿，pull 只递远程备份目录名——服务器地址与盘上路径一个都不递。
    await api.webdavConfigGet();
    await api.webdavConfigSave({ url: "https://nas.local/dav/", username: "alice" });
    await api.webdavVerify();
    await api.webdavPush();
    await api.webdavList();
    await api.webdavPull("book-2026-10-15-12-00-00");
    // 上传到素材库两条（2026-12-13）：**都不带实参**——选文件框与选目录框在主进程弹，
    // 渲染层连一个路径都递不出去（这一列就是那道形状的证明）。
    await api.uploadMaterialsFiles();
    await api.uploadMaterialsFolder();
    // DSH 插件三条（2026-12-14）：另一套插件（应用自有 profile 里的外部 bundle）。列不带实参，
    // 装只递一句 spec，卸只递 bundle 名——profile 目录与 pnpm 都在主进程，这一层一个路径都递不出去。
    await api.listDshPlugins();
    await api.installDshPlugin("dsh-feiyu-mood");
    await api.removeDshPlugin("dsh-feiyu-mood");
    // DSH 界面内嵌三条（2026-12-14）：打开/挪位置递矩形，收起无参；地址由主进程从内核取。
    await api.openDshUi({ x: 10, y: 20, width: 800, height: 600 });
    await api.moveDshUi({ x: 12, y: 22, width: 800, height: 600 });
    await api.closeDshUi();
    // 免费模型两枚（2026-12-16）：读状态无参；开关只递一个布尔值，地址递不进去。
    await api.freeModelStatus();
    await api.switchFreeModel(true);
    // 免费模型原生页数据（2026-12-16）：只递端点、方法与本层载荷——服务器地址与鉴权全在主进程白名单里。
    await api.freeModelApi({ path: "/summary" });
    // SkillHub 广场三条（2026-12-14）：只递分页/筛选与 owner+name；API 地址与 spec 都不在渲染层。
    await api.listSkillHubPlugins({ page: 1, pageSize: 20, category: "", query: "" });
    await api.listSkillHubCategories();
    await api.skillHubInstallPlan("dsh-market", "dsh-market");

    // 2026-12-05 起 82 条；此后：12-13 → 91、12-14 → 98、12-15 → 105；免费模型 → 107；朱雀内嵌四枚换掉一枚 → 86；免费模型页数据 → 87；创作空间三枚 → 90；章末摘要推送一枚 → 91。
    expect(calls.length).toBe(91);
    // 通道名必须逐字面量列出来：拿 IPC_CHANNELS 当期望值等于用被测常量证明被测常量本身，
    // 那种断言永不失败——把 openBook 改打到 doc:read 它照样绿。
    expect(calls.map((call) => call.channel)).toEqual([
      "book:pick",
      "book:open",
      "book:create",
      // 作品库（2026-10-21）：读整份清单 / 只递书根划掉一条。
      "book:recent",
      "book:forget",
      // 删除作品（2026-11-24）：整本书目录移进系统回收站，只收书根。
      "book:trash",
      "bible:peek",
      "book:save-meta",
      "doc:read",
      "doc:write",
      "doc:create",
      "doc:rename",
      "doc:refresh",
      "book-data:read",
      "book-data:write",
      "agent:start-turn",
      "agent:interrupt",
      "agent:decide",
      // 多稿两枚（P0-②）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "agent:pick-draft",
      "agent:discard-drafts",
      "agent:diff",
      "agent:load-session",
      "app:notify",
      "file:save-export",
      "file:build-export",
      "agent:list-sessions",
      "agent:context-preview",
      "provider:get",
      "provider:save",
      "provider:connection-remove",
      "provider:list-models",
      "provider:quota",
      "provider:verify",
      // 密钥页走的是 app:open-external（渲染层递 providerId，地址由主进程查预设表）；搜索来源点开走 app:open-web-source——本仓唯一递 URL 的一条，按 http/https 白名单放行（与上一条口径刻意相反，理由见 main/web-source-link.ts）。
      "app:open-external",
      "app:open-web-source",
      "zhuque:ui-open",
      "zhuque:ui-move",
      "zhuque:ui-close",
      "zhuque:ui-read",
      "provider:profile-upsert",
      "provider:profile-remove",
      "provider:profile-enable",
      "provider:set-utility",
      "appearance:get",
      "appearance:save",
      // 创作空间主智能体提示词三条（2026-12-17）：读、存整份、复位各一枚。
      "workspace-agent-prompts:get",
      "workspace-agent-prompts:save",
      "workspace-agent-prompts:reset",
      // 壁纸三条（2026-12-14）：选一张 / 读回 / 移除。三者都无参，落点由主进程定。
      "appearance:wallpaper-pick",
      "appearance:wallpaper-load",
      "appearance:wallpaper-clear",
      // 参考图 OCR（2026-12-15）：无参，选图框与识别都在主进程。
      "ocr:pick",
      "changes:list",
      "changes:read",
      "changes:diff",
      "changes:restore",
      // 保留上限三枚的字面通道（2026-10-06 批次 5-⑧）——不许从 IPC_CHANNELS 派生：
      // 拿被测常量当期望值等于用常量证明常量本身，改错通道照样绿。
      "changes:retention-get",
      "changes:retention-save",
      "changes:prune-now",
      // 退出握手的回程（2026-10-09 P0-6）：渲染层→主进程的一条 invoke。
      "app:flush-quit-done",
      "agent:event",
      // 握手去的这条是主进程→渲染层的推送：preload 里它只能被 on，不占 invoke 的位置。
      "app:flush-quit-request",
      // 章末摘要推送（2026-12-18）：同样是主进程→渲染层的单向推送，只能被 on。
      "book:recap",
      "book-backup:create",
      "book-backup:list",
      "book-backup:restore",
      "book-archive:export",
      "book-archive:restore",
      "import:pick-preview",
      "import:commit",
      "book:replace-all",
      // WebDAV 六条（2026-10-15）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "webdav:config-get",
      "webdav:config-save",
      "webdav:verify",
      "webdav:push",
      "webdav:list",
      "webdav:pull",
      // 上传到素材库两条（2026-12-13）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "materials:upload-files",
      "materials:upload-folder",
      // DSH 插件三条（2026-12-14）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "dsh:plugins",
      "dsh:plugins:install",
      "dsh:plugins:remove",
      // DSH 界面内嵌三条（2026-12-14）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "dsh:ui-open",
      "dsh:ui-move",
      "dsh:ui-close",
      // 免费模型两枚（2026-12-16）：状态无参；开关只收一个布尔值。
      "dsh:free-model-status",
      "dsh:free-model-switch",
      "dsh:free-model-api",
      // SkillHub 广场三条：同样不许从 IPC_CHANNELS 派生，理由同上。
      "skillhub:plugins",
      "skillhub:categories",
      "skillhub:install-plan"
    ]);
    expect(calls.map((call) => call.args)).toEqual([
      [],
      ["/book"],
      [{ directory: "/new-book", title: "新书" }],
      // 作品库（2026-10-21）：读清单不带实参；划掉一条只递书根。
      [],
      ["/book"],
      // 删除作品（2026-11-24）：只递书根，一个路径参数都不能多。
      ["/book"],
      // 读另一本书的设定条目（2026-11-24）：只递书根，一个路径参数都不能多。
      ["/book-two"],
      [meta],
      ["chapters/01-开局.md"],
      ["chapters/01-开局.md", "正文", "fp-1"],
      ["chapters/02-新章.md", "新章"],
      // 改文件名（2026-11-20）：旧路径 + 新标题；新路径与两处键的迁移都在主进程。
      ["chapters/01-开局.md", "第一章 开局"],
      ["chapters/01-开局.md"],
      ["notes"],
      ["story-bible", "[]"],
      [startInput],
      ["t-1"],
      [decideInput],
      // 多稿两枚的实参：选稿递句柄 + 稿序号，丢稿只递句柄——**正文一个字节都不出渲染层**。
      [{ draftSetId: "set-1", index: 0 }],
      [{ draftSetId: "set-1" }],
      ["p-1"],
      // 没指名的那一趟也把第二实参的位置留出来（值是 undefined）：preload 里偷偷丢掉 sessionId，
      // 这条断言就会红——面板点第几条却读回最近那条，是只有码流层才抓得到的错。
      ["chapters/01-开局.md", undefined],
      ["title", "body"],
      ["content", "file.txt", "保存文件"],
      [exportDocs, meta, exportOptions],
      [],
      [contextPreviewQuery],
      [],
      [draft],
      ["c-1"],
      // listModels 的草稿实参留位：没传也是 undefined，preload 丢参这里就红。
      [undefined],
      ["c-1"],
      ["c-1"],
      ["mimo"],
      // 来源 URL 原样递出去，一个字都不许在 preload 里改写（主进程的白名单只认原串）。
      ["https://baike.so.com/doc/5586742.html"],
      [{ x: 30, y: 40, width: 900, height: 640 }],
      [{ x: 32, y: 42, width: 900, height: 640 }],
      [],
      [],
      [profileDraft],
      ["m-1"],
      ["m-1", true],
      [{ profileId: "m-1" }],
      [],
      [appearanceSettings],
      // 创作空间提示词三枚：读与复位无参；存只递整份快照（一个路径都不出渲染层）。
      [],
      [createDefaultWorkspaceAgentPrompts()],
      [],
      // 壁纸三条（2026-12-14）：三条都是空实参——路径递不出去，这一列就是那道形状的证明。
      [],
      [],
      [],
      // 参考图 OCR（2026-12-15）：空实参——图路径同样递不出去。
      [],
      [],
      [".mochen/changes/2026-10-05T12-00-00-000Z/chapters/01-开局.md.bak"],
      [".mochen/changes/2026-10-05T12-00-00-000Z/chapters/01-开局.md.bak", "chapters/01-开局.md"],
      [".mochen/changes/2026-10-05T12-00-00-000Z/chapters/01-开局.md.bak", "fp-now"],
      // 保留上限三枚：读与立即清理不带实参，存只递**整个对象**（preload 一个字都不许拆）。
      [],
      [{ maxCount: 10, maxBytes: 5 * 1024 * 1024 }],
      [],
      // 回程那一枚的实参：整个 { ok, blocked } 对象原样出网，preload 一个字都不许拆。
      [{ ok: false, blocked: [{ relPath: "chapters/01-开局.md", message: "盘满" }] }],
      ["subscribe"],
      ["subscribe"],
      // 章末摘要推送（2026-12-18）：订阅一枚，不带任何实参。
      ["subscribe"],
      // 备份三枚的实参：create 只递档位、list 不收东西、restore 只递备份目录名。
      // **一个盘上路径都不许出现**——恢复往哪儿写由主进程按书根拼。
      ["daily"],
      [],
      ["book-2026-10-10-19-52-30"],
      // 整本备份文件两条：导出无参；恢复只递一个档位词（选文件框在主进程）。
      [],
      ["overwrite"],
      // 导入两枚的实参：预览不收东西（选文件框、读字节都在主进程）；
      // 提交只收标题+正文清单——**一个路径都不许出现**，chapters/<标题>.md 由主进程拼。
      [],
      [{ chapters: [{ title: "第一章", content: "正文" }] }],
      // 全书替换的实参：整个对象原样出网（preload 一个字都不许拆或补）。
      [{ query: "小明", replacement: "阿明" }],
      // WebDAV 六条的实参：config-get / verify / push / list 不收东西；
      // config-save 只递整个配置草稿（密钥三态见 contracts），pull 只递远程备份目录名——
      // **一个服务器地址、一个盘上路径、一个 bookId 都不递**。
      [],
      [{ url: "https://nas.local/dav/", username: "alice" }],
      [],
      [],
      [],
      ["book-2026-10-15-12-00-00"],
      // 上传到素材库两条的实参：都是空数组——一个路径都不许出现（框在主进程弹）。
      [],
      [],
      // DSH 插件三条的实参（2026-12-14）：列无参；装与卸都只递一个字符串，
      // **一个 profile 路径、一个 pnpm 可执行文件路径都不许出现**（都由主进程定）。
      [],
      ["dsh-feiyu-mood"],
      ["dsh-feiyu-mood"],
      // DSH 界面内嵌三条的实参（2026-12-14）：打开与挪位置只递 x/y/宽/高四格（**地址不在这里**），
      // 收起无参。窗口那侧会把越界的夹回内容区。
      [{ x: 10, y: 20, width: 800, height: 600 }],
      [{ x: 12, y: 22, width: 800, height: 600 }],
      [],
      // 免费模型两枚（2026-12-16）：读状态无参；开关只递 true，地址不经过渲染层。
      [],
      [true],
      [{ path: "/summary" }],
      // SkillHub 三条的实参：整个查询对象原样出网；分类无参；计划只递 owner 与 name 两个名字。
      [{ page: 1, pageSize: 20, category: "", query: "" }],
      [],
      ["dsh-market", "dsh-market"]
    ]);
    // 渲染层只拿到这些方法：invoke/on/ipcRenderer 一个字都不许泄漏成键；名单是整份方法面（旧技能 / 插件名字也留着，截一半反而弱化，理由见头注释）。
    expect(Object.keys(api).sort()).toEqual([
      // 壁纸三条（2026-12-14）：进点名册与其它「往用户磁盘写 / 从磁盘读图」的通道同一规矩——
      // 少一枚外观页那三枚按钮调不到，多一枚就是多开的口子。三条按 Object.keys().sort() 的字母序各就各位。
      "appearanceClearWallpaper",
      "appearanceGet",
      // 读回壁纸（2026-12-14）：无参，盘的落点由主进程定。
      "appearanceLoadWallpaper",
      "appearancePickWallpaper",
      "appearanceSave",
      // 允许插件运行（2026-11-26）：进点名册与其它插件通道同一规矩——少一枚面板点不到，
      // 多一枚就是多开的口子。
      "approvePluginConsent",
      // 读另一本书的设定（2026-11-24）：只读通道也进点名册——名单与通道表一起对账。
      // 点名册按 Object.keys().sort() 的字母序断言，b 在 t 前面。
      "biblePeek",
      "buildExport",
      // 保留上限三枚（2026-10-06 批次 5-⑧）：决定写盘时删掉多少历史，同样进点名册。
      "changesPruneNow",
      "changesRetentionGet",
      "changesRetentionSave",
      // DSH 界面收起（2026-12-14）：只关掉主进程那块内嵌视图，进点名册钉住方法面。
      "closeDshUi",
      "closeZhuqueUi",
      "contextPreview",
      // 网页转技能（2026-11-10）：进点名册与其它技能通道同一规矩——多一枚就是多开的口子。
      "convertWebpageSkill",
      "createBook",
      // 整书备份三枚（2026-10-10）：「备不备/备到哪」的档位与目录名是渲染层仅有的发言权，
      // 和其它改稿通道一样进这份点名册：少一枚面板调不到，多一枚就是多开的口子。
      "createBookBackup",
      "createDoc",
      "decideProposal",
      // 逐行对比（2026-10-13）：改稿历史那一扇进这份点名册，与另外几枚改稿通道同一规矩。
      "diffChange",
      // 两版对照（2026-12-01）：同一篇两条备份互比，只读，但仍进点名册钉住 preload 的方法面。
      "diffChangePair",
      // 多稿两枚（P0-②）：选稿要把某一稿真的写进盘，丢稿是那集的收尾——
      // 进这份点名册的理由与别的改稿通道一致：少一枚面板点不到，多一枚就是多开的口子。
      "discardDrafts",
      // 整本备份文件（2026-12-02）：导出与从文件恢复各一枚，进点名册同一规矩。
      "exportBookArchive",
      // 作品库（2026-10-21）：清单读回与「划掉一条」都进点名册，多一枚就是多开的口子。
      "forgetRecentBook",
      "freeModelApi",
      // 免费模型两枚（2026-12-16）：拨开关会起停网关并改盘上的启用模型，进点名册同一规矩。
      "freeModelStatus",
      // 技能市场三枚（2026-10-07 批次 5-㉖）。装/卸是**往用户磁盘写**的两枚通道，
      // 和其它改稿通道一样进这份点名册：少一枚面板调不到，多一枚就是多开的口子。
      // 导入技能包两条（2026-12-12）：都是**往用户磁盘写**的通道，与技能市场那三枚同一规矩——
      // 少一枚面板点不到，多一枚就是多开的口子。
      "importSkillPackFolder",
      // 覆盖重导（2026-12-12）：无参、只能重试「刚才被同名拒掉的那一份」，但它同样写盘，
      // 所以照样进这份点名册。
      "importSkillPackOverwrite",
      "importSkillPackZip",
      "importTxtCommit",
      "importTxtPreview",
      // DSH 插件三条（2026-12-14）：装的是应用自有 profile 里的外部 bundle，但同样是
      // **往用户磁盘写**的通道——进点名册同一规矩：少一枚面板点不到，多一枚就是多开的口子。
      "installDshPlugin",
      "installMarketSkill",
      // 在线技能源（2026-11-10）：只递地址文本 / 草稿 / 目录名，落盘位置由主进程解析。
      "installRemoteSkill",
      "interruptTurn",
      "listBookBackups",
      "listChanges",
      "listDshPlugins",
      "listMarket",
      "listModels",
      "listPlugins",
      // 作品库（2026-10-21）：最近打开/新建过的书，按时间倒序。
      "listRecentBooks",
      "listRemoteSkills",
      "listSessions",
      // 留档清单（2026-12-13）：无参——`.backup` 下有什么由主进程枚举。
      "listSkillBackups",
      // SkillHub 广场三条同样进点名册：少一枚广场点不到，多一枚就是多开的口子。
      "listSkillHubCategories",
      "listSkillHubPlugins",
      "listSkills",
      // 回收站四条（2026-10-10）：删=移动进 .mochen/trash，还原=按小抄搬回，彻底删=正文带小抄一起删。
      // 进点名册的理由与别的改稿通道一致：少一枚面板调不到，多一枚就是多开的口子。
      "listTrash",
      "loadSession",
      // 素材库联网搜索（2026-10-24）：出网在主进程（web-search.ts 那条源链），渲染层只递一个搜索词。
      // 它不是改稿通道、不写盘——进点名册是为了钉住 preload 的方法面（多一枚就是多开的口子）。
      "materialsFetch",
      "materialsSearch",
      // DSH 界面挪位置（2026-12-14）：只递一块矩形，进点名册钉住方法面。
      "moveDshUi",
      "moveZhuqueUi",
      "notify",
      "onAgentEvent",
      // 章末摘要推送（2026-12-18）：只订阅、不写盘，进点名册钉住方法面。
      "onBookRecap",
      // 退出握手两枚（2026-10-09 P0-6）：去的那枚只能订阅、回的那枚只能 invoke，
      // 一起进这份点名册——少一枚主进程就永远等不到回程。
      "onQuitFlushRequest",
      "openBook",
      // DSH 界面打开（2026-12-14）：地址由主进程从内核取，渲染层只递一块矩形。
      "openDshUi",
      "openProviderKeyPage",
      // 留档两条（2026-12-13）：打开目录、把上一版恢复回来——都无参；少一枚那颗钮点不动。
      "openSkillBackupDir",
      "openWebSource",
      "openZhuqueUi",
      "pickBookDirectory",
      "pickDraft",
      // 参考图 OCR（2026-12-15）：无参、只读用户刚选的那张图；进点名册钉住方法面。
      "pickImageOcr",
      // 看插件改动（2026-11-26）：进点名册与其它插件通道同一规矩——少一枚面板点不到，
      // 多一枚就是多开的口子。
      "pluginConsentDiff",
      "previewRemoteSkill",
      "profileEnable",
      "profileRemove",
      "profileUpsert",
      "proposalDiff",
      "providerConnectionRemove",
      "providerQuota",
      "providerSave",
      "providerVerify",
      "providerView",
      "purgeTrash",
      "quitFlushDone",
      // 设定数据两枚（2026-10-09 P0-7）：读与写各一条，键走白名单、路径由主进程拼。
      "readBookData",
      "readChange",
      "readDoc",
      "readPluginSource",
      "readSkill",
      "readZhuqueUi",
      "redeemSkill",
      // 只重算一篇（2026-10-10 P1-4 后半）：它进这份点名册的理由与别的改稿通道一样——
      // 少一枚渲染层就调不到（退回整本重扫），多一枚就是多开的口子。
      "refreshDoc",
      "removeDshPlugin",
      "removeSkill",
      // 改文件名（2026-11-20）：改名 + 迁移 chapterOrder / recaps 两处键由主进程一次做完。
      // 进这份点名册与别的改稿通道同一规矩：少一枚 preload 调不到，多一枚就是多开的口子。
      "renameDoc",
      // 全书替换（2026-10-15）：这条通道会把整本书翻一遍，和其它改稿通道一样进这份点名册：
      // 少一枚面板点不到、多一枚就是多开的口子。
      "replaceAllInBook",
      "restoreBookArchive",
      "restoreBookBackup",
      "restoreChange",
      // 留档两条（2026-12-13）：后者只递两个名字（技能名 + 留档目录名），盘上有没有由主进程重判。
      "restoreSkillBackup",
      "restoreSkillBackupAt",
      "restoreTrash",
      "saveAuthoredSkill",
      "saveFile",
      "saveMeta",
      "setUtility",
      // 设置备份两条（2026-12-03）：包里的模型配置段由主进程读写，但方法面仍进点名册。
      "settingsBackupExport",
      "settingsBackupImportProvider",
      "skillHubInstallPlan",
      "startTurn",
      // 免费模型开关（2026-12-16）：true＝用免费模型；进点名册钉住方法面。
      "switchFreeModel",
      "togglePlugin",
      // 删除作品（2026-11-24）：整本书目录进回收站是往用户磁盘写的一条，进点名册同一规矩。
      "trashBook",
      // 删除那一枚与「检查更新」一枚（2026-10-10）：检查只报告不下载，更新源在主进程里。
      "trashDoc",
      "uninstallMarketSkill",
      "uninstallPlugin",
      "updateCheck",
      // 下载并安装（2026-12-12）：会把安装包拉下来并退出安装，同样进点名册——多一枚就是多开的口子。
      "updateInstall",
      // 上传到素材库两枚（2026-12-13）：都是**往当前书里写**的通道，与其它写盘通道同一规矩——
      // 少一枚面板点不到，多一枚就是多开的口子。
      "uploadMaterialsFiles",
      "uploadMaterialsFolder",
      // WebDAV 六条（2026-10-15）：远程备份进这份点名册，与本地整书备份同一档理由——
      // 少一枚面板调不到、多一枚就是多开的口子。
      "webdavConfigGet",
      "webdavConfigSave",
      "webdavList",
      "webdavPull",
      "webdavPush",
      "webdavVerify",
      // 创作空间主智能体提示词三枚（2026-12-17）：会往用户磁盘写提示词，进点名册同一规矩。
      "workspaceAgentPromptsGet",
      "workspaceAgentPromptsReset",
      "workspaceAgentPromptsSave",
      "writeBookData",
      "writeDoc"
    ]);
  });

  it("loadSession 指名 sessionId：两个实参按顺序原样出网", async () => {
    const { api, calls } = harness();
    await api.loadSession("chapters/02-潮信.md", "s-9");
    expect(calls).toEqual([
      { channel: "agent:load-session", args: ["chapters/02-潮信.md", "s-9"] }
    ]);
  });
});

describe("createIpcOn", () => {
  it("退订撤的是 on 注册的同一个引用：退订后推送不再送达", () => {
    // 假 ipc：自记 listeners，按引用注册/移除，并按 electron 语义以 (event, payload) 派发。
    const registered = new Map<string, (...args: unknown[]) => void>();
    let removedListener: ((...args: unknown[]) => void) | null = null;
    const ipc = {
      on: (channel: string, listener: (...args: unknown[]) => void) => {
        registered.set(channel, listener);
      },
      removeListener: (channel: string, listener: (...args: unknown[]) => void) => {
        removedListener = listener;
        // 只有引用完全一致才真正撤除——对齐 electron 的按引用移除。
        if (registered.get(channel) === listener) registered.delete(channel);
      }
    };
    const emit = (payload: unknown) => {
      const listener = registered.get(IPC_CHANNELS.agentEvent);
      listener?.({}, payload);
    };

    const on = createIpcOn(ipc);
    const got: unknown[] = [];
    const off = on(IPC_CHANNELS.agentEvent, (payload) => got.push(payload));
    const wrapped = registered.get(IPC_CHANNELS.agentEvent);
    if (wrapped === undefined) throw new Error("on 必须把包装后的监听注册进去");

    emit({ type: "turn-start", turnId: "t1", threadKey: "a" });
    expect(got.length).toBe(1);

    off();
    // 核心断言：removeListener 收到的引用与 on 注册的必须是同一个。
    expect(removedListener).toBe(wrapped);

    emit({ type: "turn-start", turnId: "t2", threadKey: "a" });
    expect(got.length).toBe(1);
  });
});

describe("生产组合：createRendererApi + createIpcOn（真正进 contextBridge 的那一对接线）", () => {
  it("订阅→推送到达→退订→再推送不到达，且撤的就是注册的那个引用", () => {
    // 假 ipcRenderer：按引用注册/移除，并按 electron 语义以 (event, payload) 派发。
    const registered = new Map<string, (...args: unknown[]) => void>();
    const removed: { channel: string; listener: (...args: unknown[]) => void }[] = [];
    const fakeIpc = {
      on: (channel: string, listener: (...args: unknown[]) => void) => {
        registered.set(channel, listener);
      },
      removeListener: (channel: string, listener: (...args: unknown[]) => void) => {
        removed.push({ channel, listener });
        if (registered.get(channel) === listener) registered.delete(channel);
      }
    };
    const emit = (payload: unknown) => {
      registered.get(IPC_CHANNELS.agentEvent)?.({}, payload);
    };

    const api = createRendererApi(
      () => Promise.resolve({ ok: true }) as Promise<never>,
      createIpcOn(fakeIpc)
    );
    const got: AgentOutbound[] = [];
    const off = api.onAgentEvent((payload) => got.push(payload));
    const wrapped = registered.get(IPC_CHANNELS.agentEvent);
    if (wrapped === undefined) throw new Error("onAgentEvent 必须经 createIpcOn 注册出监听器");

    emit({ type: "turn-start", turnId: "t1", threadKey: "a" });
    expect(got.map((payload) => payload.turnId)).toEqual(["t1"]);

    off();
    expect(removed.length).toBe(1);
    // 同引用断言：removeListener 拿到的必须是 on 注册的那个包装器，否则监听器永久泄漏。
    expect(removed[0]?.listener).toBe(wrapped);
    expect(removed[0]?.channel).toBe(IPC_CHANNELS.agentEvent);

    emit({ type: "turn-start", turnId: "t2", threadKey: "a" });
    expect(got.map((payload) => payload.turnId)).toEqual(["t1"]);
  });
});

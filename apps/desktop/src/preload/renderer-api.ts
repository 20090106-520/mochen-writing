import {
  IPC_CHANNELS,
  type AgentOutbound,
  type BookRecapPush,
  type ConnectionDraft,
  type ContextPreviewQuery,
  type DecideInput,
  type ExportResult,
  type ModelListQuery,
  type ProfileDraft,
  type RendererApi,
  type StartTurnInput
} from "@mochen/contracts";

type Invoke = (channel: string, ...args: unknown[]) => Promise<never>;
type On = (channel: string, listener: (payload: unknown) => void) => () => void;

/** ipcRenderer 的订阅面：只用到 on / removeListener，测试处传自记 listeners 的假对象。 */
interface IpcLike {
  on(channel: string, listener: (...args: unknown[]) => void): void;
  removeListener(channel: string, listener: (...args: unknown[]) => void): void;
}

/**
 * 造一个 On：包装后的「同一个引用」既交给 on 注册、也交给 removeListener 撤除。
 * electron 按引用移除——若把原始 listener 交给 removeListener，包装后的箭头撤不掉，
 * 监听器会永久泄漏。这条性质必须由本工厂（不 import electron）承载才能单测。
 */
export function createIpcOn(ipc: IpcLike): On {
  return (channel, listener) => {
    const wrapped = (...args: unknown[]) => listener(args[1]);
    ipc.on(channel, wrapped);
    return () => ipc.removeListener(channel, wrapped);
  };
}

export function createRendererApi(invoke: Invoke, on: On): RendererApi {
  return {
    pickBookDirectory: () => invoke(IPC_CHANNELS.bookPick),
    openBook: (rootPath) => invoke(IPC_CHANNELS.bookOpen, rootPath),
    createBook: (input) => invoke(IPC_CHANNELS.bookCreate, input),
    // 作品库（2026-10-21）：读整份清单 / 划掉一条（只动清单，不删书）。
    listRecentBooks: () => invoke(IPC_CHANNELS.bookRecent),
    forgetRecentBook: (rootPath) => invoke(IPC_CHANNELS.bookForget, rootPath),
    // 删除作品（2026-11-24）：整本书目录移进系统回收站。只递书根——删哪本、
    // 怎么删（先关书、清单同步移除）全在主进程，preload 不判不拼。
    trashBook: (rootPath) => invoke(IPC_CHANNELS.bookTrash, rootPath),
    // 读另一本书的设定条目（2026-11-24）：只递书根，只读不写；合并与写盘在渲染层当前书那侧。
    biblePeek: (rootPath) => invoke(IPC_CHANNELS.biblePeek, rootPath),
    saveMeta: (meta) => invoke(IPC_CHANNELS.bookSaveMeta, meta),
    readDoc: (relPath) => invoke(IPC_CHANNELS.docRead, relPath),
    writeDoc: (relPath, content, expectedFingerprint) =>
      invoke(IPC_CHANNELS.docWrite, relPath, content, expectedFingerprint),
    createDoc: (relPath, title) => invoke(IPC_CHANNELS.docCreate, relPath, title),
    // 改文件名（2026-11-20）：只递旧路径与新标题；新路径由主进程用 planDocRelPath 规划，
    // 迁移 chapterOrder/recaps 也在主进程一次做完——preload 不判、不拼。
    renameDoc: (relPath, title) => invoke(IPC_CHANNELS.docRename, relPath, title),
    // 只重算一篇（P1-4 后半）：这一层照旧不加判定——递出去的就是那一条相对路径，
    // 「算不出就退回整本重扫」的分支住在渲染层，preload 里写第二份判据迟早与它分家。
    refreshDoc: (relPath) => invoke(IPC_CHANNELS.docRefresh, relPath),
    // 设定数据（P0-7）：只递键，路径由主进程按白名单拼。preload 这一层不做判定，也不加判定——
    // 在这里顺手 `if (!keys.includes(key))` 就是第二份白名单，将来两处迟早不一样。
    readBookData: (key) => invoke(IPC_CHANNELS.bookDataRead, key),
    writeBookData: (key, json) => invoke(IPC_CHANNELS.bookDataWrite, key, json),
    startTurn: (input: StartTurnInput) => invoke(IPC_CHANNELS.agentStartTurn, input),
    interruptTurn: (turnId) => invoke(IPC_CHANNELS.agentInterrupt, turnId),
    decideProposal: (input: DecideInput) => invoke(IPC_CHANNELS.agentDecide, input),
    // 多稿采样的两条收尾（P0-②）：只递句柄与稿序号——候选正文与落盘全在主进程，
    // 渲染层连一个字的正文都递不回去（理由见 contracts/ipc.ts 的 `agentPickDraft` 那段）。
    pickDraft: (input) => invoke(IPC_CHANNELS.agentPickDraft, input),
    discardDrafts: (input) => invoke(IPC_CHANNELS.agentDiscardDrafts, input),
    proposalDiff: (proposalId) => invoke(IPC_CHANNELS.agentDiff, proposalId),
    loadSession: (threadKey, sessionId) =>
      invoke(IPC_CHANNELS.agentLoadSession, threadKey, sessionId),
    listSessions: () => invoke(IPC_CHANNELS.agentListSessions),
    contextPreview: (query: ContextPreviewQuery) => invoke(IPC_CHANNELS.agentContextPreview, query),
    providerView: () => invoke(IPC_CHANNELS.providerGet),
    providerSave: (draft: ConnectionDraft) => invoke(IPC_CHANNELS.providerSave, draft),
    providerConnectionRemove: (connectionId: string) =>
      invoke(IPC_CHANNELS.providerConnectionRemove, connectionId),
    // 第二实参永远留位（没传草稿是 undefined）：preload 偷偷丢参，census 一测就红。
    listModels: (query?: ModelListQuery) => invoke(IPC_CHANNELS.providerListModels, query),
    providerVerify: (connectionId: string) => invoke(IPC_CHANNELS.providerVerify, connectionId),
    // 剩余额度：只递连接 id，地址与密钥主进程自己取。
    providerQuota: (connectionId: string) => invoke(IPC_CHANNELS.providerQuota, connectionId),
    // 只递 providerId，密钥页地址由主进程从预设表查——渲染层递不了任意 URL 出去。
    openProviderKeyPage: (providerId: string) => invoke(IPC_CHANNELS.appOpenExternal, providerId),
    // 唯一递 URL 的一条：主进程按 http/https 白名单放行，别的 scheme 一律拒
    // （策略与理由见 main/web-source-link.ts）。
    openWebSource: (url: string) => invoke(IPC_CHANNELS.appOpenWebSource, url),
    // 朱雀检测内嵌（2026-12-16）：三条都不收 URL——地址写死在主进程，渲染层只递矩形
    // （或什么也不递）。与 openDshUi 同一口径。
    openZhuqueUi: (rect) => invoke(IPC_CHANNELS.zhuqueUiOpen, rect),
    moveZhuqueUi: (rect) => invoke(IPC_CHANNELS.zhuqueUiMove, rect),
    closeZhuqueUi: () => invoke(IPC_CHANNELS.zhuqueUiClose),
    // 读检测结果（2026-12-16）：无参——探测脚本与洗数据的活都在主进程，渲染层递不进任何东西。
    readZhuqueUi: () => invoke(IPC_CHANNELS.zhuqueUiRead),
    profileUpsert: (draft: ProfileDraft) => invoke(IPC_CHANNELS.providerProfileUpsert, draft),
    profileRemove: (id: string) => invoke(IPC_CHANNELS.providerProfileRemove, id),
    profileEnable: (id: string, enabled: boolean) =>
      invoke(IPC_CHANNELS.providerProfileEnable, id, enabled),
    // 后台杂活模型（2026-11-20）：null = 跟随主模型；写作轮不受影响。
    setUtility: (profileId: string | null) =>
      invoke(IPC_CHANNELS.providerSetUtility, { profileId }),
    appearanceGet: () => invoke(IPC_CHANNELS.appearanceGet),
    appearanceSave: (settings) => invoke(IPC_CHANNELS.appearanceSave, settings),
    // 创作空间主智能体提示词（2026-12-17）：三枚只读/整份写，形状由 contracts 的 zod 守。
    workspaceAgentPromptsGet: () => invoke(IPC_CHANNELS.workspaceAgentPromptsGet),
    workspaceAgentPromptsSave: (settings) =>
      invoke(IPC_CHANNELS.workspaceAgentPromptsSave, settings),
    workspaceAgentPromptsReset: () => invoke(IPC_CHANNELS.workspaceAgentPromptsReset),
    listSkills: () => invoke(IPC_CHANNELS.skillsList),
    readSkill: (source, relPath) => invoke(IPC_CHANNELS.skillsRead, source, relPath),
    // 技能兑换码：只递一整串码，装到哪个目录由主进程解码后自己拼——preload 不加判定。
    redeemSkill: (code) => invoke(IPC_CHANNELS.skillsRedeem, code),
    // 在线技能源（2026-11-10）：只递一个地址字符串。仓库坐标、目录名、落盘位置全由主进程解析，
    // preload 不拼 URL、不加判定——多加一份判据就是第二份，迟早与主进程不一致。
    listRemoteSkills: (idOrUrl) => invoke(IPC_CHANNELS.skillsRemoteList, idOrUrl),
    previewRemoteSkill: (url) => invoke(IPC_CHANNELS.skillsRemotePreview, url),
    installRemoteSkill: (url) => invoke(IPC_CHANNELS.skillsRemoteInstall, url),
    // 网页转技能：只递一条 URL，抓取、转写、落盘全在主进程。
    convertWebpageSkill: (url) => invoke(IPC_CHANNELS.skillsWebpageConvert, url),
    // 自己写 / 删：草稿与目录名由主进程校验，preload 只转手。
    saveAuthoredSkill: (draft) => invoke(IPC_CHANNELS.skillsAuthorSave, draft),
    removeSkill: (dirName) => invoke(IPC_CHANNELS.skillsRemove, dirName),
    // 导入技能包两条（2026-12-12）：**没有参数**。选文件框与选目录框都由主进程弹，
    // 渲染层连一个路径都递不进来——「往任意目录写」这条路在 preload 这层就不存在。
    importSkillPackZip: () => invoke(IPC_CHANNELS.skillsImportPack),
    importSkillPackFolder: () => invoke(IPC_CHANNELS.skillsImportFolder),
    // 覆盖重导（2026-12-12）：同样无参。要覆盖哪一份不在参数里，而是主进程记着
    // 「刚才因为同名被拒的那一次」——渲染层连「覆盖谁」都说不出来，只能请求重试。
    importSkillPackOverwrite: () => invoke(IPC_CHANNELS.skillsImportOverwrite),
    // 打开留档目录（2026-12-12）：同样无参——`<全局技能根>/.backup` 由主进程拼，
    // 渲染层连「打开哪个目录」都说不出来（否则这颗钮就是一条打开任意目录的旁路）。
    openSkillBackupDir: () => invoke(IPC_CHANNELS.skillsOpenBackup),
    // 恢复上一版（2026-12-13）：同样无参——恢复谁、从哪份留档恢复，只有主进程的会话记忆知道。
    restoreSkillBackup: () => invoke(IPC_CHANNELS.skillsRestoreBackup),
    // 留档清单 / 按版本恢复（2026-12-13）：前者无参；后者只透传两个名字——
    // 盘上有没有这一份、能不能动、动哪儿，全由主进程重新枚举后自己判。
    listSkillBackups: () => invoke(IPC_CHANNELS.skillsListBackups),
    restoreSkillBackupAt: (target) =>
      invoke(IPC_CHANNELS.skillsRestoreBackupAt, target.dirName, target.backupName),
    // 技能市场三条（2026-10-07）。装/卸只传清单里的 dirName 字符串，
    // 路径一律由主进程按清单自己拼——渲染层碰不到绝对路径（见 skill-market-service.ts）。
    listMarket: () => invoke(IPC_CHANNELS.marketList),
    installMarketSkill: (dirName) => invoke(IPC_CHANNELS.marketInstall, dirName),
    uninstallMarketSkill: (dirName) => invoke(IPC_CHANNELS.marketUninstall, dirName),
    // 插件四条（2026-10-07 批次 5-㉚）。与技能市场同一条：渲染层只递安装名，
    // 路径由主进程拼——它碰不到绝对路径，也就没有「传个 ../ 就能读到别处」这条路。
    listPlugins: () => invoke(IPC_CHANNELS.pluginsList),
    togglePlugin: (dirName, enabled) => invoke(IPC_CHANNELS.pluginsToggle, dirName, enabled),
    uninstallPlugin: (dirName) => invoke(IPC_CHANNELS.pluginsUninstall, dirName),
    readPluginSource: (dirName) => invoke(IPC_CHANNELS.pluginsSource, dirName),
    approvePluginConsent: (dirName) => invoke(IPC_CHANNELS.pluginsConsent, dirName),
    pluginConsentDiff: (dirName) => invoke(IPC_CHANNELS.pluginsConsentDiff, dirName),
    // DSH 插件三条（2026-12-14）：另一套插件——装在应用自有的 DSH profile 里，由 DSH 的
    // pluginManager 用 pnpm 装。列无参；装只递一句 spec；卸只递 bundle 名。
    // 落到哪个 profile、用哪份 pnpm、失败怎么回滚，全在主进程，这里一字不判。
    listDshPlugins: () => invoke(IPC_CHANNELS.dshPluginsList),
    installDshPlugin: (spec) => invoke(IPC_CHANNELS.dshPluginsInstall, spec),
    removeDshPlugin: (name) => invoke(IPC_CHANNELS.dshPluginsRemove, name),
    // DSH 界面内嵌（2026-12-14）：打开/挪位置各收一块矩形（页面里那块区域的 x/y/宽/高），
    // 收起无参。地址由主进程从内核里取（带一次性 token），渲染层递不进 URL。
    openDshUi: (rect) => invoke(IPC_CHANNELS.dshUiOpen, rect),
    moveDshUi: (rect) => invoke(IPC_CHANNELS.dshUiMove, rect),
    closeDshUi: () => invoke(IPC_CHANNELS.dshUiClose),
    // 免费模型两枚（2026-12-16）：读状态无参；开关只递一个布尔值，地址与切哪条模型全在主进程。
    freeModelStatus: () => invoke(IPC_CHANNELS.dshFreeModelStatus),
    switchFreeModel: (on) => invoke(IPC_CHANNELS.dshFreeModelSwitch, on),
    // 免费模型原生页面（2026-12-16）：只递白名单端点名、方法与一层对象载荷；地址与鉴权不出主进程。
    freeModelApi: (request) => invoke(IPC_CHANNELS.dshFreeModelApi, request),
    // 改稿历史六枚。回滚那条的第二实参是**盘上此刻**的指纹（与 docWrite 同一口径），
    // 少传一个不封 new Error：主进程边界自己会拒，渲染层不该在这里造第二套规则。
    listChanges: () => invoke(IPC_CHANNELS.changesList),
    readChange: (backupRelPath) => invoke(IPC_CHANNELS.changesRead, backupRelPath),
    // 逐行对比（2026-10-13）：diff 文本由主进程算好交回来，渲染层只染颜色——
    // 算法那份真身在 agent-runtime，而渲染层禁 import 它（判据见 contracts/ipc.ts 的 proposalDiff）。
    diffChange: (backupRelPath, docRelPath) =>
      invoke(IPC_CHANNELS.changesDiff, backupRelPath, docRelPath),
    // 两条备份互相比（2026-12-01）：只递两个句柄与篇名，读哪两份、怎么比都在主进程。
    diffChangePair: (backupARelPath, backupBRelPath, docRelPath) =>
      invoke(IPC_CHANNELS.changesDiffPair, backupARelPath, backupBRelPath, docRelPath),
    restoreChange: (backupRelPath, expectedFingerprint) =>
      invoke(IPC_CHANNELS.changesRestore, backupRelPath, expectedFingerprint),
    // 保留上限三枚（2026-10-06 批次 5-⑧）。这里只转发：夹范围、判 persisted、挑删哪些
    // 全在主进程与 fs-store 那边，渲染层再写一遍就等于三处上限可能互不一致。
    changesRetentionGet: () => invoke(IPC_CHANNELS.changesRetentionGet),
    changesRetentionSave: (retention) => invoke(IPC_CHANNELS.changesRetentionSave, retention),
    changesPruneNow: () => invoke(IPC_CHANNELS.changesPruneNow),
    saveFile: (content, filename, title) =>
      invoke(
        IPC_CHANNELS.saveFileExport,
        content,
        filename,
        title ?? "保存文件"
      ) as Promise<boolean>,
    // 设置备份（2026-12-03）：两条都只递 JSON 文本；模型连接与加密密钥由主进程读写。
    settingsBackupExport: (bundleJson, filename) =>
      invoke(IPC_CHANNELS.settingsBackupExport, bundleJson, filename),
    settingsBackupImportProvider: (sectionJson) =>
      invoke(IPC_CHANNELS.settingsBackupImportProvider, sectionJson),
    // 组装导出内容（2026-10-05 批次 5-②）：EPUB 要 node:zlib，只能在主进程跑。
    // 这里只做字面转发，不校验形状——与本文件其余方法同一条口径。
    buildExport: (docs, meta, options) =>
      invoke(IPC_CHANNELS.buildExport, docs, meta, options) as Promise<ExportResult>,
    notify: (title, body) => {
      void invoke(IPC_CHANNELS.appNotify, title, body);
    },
    onAgentEvent: (listener) =>
      on(IPC_CHANNELS.agentEvent, (payload) => listener(payload as AgentOutbound)),
    // 章末摘要推送（2026-12-18）：主进程写完 book.json 的 recaps 后推来的一格；
    // 只转发书 id / 路径 / 摘要正文，preload 不判定也不拼路径（对书由渲染层按 bookId 认）。
    onBookRecap: (listener) =>
      on(IPC_CHANNELS.bookRecap, (payload) => listener(payload as BookRecapPush)),
    /**
     * 退出握手（2026-10-09 P0-6）两条。
     *
     * 去的这条是主进程→渲染层的推送，没有载荷：主进程只说「先把稿子落盘」，
     * 落哪几篇、怎么落全在渲染层自己的内存里。回的那条只递 `{ ok, blocked }`——
     * 渲染层能说明「哪一篇落不下去、为什么」，但递不出路径，也就决定不了主进程往哪儿写。
     */
    onQuitFlushRequest: (listener) => on(IPC_CHANNELS.appFlushQuitRequest, () => listener()),
    quitFlushDone: (reply) => invoke(IPC_CHANNELS.appFlushQuitDone, reply),
    // 更新两条（检查 2026-10-10 / 下载并安装 2026-12-12）：更新源由主进程定，渲染层递不了 URL——
    // 这里只转发。地址与装法都进不了渲染层的手，也就不存在「换个源下个别的包」这条路。
    updateCheck: () => invoke(IPC_CHANNELS.updateCheck),
    updateInstall: () => invoke(IPC_CHANNELS.updateInstall),
    // 回收站四条（2026-10-10；彻底删除 2026-12-01）：只递 relPath / trashName，盘上路径由主进程按当前书拼。
    // 「删了能不能找回」的判定全在主进程 doc-trash.ts，preload 不加第二份。
    trashDoc: (relPath) => invoke(IPC_CHANNELS.docTrash, relPath),
    listTrash: () => invoke(IPC_CHANNELS.trashList),
    restoreTrash: (trashName) => invoke(IPC_CHANNELS.trashRestore, trashName),
    purgeTrash: (trashName) => invoke(IPC_CHANNELS.trashPurge, trashName),
    // 整书备份三条（2026-10-10）：只递档位 / 备份目录名，盘上路径由主进程按当前书拼。
    // 「备不备、备到哪、恢复到哪」的判定全在主进程 book-backup.ts，preload 不加第二份。
    createBookBackup: (mode) => invoke(IPC_CHANNELS.bookBackupCreate, mode),
    listBookBackups: () => invoke(IPC_CHANNELS.bookBackupList),
    restoreBookBackup: (name) => invoke(IPC_CHANNELS.bookBackupRestore, name),
    // 整本备份文件（2026-12-02）：导出无参（落点由保存框定）；恢复只递 merge / overwrite，
    // 文件路径由主进程的选文件框定——preload 不拼路径、也不加判定。
    exportBookArchive: () => invoke(IPC_CHANNELS.bookArchiveExport),
    restoreBookArchive: (mode) => invoke(IPC_CHANNELS.bookArchiveRestore, mode),
    // TXT 导入两条（2026-10-11）：预览无参（选文件框、读字节、切章全在主进程）；
    // 提交只递标题+正文清单，`chapters/<标题>.md` 由主进程拼。preload 不加判定。
    importTxtPreview: () => invoke(IPC_CHANNELS.importPreview),
    importTxtCommit: (input) => invoke(IPC_CHANNELS.importCommit, input),
    /** 素材库联网搜索（2026-10-24）：面板里直接搜，结果直接加成素材卡（出网在主进程）。 */
    materialsSearch: (query: string) => invoke(IPC_CHANNELS.materialsSearch, query),
    /** 取一条网页的正文（2026-10-24）：搜索只给摘要，落卡前要抓全文（抓取在主进程）。 */
    materialsFetch: (url: string) => invoke(IPC_CHANNELS.materialsFetch, url),
    // 上传到素材库两条（2026-12-13）：**都没有参数**——选文件框与选目录框都由主进程弹。
    // 这里连一个路径都不递：渲染层递不了路径，就写不到书外面的任何地方。
    uploadMaterialsFiles: () => invoke(IPC_CHANNELS.materialsUploadFiles),
    uploadMaterialsFolder: () => invoke(IPC_CHANNELS.materialsUploadFolder),
    // 壁纸三条（2026-12-14）：同样**都没有参数**——选图框在主进程弹，缩放/编码/落盘也在那边。
    // 这一层一个路径都不递：渲染层递不了路径，就画不出「磁盘上任意一张图」。
    appearancePickWallpaper: () => invoke(IPC_CHANNELS.appearancePickWallpaper),
    appearanceLoadWallpaper: () => invoke(IPC_CHANNELS.appearanceLoadWallpaper),
    appearanceClearWallpaper: () => invoke(IPC_CHANNELS.appearanceClearWallpaper),
    // 参考图 OCR（2026-12-15）：**没有参数**——选图框、读图与识别也在主进程，渲染层只收原文。
    pickImageOcr: () => invoke(IPC_CHANNELS.imageOcrPick),
    // 全书替换（2026-10-15）：只递「找什么 + 换成什么」。要动哪几篇、怎么逐篇过指纹闸与备份，
    // 全在主进程 book-replace.ts 一处；这里连 relPath 都递不出去，也就没有「渲染层点哪篇」这条路。
    replaceAllInBook: (input) => invoke(IPC_CHANNELS.bookReplaceAll, input),
    // WebDAV 远程备份六条（2026-10-15）。配置那两条只递草稿（密钥三态见 contracts
    // `WebdavConfigInput`），密钥在主进程落加密分份；verify/push/list 三条无参——
    // 要落到哪台服务器哪本书哪一份，全由主进程按配置与当前书根自己拼。
    // pull 只递**远程备份目录名**（名单由 list 给出）：服务器地址与盘上落点都递不出去。
    // 这里一行判定都不加——「能不能跑」与「跑哪」都在主进程，preload 是字面转发。
    webdavConfigGet: () => invoke(IPC_CHANNELS.webdavConfigGet),
    webdavConfigSave: (input) => invoke(IPC_CHANNELS.webdavConfigSave, input),
    webdavVerify: () => invoke(IPC_CHANNELS.webdavVerify),
    webdavPush: () => invoke(IPC_CHANNELS.webdavPush),
    webdavList: () => invoke(IPC_CHANNELS.webdavList),
    webdavPull: (name) => invoke(IPC_CHANNELS.webdavPull, name),
    // SkillHub 原生插件广场（2026-12-14）：三条只读——目录 / 分类 / 安装计划。
    // 只递分页、筛选与 owner+name 两个名字；API 地址、spec 与 profile 全在主进程。
    // 真正的装卸仍走上面那两条 DSH 插件通道，这里不开第二条写盘路径。
    listSkillHubPlugins: (query) => invoke(IPC_CHANNELS.skillHubPlugins, query),
    listSkillHubCategories: () => invoke(IPC_CHANNELS.skillHubCategories),
    skillHubInstallPlan: (owner, name) => invoke(IPC_CHANNELS.skillHubInstallPlan, owner, name)
  };
}

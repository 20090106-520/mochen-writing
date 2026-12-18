/**
 * IPC 通道名清单（2026-10-21 从 ipc.ts 拆出）。
 *
 * 通道注册表与「参数形状 / 回执类型」不共享状态：前者是一张字符串常量表，后者是类型契约。
 * 合在一份文件里已经贴到 800 行预算，所以按这条边界切开——RendererApi 的签名仍在 ipc.ts。
 */
export const IPC_CHANNELS = {
  bookOpen: "book:open",
  bookSaveMeta: "book:save-meta",
  docRead: "doc:read",
  docWrite: "doc:write",
  bookPick: "book:pick",
  bookCreate: "book:create",
  /**
   * 作品库两条（2026-10-21）：`recent` 读回「我写过哪几本」，`forget` 只把一条从清单里划掉。
   *
   * 为什么单开而不是让渲染层自己记 localStorage：书是盘上的目录，换机器/换渲染层存储
   * 就全丢；而且「打开过哪本」的真身发生在主进程（`book:open` / `book:create` 成功那一刻），
   * 让渲染层再报一次就是第二种记账通路，迟早与真实打开顺序对不上。
   * `forget` 只动清单，**绝不删书目录**。
   */
  bookRecent: "book:recent",
  bookForget: "book:forget",
  /**
   * 章末摘要落盘后的推送（2026-12-18，主进程 → 渲染层，单向）。
   *
   * 摘要是后台旁路，写完一章几十秒后才回来；原先 `book.meta.recaps` 只随开书 / 重扫刷新，
   * 界面上看到的前情与摘要长期是旧版。现在 BookService.mergeRecaps 落盘成功后把这一格推过来，
   * 渲染层按 `bookId` 对上当前书才并入 `meta.recaps`——换过书就丢，绝不把上一本的摘要写进新书。
   */
  bookRecap: "book:recap",
  /**
   * 删除作品（2026-11-24）：把整本书目录移进系统回收站。
   *
   * 【为什么收 rootPath 而不是让主进程自己挑】删除的对象是「作品库清单里的某一本」，
   * 大多数时候**不是**当前打开的这一本——按当前书根拼路径反而删不了别人。
   * 【为什么是回收站不是 unlink】整本书目录一旦直删就一个字都找不回来；
   * `shell.trashItem` 进回收站，删错了还能在系统里还原。正文与设定一起走。
   * 【与 book:forget 的分工】forget 只划清单记录，盘上一个字节不动；
   * 这一条是真删——删除成功后清单同步移除该条（主进程一次做完，不给渲染层第二种通路）。
   * 若删的是当前打开的书，主进程先把书关掉（快照清空），渲染层随之回到未打开状态。
   */
  bookTrash: "book:trash",
  /**
   * 读**另一本书**的设定条目（2026-11-24，系列共享设定的第一步：复制式导入）。
   * 只读不写：入参 rootPath，出参该书的设定条目全表（读不到/坏文件回空表）。
   * 合并与写盘都在**当前书**那侧走既有通路（useStoryBibleStore → useBookFileData），
   * 这条通道不给任何写能力——「导入」是当前书自己的动作，来源书一个字节都不动。
   */
  biblePeek: "bible:peek",
  /**
   * 素材库联网搜索（2026-10-24）：面板里直接搜，结果直接加成素材卡。
   * 出网只在主进程（`web-search.ts` 那条源链），渲染层碰不到网络。
   */
  materialsSearch: "materials:search",
  /**
   * 素材库联网搜索的**取全文**那一步（2026-10-24）：搜索只给摘要，摘要当素材是纸片——
   * 落卡前要把这一页的正文抓回来。抓取复用主进程 `web-read.ts` 那条链，渲染层不碰网络。
   */
  materialsFetch: "materials:fetch",
  /**
   * 上传文件 / 文件夹到素材库（2026-12-13）。两条都**没有参数**：选文件框与选目录框
   * 都由主进程弹，渲染层连一个路径都递不进来——「往任意目录写」这条路在这一层就不存在。
   *
   * 【为什么收文件夹】用户的资料常常是 `资料/` 一整个目录（几十份设定、参考、旧稿）。
   * 让他自己一份份选是白耗时间；递归收文本类文件、跳过点目录与 `node_modules`，
   * 由主进程一次做完。
   *
   * 【非文本怎么处理】`txt / md / docx` 这类解成正文落 `materials/`；PDF、图片、压缩包
   * 这类解不出字的**原样复制**进 `materials/attachments/` 再写一张说明卡（写明路径与
   * 「文字模型读不到」这个事实）——收得住、说得清，不假装解析过。
   */
  materialsUploadFiles: "materials:upload-files",
  materialsUploadFolder: "materials:upload-folder",
  docCreate: "doc:create",
  /**
   * 只重算**一篇**文稿的 DocRef（P1-4 后半，2026-10-10）。
   *
   * 存在的理由就是省掉那一次整本重扫：改标题、吸收智能体写入这两条链路过去都靠 `openBook`
   * 把全本书每篇正文再读一遍，只为换树上那一根。主进程用与 `scanBook` 同一份判据算那一篇
   * （`fs-store` 的 `docRefFor`），顺手把它自己的快照也换成新值——两处同步，一次读盘。
   */
  docRefresh: "doc:refresh",
  /**
   * 改文件名（2026-11-20）。现有的「改标题」只动 frontmatter，文件名与 relPath 不变；
   * 名字起错了去资源管理器改，`chapterOrder` 与 `recaps` 的键立刻成孤儿。
   * 这一条由主进程一次做完：改名 + 迁移两处键 + 重扫，回执带上新 meta。
   */
  docRename: "doc:rename",
  agentStartTurn: "agent:start-turn",
  agentInterrupt: "agent:interrupt",
  agentDecide: "agent:decide",
  /**
   * 多稿采样的两条收尾动作（P0-②，2026-10-19）：选用某一稿 / 丢弃整集。
   *
   * 【为什么落盘要单开一条通道】候选稿**只在主进程内存里**（静默采样期间一个字都没落盘），
   * 渲染层手里只有预览文本。让它把选中的正文递回来再写盘，就是把「盘上写什么字」
   * 交给渲染层决定——那是第二种写盘通路。这一条只递句柄与稿序号，
   * 正文由主进程按集里存的原始事件（消息 + 提案）经**既有** `registerProposal` 全链路落盘。
   *
   * 【丢弃为什么不复用这条】丢弃是一个字都不写，成败判定与落盘那一条完全不同
   * （落盘要占线程、要发事件、要过指纹闸），合成一条只会让两边都说不清。
   */
  agentPickDraft: "agent:pick-draft",
  agentDiscardDrafts: "agent:discard-drafts",
  agentEvent: "agent:event",
  agentDiff: "agent:diff",
  providerGet: "provider:get",
  providerSave: "provider:save",
  providerConnectionRemove: "provider:connection-remove",
  providerVerify: "provider:verify",
  appOpenExternal: "app:open-external",
  appOpenWebSource: "app:open-web-source",
  /**
   * 朱雀 AI 文本检测嵌进主窗口（2026-12-16，用户要求「不要单开窗口，点击就在软件里用」）。
   *
   * 与 DSH 界面内嵌同一套：主进程开一块 `WebContentsView` 浮在页面之上，渲染层报位置
   * （open/move）与收起（close）。三条都不收 URL：地址写死在 `zhuque-navigation.ts`。
   * 第四条 `ui-read` 无参：由主进程去页面上探一次结论与逐段判定再洗干净递回来。
   */
  zhuqueUiOpen: "zhuque:ui-open",
  zhuqueUiMove: "zhuque:ui-move",
  zhuqueUiClose: "zhuque:ui-close",
  zhuqueUiRead: "zhuque:ui-read",
  providerListModels: "provider:list-models",
  /**
   * 拉当前模型的剩余额度（2026-12-05）。只在主进程出网，**只读**。
   *
   * 【为什么不复用 list-models】额度与「能不能连上」是两件事：模型列表拉得到不代表有额度接口，
   * 而额度接口在很多家压根不存在（实测 teleai 全 404）——那必须如实回 `unsupported`，
   * 而不是把「拉不到」压成「额度为 0」，那会让人以为钱花光了。
   */
  providerQuota: "provider:quota",
  providerProfileUpsert: "provider:profile-upsert",
  providerProfileRemove: "provider:profile-remove",
  providerProfileEnable: "provider:profile-enable",
  providerSetUtility: "provider:set-utility",
  skillsList: "skills:list",
  skillsRead: "skills:read",
  /**
   * 技能兑换码（离线自包含）：渲染层只递一整串码，主进程解码后把技能装进全局目录。
   * 不收路径、不收来源——码里带着技能本身，路径全由主进程按解码出的目录名拼
   * （与 market:install 同一条铁律，理由见 skill-redeem-service.ts）。
   */
  skillsRedeem: "skills:redeem",
  /**
   * 在线技能源三条（2026-11-10）：列源、取一份正文预览、把它装进全局技能目录。
   * 只收**一个地址字符串**——仓库坐标、目录名、落盘位置全由主进程解析
   * （见 skill-remote-service.ts），渲染层递不了路径，也就没有越界写这一条路。
   */
  skillsRemoteList: "skills:remote-list",
  skillsRemotePreview: "skills:remote-preview",
  skillsRemoteInstall: "skills:remote-install",
  /**
   * 网页转技能（2026-11-10 用户裁定「任意网页当技能」）：渲染层只递一个网页 URL，
   * 主进程抓正文、剥成纯文本、补上 frontmatter 落进全局技能目录。
   * 与 remote 三条同一条边界：不收路径、不收正文——抓什么、叫什么、写到哪，全由主进程判。
   */
  skillsWebpageConvert: "skills:webpage-convert",
  /**
   * 自己写技能：存一份（会在报已有同名时拒，除非显式 overwrite），删掉全局目录里的一份。
   * 删除必须在这里，不能并进 market:uninstall——市场那条只认内置清单，
   * 网上装的与自己写的都不在清单里，否则会「装得进来、删不掉」（见 skill-author-service.ts）。
   */
  skillsAuthorSave: "skills:author-save",
  skillsRemove: "skills:remove",
  /**
   * 导入技能包两条（2026-12-12）：一枚 zip（SkillHub 那种下载包）、一枚解压后的文件夹。
   *
   * 【为什么没有参数】选文件框与选目录框都由主进程弹：渲染层递不进任何路径，
   * 也就没有「往任意目录写」这条路。落点、目录名、哪些文件写得进去，全由主进程判
   * （见 skill-pack-import-service.ts）。
   * 【为什么两条而不是一条带 mode】两条通道的对话框形态不同（openFile vs openDirectory），
   * 合成一条就要在参数里塞一个字符串档位——那是给渲染层多开一格可以选的东西。
   */
  skillsImportPack: "skills:import-pack",
  skillsImportFolder: "skills:import-folder",
  /**
   * 覆盖重导（2026-12-12）。**也是无参**，而且不是「通用覆盖开关」：
   * 它只认得「上一次导入里因为同名被拒的那一份（或那几份）」，源路径在主进程的会话记忆里，
   * 渲染层照样递不进任何路径。想装另一份包只能走上面两条，再被拒一次。
   *
   * 【为什么不给 importSkillPack 加一个 overwrite 参数】那会变成渲染层可以选的「覆盖模式」，
   * 一旦默认带上就变成「静默替换用户改过的技能」——这颗钮的形状刻意做成「只能重试刚才那一下」。
   */
  skillsImportOverwrite: "skills:import-overwrite",
  /**
   * 打开留档目录（2026-12-12）。**也是无参**：要打开哪儿（`<全局技能根>/.backup`）由主进程拼，
   * 渲染层递不进路径——否则「打开目录」这颗钮就等于一条「让系统去打开任意目录」的旁路。
   */
  skillsOpenBackup: "skills:open-backup",
  /**
   * 恢复上一版（2026-12-13）。**同样无参**：恢复哪个技能、从哪一份留档恢复，全在主进程
   * 本次会话的记忆里（只有它知道刚才那一次覆盖把旧目录挪去了哪）。
   * 渲染层一旦能递路径，这颗钮就成了「把任意目录搬进技能库」的旁路——它只该表达「回到覆盖前」。
   */
  skillsRestoreBackup: "skills:restore-backup",
  /**
   * 列 `.backup` 里有哪些留档（2026-12-13）。无参：枚举哪个目录、怎么解析名字全在主进程
   * ——渲染层拿到的是「技能名 + 留档目录名 + 人话时间 + 文件数」，不是一堆路径。
   */
  skillsListBackups: "skills:list-backups",
  /**
   * 恢复**指定**那一版（2026-12-13）。有参，但只收两个名字：技能目录名 + 留档目录名。
   * 主进程会**重新枚举一遍**、只接受枚举里真实存在的那一条，再各过一道
   * `marketTargetDir` / `isPathUnderRoot`。所以这两个名字说不出一个盘上不存在的目标，
   * 更说不出一个 `.backup` 之外的路径（渲染层永远不决定动哪儿）。
   */
  skillsRestoreBackupAt: "skills:restore-backup-at",
  /**
   * 技能市场三条（2026-10-07）。装/卸只收一个清单里的 dirName，
   * 渲染层不能传路径也不能传来源——路径由主进程按清单自己拼（见 skill-market-service.ts）。
   */
  marketList: "market:list",
  marketInstall: "market:install",
  marketUninstall: "market:uninstall",
  /**
   * 插件四条（2026-10-07 批次 5-㉚）。与技能市场同一条铁律：
   * 渲染层只递**安装名**（dirName），路径由主进程拼——传路径等于让渲染层决定读写哪。
   *
   * `plugins:toggle` 一条同时管停用与启用：`enabled: boolean` 说方向。
   * 合成一条而不是两条，是因为它们的实现只有一处差别（写/不写那份停用清单）。
   */
  pluginsList: "plugins:list",
  pluginsToggle: "plugins:toggle",
  pluginsUninstall: "plugins:uninstall",
  pluginsSource: "plugins:source",
  /**
   * 允许一个插件运行（2026-11-26 的「安装前授权」第五条）。
   *
   * 插件是 `import()` 进来的真模块，与主进程同权；没允许过的一律不 import。
   * 只收安装名（与上面四条同一条铁律），指纹由主进程现算、现比——渲染层递哈希等于
   * 让不可信的那一层自己说「这份没被改过」。
   */
  pluginsConsent: "plugins:consent",
  /**
   * 「上次允许之后改了什么」（2026-11-26）。
   *
   * 只回**文件名与逐行对比**，不回内容全文——渲染层要的是「改在哪」，不是再拿一份代码去跑。
   * 与上面同一条铁律：只收安装名，快照目录与路径全由主进程拼。
   */
  pluginsConsentDiff: "plugins:consent-diff",
  /**
   * DSH 插件三条（2026-12-14）：应用自有 DSH profile 里的**外部 bundle**，由 DSH 的
   * `pluginManager` 用 pnpm 装/卸——与上面那一套本仓插件（目录 + client.js）不是一回事。
   *
   * 列无参（profile 目录由主进程定）；装只收一句 spec；卸只收 bundle 名。
   * 「落到哪个 profile、用哪份 pnpm、失败怎么回滚、要不要重启」全在主进程
   * （`dsh-plugin-ipc.ts`），渲染层递不进路径。
   */
  dshPluginsList: "dsh:plugins",
  dshPluginsInstall: "dsh:plugins:install",
  dshPluginsRemove: "dsh:plugins:remove",
  /**
   * DSH 界面嵌进主窗口（2026-12-14）。
   *
   * 用户要的是「插件直接在我的软件里用，不另开窗口」：插件的前端半身只在 DSH 的 web 界面里
   * 画得出来，所以主进程开一块 `WebContentsView` 浮在页面之上，由渲染层报位置（open/move），
   * 收起时 close。三条都不收 URL：地址由主进程从内核里取（带一次性 token），渲染层拿不到。
   */
  dshUiOpen: "dsh:ui-open",
  dshUiMove: "dsh:ui-move",
  dshUiClose: "dsh:ui-close",
  /**
   * 免费模型开关两枚（2026-12-16）：状态无参；开关只收一个布尔（true＝用免费模型）。
   * 起停内核与网关、建网关连接与档案、记回原来那条模型全在主进程——渲染层递不进地址。
   */
  dshFreeModelStatus: "dsh:free-model-status",
  dshFreeModelSwitch: "dsh:free-model-switch",
  /**
   * 免费模型原生页面的数据与动作（2026-12-16）：渲染层只递白名单端点名、方法与一层对象；
   * 服务器地址与鉴权（token 换 cookie）全在主进程。
   */
  dshFreeModelApi: "dsh:free-model-api",
  /**
   * SkillHub 原生插件广场三条（2026-12-14）：目录、分类、安装计划。
   *
   * 【为什么不在渲染层直接 fetch】渲染层没有网络出口（CSP 只放行自身与模型端点），
   * 而且「装哪个插件」的 spec 只能由主进程从 install-plan 里取后交给 DSH 的插件管理器。
   * 这三条只读：列清单/分类/计划；真正的装卸仍走上面那两条 DSH 插件通道。
   */
  skillHubPlugins: "skillhub:plugins",
  skillHubCategories: "skillhub:categories",
  skillHubInstallPlan: "skillhub:install-plan",
  /** 改稿历史：列、读一条备份、回滚一条。回滚要走指纹闸，句柄就是 backupRelPath。 */
  changesList: "changes:list",
  changesRead: "changes:read",
  changesRestore: "changes:restore",
  /**
   * 保留上限（2026-10-06 批次 5-⑧）：读 / 写 / 立即清理。
   * 「立即清理」走的是**与自动淘汰同一份** `pruneChanges`——另开一条清理逻辑就等于
   * 两份「该删哪些」的判定，将来一处改了另一处不跟着（铁律 6）。
   */
  changesRetentionGet: "changes:retention-get",
  changesRetentionSave: "changes:retention-save",
  changesPruneNow: "changes:prune-now",
  /**
   * 逐行对比一条备份与盘上此刻的那一篇（2026-10-13）。
   * 与 `agent:diff` 同一口径：**主进程算，渲染层不 import agent-runtime**。
   */
  changesDiff: "changes:diff",
  /**
   * 两条备份之间的逐行对比（2026-12-01）：版本快照的「对照两个版本」。
   * 与 `changes:diff` 同一口径——主进程算，渲染层不 import agent-runtime。
   */
  changesDiffPair: "changes:diff-pair",
  agentLoadSession: "agent:load-session",
  agentListSessions: "agent:list-sessions",
  agentContextPreview: "agent:context-preview",
  /** 创作空间主智能体提示词三条（2026-12-17）：读 / 存 / 恢复出厂。 */
  workspaceAgentPromptsGet: "workspace-agent-prompts:get",
  workspaceAgentPromptsSave: "workspace-agent-prompts:save",
  workspaceAgentPromptsReset: "workspace-agent-prompts:reset",
  appearanceGet: "appearance:get",
  appearanceSave: "appearance:save",
  /**
   * 壁纸三条（2026-12-14）：选一张 / 读回上次那张 / 移除。
   *
   * **三条都没有参数**——和 `materials:upload-*` 同一条规矩：照片框在主进程弹，
   * 落到哪个目录、叫什么名字也全由主进程定。渲染层连一个路径都递不进来，
   * 于是"把别处的文件挂上屏"这条路在这一层就不存在（壁纸是往窗口里画用户自己的图，
   * 它比素材更靠近"任意路径当资源加载"那类坑）。
   *
   * 为什么不用 `appearance:get/save` 捎带：那两条走的是 `appearance.json` 的 zod 形状，
   * 而壁纸是**一张图 + 三个观感数**，图在盘上（`wallpaper/wallpaper.jpg`）、数在渲染层偏好里。
   * 塞进外观设置就等于让一份 JSON 里躺着一次磁盘读的回执。
   */
  appearancePickWallpaper: "appearance:wallpaper-pick",
  appearanceLoadWallpaper: "appearance:wallpaper-load",
  appearanceClearWallpaper: "appearance:wallpaper-clear",
  /**
   * 参考图 OCR（2026-12-15）：选一张参考图，认图里的字，回传清洗前的原文。
   *
   * 同样**没有参数**——选图框在主进程弹、读图与 OCR 也在主进程；渲染层递不了路径。
   * 认字用 Windows 自带的 `Windows.Media.Ocr`（经 PowerShell 调 WinRT），
   * 没装中文 OCR 语言包时诚实回 `unavailable`，不拿乱码充数。
   */
  imageOcrPick: "ocr:pick",
  saveFileExport: "file:save-export",
  /**
   * 设置备份两条（2026-12-03）：导出时主进程把模型连接与加密后的密钥一起写进包；
   * 导入时只回传包里那段密文，由主进程解密并写回 credential-store——明文密钥始终不过 IPC。
   */
  settingsBackupExport: "settings:backup-export",
  settingsBackupImportProvider: "settings:backup-import-provider",
  buildExport: "file:build-export",
  appNotify: "app:notify",
  /**
   * 退出前的落盘握手（2026-10-09 全仓扫描 P0-6）。两条一对，方向相反：
   * `app:flush-quit-request` 是主进程**推**给渲染层的「先把稿子落盘」，
   * `app:flush-quit-done` 是渲染层**回**给主进程的结果。
   *
   * 为什么要一对而不是主进程自己写盘：未保存的字只在渲染进程的内存里，主进程看不见。
   * 为什么要拦这一次：`flushAllForQuit()` 早就存在且有用例，但主进程从来没人调它——
   * 用户点关闭时窗口直接销毁，那份兜底一行都没跑过。
   */
  appFlushQuitRequest: "app:flush-quit-request",
  appFlushQuitDone: "app:flush-quit-done",
  /**
   * 书内设定数据的读与写（2026-10-09 全仓扫描 P0-7）：笔记 / 故事圣经 / 写作目标
   * 从今往后落在**这本书的** `.mochen/data/` 里，不再住全局 localStorage。
   *
   * 两条都只收白名单里的键（`BOOK_DATA_KEYS`），路径由主进程拼——与 `market:install`、
   * `plugins:toggle` 同一条铁律。写的一侧必须把结果交回渲染层：原先三个 store 的
   * `save*()` 把失败 `catch {}` 吞掉，屏上永远显示「已保存」，这是第二条 P0-2 的病。
   */
  bookDataRead: "book-data:read",
  bookDataWrite: "book-data:write",
  /**
   * 检查应用更新（2026-10-10）。渲染层只有「关于」页那一颗按钮会调它；
   * 更新源没配置（MOCHEN_UPDATE_URL 为空）时返回 disabled，不报错——没配是常态不是故障。
   */
  updateCheck: "app:update-check",
  /**
   * 下载并安装新版本（2026-12-12）。与 `updateCheck` 同为「关于」页触发，
   * 但这一条会把 100MB 级的安装包真拉下来并退出安装——所以只有用户按下那颗按钮才走到。
   */
  updateInstall: "app:update-install",
  /**
   * 书稿回收站四条（2026-10-10；彻底删除 2026-12-01）。与 `doc:trash` 同一条铁律：
   * 渲染层只递 relPath / trashName，路径由主进程按当前书根拼——「删了还能找回」靠的是
   * 移进 `<书>/.mochen/trash/`，不是 unlink；四条都与 docs 快照联动：删/还原后渲染层自己走
   * `doc:refresh` 重算那一篇。
   */
  docTrash: "doc:trash",
  trashList: "trash:list",
  trashRestore: "trash:restore",
  trashPurge: "trash:purge",
  /**
   * 整书备份三条（2026-10-10）。备份 = 把整本书（`.mochen/` 除外）复制一份到
   * `<书>/.mochen/backups/book-<时间戳>/`——普通目录，Explorer 直开直拷，不赌 zip 的
   * 中文文件名编码。渲染层只递备份目录名（restore）与档位（create），路径全由主进程拼。
   */
  bookBackupCreate: "book-backup:create",
  bookBackupList: "book-backup:list",
  bookBackupRestore: "book-backup:restore",
  /**
   * 整本备份导出成单个文件 / 从文件恢复（2026-12-02）。与上面三条同一族，但面向「书外」：
   * 导出弹保存框写一个 zip；恢复弹选文件框，再按 `merge` / `overwrite` 二选一写入当前书。
   * 保存/选择的位置都在主进程，渲染层递不了路径。
   */
  bookArchiveExport: "book-archive:export",
  bookArchiveRestore: "book-archive:restore",
  /**
   * TXT 导入两条（2026-10-11）。选文件与读字节只能在主进程（渲染层没有任意读盘的能力，
   * 这正是沙箱的意义），所以「预览」由主进程一次做完：弹选文件框 → 读字节 → 探编码 → 切章。
   * 「提交」只收标题与正文——`chapters/<标题>.md` 的路径由主进程用 planDocRelPath 拼，
   * 与 market:install、plugins:toggle 同一条铁律：渲染层递不了路径。
   */
  importPreview: "import:pick-preview",
  importCommit: "import:commit",
  /**
   * 全书替换（2026-10-15）：按**字面**把当前这本书里每一篇的 query 换成 replacement。
   *
   * 【为什么不走「渲染层逐篇 doc:write」那条路】渲染层要自己换就得先把全书正文拉进内存
   * ——3000 章就是 3000 次 `doc:read` 加一整本书的文本驻在渲染进程里，而替换**一处在哪一篇**
   * 本来只有盘上那份字节说了算。主进程逐篇「读 → 换 → 写」既不多搬一次正文，又天然吃到
   * `readDocFile`/`writeDocFile` 已有的指纹守卫、整篇备份与原子写——判据一份都不新造。
   *
   * 【与「不做假控件」的关系】全文搜索面板上的处数是**封顶的**（200 处），
   * 所以这条通道不接「只替换命中的那几篇」——那会把第 201 处以后悄悄漏掉。
   * 它按当前书的整份文稿快照走，回执上如实报「扫了几篇 / 改了几篇 / 共几处 / 哪几篇没动」。
   */
  bookReplaceAll: "book:replace-all",
  /**
   * WebDAV 远程备份五条（2026-10-15）。
   *
   * 【这条通路不动正文、不动本地备份本体】
   * 远程仓库是「把已经做好的本地整书备份（`<书>/.mochen/backups/book-<时间戳>/`）推一份到
   * 用户自己配的 WebDAV 服务器」——备份本体与本地淘汰仍由 `book-backup` 那一套全权负责，
   * 这里只是字节搬运：MKCOL + 递归 PUT（push）/ PROPFIND（list）/ MKCOL+DELETE 探活（verify）。
   *
   * 【为什么不在渲染层 fetch】
   * 备份字节在主进程手里（`<书>/.mochen/backups/`），渲染层 fetch 还要先跨 IPC 把字节搬过去
   * 再绕回来出网——而 CSP（`renderer-csp.ts`）`connect-src` 打包态只放行 `'self'`，
   * 给 WebDAV 开域名白名单就等于把「远程域白名单」与 `provider-fetch` 那套口径分家（铁律 6）。
   * ⇒ 字节、网络、URL 白名单都在主进程，与 `book-backup` 同款。
   *
   * 【为什么配置与凭据分开存】
   * url / username 落 `<appData>/webdav-config.json`（与 appearance 同款原子写），
   * password 走 `credential-store`（ref = `WEBDAV_CRED_REF`）——与 provider 密钥同套加密分份。
   * 渲染层 `config-get` 拿到的快照只有 `hasPassword`，不回明文密钥（已在加密存好的密钥
   * 不再走 IPC 暴露在结构化克隆与渲染进程内存里）。
   *
   * 【pull 一起做的理由（2026-10-15 稍晚）】
   * 远程备份只推不拉是条半截路：命里那份备份在 NAS 上，本机盘坏掉时唯一的用法就是拉回来。
   * pull 是 `restoreBookBackup` 的远程镜像（逐层 PROPFIND Depth:1 → 递归 GET），
   * 落点与本地 restore 同一处（书的**旁边**一份新目录，绝不盖写）。它只递一个远程目录名，
   * 与 list 同一条铁律——渲染层递不出服务器地址，也就递不出去别的书别的份。
   */
  webdavConfigGet: "webdav:config-get",
  webdavConfigSave: "webdav:config-save",
  webdavVerify: "webdav:verify",
  webdavPush: "webdav:push",
  webdavList: "webdav:list",
  webdavPull: "webdav:pull"
} as const;

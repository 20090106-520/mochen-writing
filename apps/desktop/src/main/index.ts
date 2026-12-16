import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  safeStorage,
  shell
} from "electron";

// 开发期 Vite HMR 会重建渲染进程；旧 BrowserWindow 销毁后，主进程对它的 IPC _reply_ 会撞上 EPIPE。
// 这只在 dev 模式 reload 时弹出、生产构建从不发生。把 console 的落盘句柄包一层 EPIPE 吞掉，弹窗即消失。
const _rawError = console.error;
console.error = ((...args: unknown[]) => {
  try {
    _rawError(...args);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "EPIPE") throw err;
  }
}) as typeof _rawError;
import { IPC_CHANNELS, skillPolicyOf } from "@mochen/contracts";
import type { BookMeta, ExportableDoc, ExportOptions, FlushQuitReply } from "@mochen/contracts";
import { readStoryBibleEntries } from "./story-bible-read.js";
import { buildExportContent } from "@mochen/fs-store/export-service";
// 2026-12-12 技能文件：读附属文件 + 导入技能包两条，接线与守卫都在 skill-file-wiring.ts
// （装配层行数预算；这一份只递来源）。
import { wireSkillFiles } from "./skill-file-wiring.js";
import { createAgentService } from "./agent-service.js";
import { createChapterRecap, createRecapQueue } from "./chapter-recap.js";
import { defaultPromptFor } from "./prompt-assembly.js";
import { registerAgentIpc, registerProviderIpc } from "./agent-ipc.js";
import { createAppearanceStore, registerAppearanceIpc } from "./appearance-store.js";
import { createChangeRetentionStore } from "./change-retention-store.js";
import { createBookService, registerBookIpc } from "./book-service.js";
// 作品库（2026-10-21）：最近打开过的书，与外观设置同住 activeDir、同一套「读坏退空」策略。
import { createRecentBooksStore, registerRecentBooksIpc } from "./recent-books-store.js";
import { installCrashGuard } from "./crash-guard.js";
import { installQuitFlush } from "./quit-flush.js";
// 来源闸与窗口闸（2026-10-10 全仓扫描 P1-7 / P1-8）：判据只有 ipc-guard 那一份，装配层只负责装上。
import { installRendererTrust, resolveRendererLoad, trustedHandler } from "./ipc-guard.js";
// 窗口侧两道闸（第九十四节为行数预算从 ipc-guard.ts 拆出）：判据仍是 ipc-guard 那一份，这里只负责装上。
import { installWindowGuards } from "./window-guards.js";
// 窗口自愈（审计 R-3）：渲染进程崩溃与页面加载失败的判据、限次与文案都住这里，装配层只接线。
import { installWindowRecovery, loadFailureText } from "./window-recovery.js";
// 通道级授权装配点（2026-10-15，台账第六十九节）：判据真身在 channel-trust.ts。
import { installChannelTrustDeps } from "./channel-trust.js";
import { createCredentialStore } from "./credential-store.js";
import { electronCipher } from "./electron-cipher.js";
import { APP_DIR_NAME, appDirNameFor, devSeedNotice, resolveAppDataDir } from "./app-dirs.js";
import { registerPickDirectoryIpc } from "./pick-directory.js";
import { createProviderSettings } from "./provider-settings.js";
import { installSettingsBackupIpc } from "./settings-backup-ipc.js";
import { toProviderFetch } from "./provider-fetch.js";
import { createModelLister } from "./provider-models.js";
import { createQuotaReader } from "./provider-quota.js";
import { resolveTitleBarOverlayColors, resolveTitleBarPreferDark } from "./title-bar.js";
import { createSkillService, registerSkillIpc } from "./skill-service.js";
import { seedBuiltinSkills } from "./builtin-skills.js";
import { createSkillMarketService, registerSkillMarketIpc } from "./skill-market-service.js";
import { createSkillRedeemService, registerSkillRedeemIpc } from "./skill-redeem-service.js";
import { createSkillRemoteService, registerSkillRemoteIpc } from "./skill-remote-service.js";
import { createSkillWebpageService, registerSkillWebpageIpc } from "./skill-webpage-service.js";
import { createSkillAuthorService, registerSkillAuthorIpc } from "./skill-author-service.js";
import { SKILL_CATALOG } from "./skill-catalog.js";
import { createPluginService, registerPluginIpc } from "./plugin-service.js";
import { startDshHost } from "./dsh-host-boot.js";
import { installDshUiIpc } from "./dsh-ui-view.js";
import { seedBuiltinPlugins } from "./builtin-plugins.js";
import { createChangesService, registerChangesIpc } from "./changes-service.js";
import { registerWebSourceIpc } from "./web-source-link.js";
import { installZhuqueDetectorIpc } from "./zhuque-detector.js";
import { migrateLegacyAppData, migrationNotice } from "./app-data-migration.js";
// 自动更新（2026-10-10；2026-12-12 补「下载并安装」）：判定与文案在 auto-update.ts（不 import electron），
// 两条通道的注册在 update-ipc.ts；这里只把 electron-updater 的真身适配进去。
import { checkOnBoot, DEFAULT_UPDATE_FEED_URL } from "./auto-update.js";
import { registerUpdateIpc } from "./update-ipc.js";
import electronUpdaterPkg from "electron-updater";
const { autoUpdater } = electronUpdaterPkg;
import { createTrashService, registerTrashIpc, type TrashSnapshot } from "./doc-trash.js";
import { backupFs, createBookBackupService, registerBookBackupIpc } from "./book-backup.js";
import { createBookArchiveService, registerBookArchiveIpc } from "./book-archive.js";
import { createImportService, registerImportIpc } from "./import-service.js";
// 素材库联网搜索（2026-10-24）：出网走 web-search.ts 那条源链，这里只注册通道。
import { registerMaterialsWebIpc } from "./materials-web-service.js";
// 上传文件 / 文件夹到素材库（2026-12-13）：选文件框与选目录框在主进程弹，渲染层无参可递。
import { createMaterialUploadService, registerMaterialUploadIpc } from "./material-upload.js";
// 壁纸（2026-12-14）：三条无参通道的装配（选图 / 读回 / 移除），判据在 wallpaper-service.ts。
import { wireWallpaper } from "./wallpaper-wiring.js";
import { wireOcr } from "./ocr-wiring.js"; // 参考图 OCR（2026-12-15）：无参通道，选图与识别都在主进程
import { fileDialogFor } from "./file-dialog.js";
import { nodeWebdavFetch } from "./webdav-client.js";
import { createWebdavConfigStore, registerWebdavConfigIpc } from "./webdav-config-store.js";
import { createWebdavService, registerWebdavServiceIpc } from "./webdav-service.js";

/** F-4：旧品牌目录名只出现在迁移的入参里；新品牌那两个名字（打包 / 开发）住在 `app-dirs.ts`。 */
const LEGACY_APP_DIR_NAME = "mochen-writing";

/**
 * 进程级异常钩子（2026-10-09 全仓扫描 P0-6）：装在 `app.whenReady()` **之前**。
 *
 * 下面那条 `whenReady().then(async …)` 里任何一处抛——目录迁移、credential store、插件挂载——
 * 原本都会变成一个没人接的 rejection：**窗口永不出现、也永不提示**，用户唯一能看到的现象是
 * 「双击没反应」。钩子的三条规矩（留痕、只说第一次、自己绝不再抛）写在 `crash-guard.ts`，那边有用例。
 *
 * 日志落在**本轮所用设置目录**的 `logs/crash.log`（打包版 `mochen-ai`、开发版 `mochen-ai-dev`，
 * 判据是 `app-dirs.ts` 那一处）：这是诊断件，不参与 F-4 那条迁移（迁移只搬那三个已知文件），
 * 所以不需要跟着「kept-old 时仍读旧目录」那条判定走——写进本轮目录，下次报障时一眼找得到。
 */
const crashLogPath = path.join(
  app.getPath("appData"),
  appDirNameFor(app.isPackaged),
  "logs",
  "crash.log"
);
/** 诊断件的唯一落点：崩溃钩子与退出握手都写这一份，报障时只看得到一个文件。 */
const appendCrashLine = (line: string): void => {
  mkdirSync(path.dirname(crashLogPath), { recursive: true });
  appendFileSync(crashLogPath, `${line}\n`, "utf8");
};
installCrashGuard({
  on: (event, handler) => {
    process.on(event, handler);
  },
  appendLine: appendCrashLine,
  notify: (title, detail) => {
    // 不带 parent：这一条常在「窗口根本没建起来」时发出去，那正是它要解释的那件事。
    dialog.showMessageBox({ type: "error", title, message: title, detail });
  },
  now: () => new Date().toISOString()
});

app.whenReady().then(async () => {
  // F-4：先把旧品牌目录搬走，**再建任何 store**。顺序反了的话这一次启动会先读旧目录，
  // 迁移变成「下次才生效」，而用户看到「已迁到」就会以为搬完了。
  const appDataBase = app.getPath("appData");
  const legacyDir = path.join(appDataBase, LEGACY_APP_DIR_NAME);
  const newSecretDir = path.join(appDataBase, APP_DIR_NAME);
  const migrationCipher = electronCipher(safeStorage);
  const report = await migrateLegacyAppData({
    oldDir: legacyDir,
    newDir: newSecretDir,
    copyFile: (src, dest) => copyFile(src, dest),
    readFile: (p) => readFile(p, "utf8"),
    readdir: async (p) => (await readdir(p)) as unknown as string[],
    rename: (from, to) => rename(from, to),
    mkdir: async (p) => {
      await mkdir(p, { recursive: true });
    },
    cipher: migrationCipher
  });
  // kept-old ⇒ 打包版这一轮仍然用旧目录：应用必须继续读得到用户已经配好的东西。
  const packagedDir = report.status === "kept-old" ? legacyDir : newSecretDir;
  // 【清单第 6 项：开发态与打包版不再同住一份设置目录】
  // 判据与那次复制都住在 `app-dirs.ts`：装配层只递 fs 缝，然后只认它算出来的这一个 dir。
  // 下面所有 store 都只认 activeDir，不认 packagedDir、也不认 newSecretDir——迁移失败时新目录
  // 是空的，照着它建 store 等于把用户已经配好的模型与密钥「读成没配过」。
  const { dir: activeDir, seed: devSeed } = await resolveAppDataDir({
    appDataBase,
    isPackaged: app.isPackaged,
    packagedActiveDir: packagedDir,
    copyFile: (src, dest) => copyFile(src, dest),
    readdir: async (p) => (await readdir(p)) as unknown as string[],
    mkdir: async (p) => {
      await mkdir(p, { recursive: true });
    }
  });
  const notice = migrationNotice(report, newSecretDir);
  // 只有开发态第一次启动（或读不懂盘）才非 null；那时 activeDir 就是开发目录。
  const seedNotice = devSeedNotice(devSeed, activeDir, packagedDir);
  for (const one of [notice, seedNotice]) {
    if (one === null) continue;
    void dialog.showMessageBox({
      type: one.type,
      message: "墨宸 AI · 设置目录",
      detail: one.text
    });
  }

  // 外观设置与模型配置同住 activeDir（userData 一侧），坏了退默认值，不挡启动。
  // 外观要在窗口创建前先读一次：无边框窗口的窗控叠加区配色按主题上色（见下面 BrowserWindow）。
  const appearanceStore = createAppearanceStore({ dir: activeDir });
  const initialAppearance = (await appearanceStore.read()).settings;

  // 改稿历史的保留上限（2026-10-06 批次 5-⑧）：与外观同住 activeDir、同一套错误策略。
  //
  // **必须在建 BookService 之前**：写盘那次淘汰要现取这个上限，而 BookService 的
  // `retention` 是个必填的同步读口。缓存与刷新都住在 store 自己身上（`current()`），
  // 装配层只把它递下去——「存一份和改一份」这件事因此没有第二个可能出错的地方。
  const retentionStore = createChangeRetentionStore({ dir: activeDir });
  // 启动先读一次：读回来的是盘上的（或默认的），缓存即从这一份起步。
  await retentionStore.read();

  const service = createBookService({
    retention: () => retentionStore.current(),
    // 删除作品（2026-11-24）：回收站通路只有 Electron 的 shell 给——主进程独占（渲染层
    // 没有任意删盘的能力，这正是沙箱的意义）。注入而不在 service 里 import electron：
    // service 是纯逻辑层，测试里注入替身就能断言「递进去的正是书根」。
    trashItem: (target) => shell.trashItem(target)
  });

  // 作品库（2026-10-21）：记账点挂在 book:open / book:create 成功那一刻（见 registerBookIpc 的 hooks）。
  // 【2026-10-22】回调返回 touch 的 Promise，让回执等记账写完再发：否则渲染层紧接着读的
  // book:recent 可能读到旧清单（刚打开的这一本不在库里）。touch 自身吞掉读写错误，不会拖失败。
  const recentBooks = createRecentBooksStore({ dir: activeDir });

  registerBookIpc(ipcMain, service, {
    onOpened: (book) => {
      const chapterCount = book.docs.filter((doc) => doc.kind === "chapter").length;
      const totalChars = book.docs.reduce((sum, doc) => sum + (doc.chars ?? 0), 0);
      return recentBooks.touch(book.rootPath, book.meta.title, { chapterCount, totalChars });
    },
    // 删除成功后清单同步移除该条（book-service.ts 里那条注释记着为什么两半必须同批）。
    onTrashed: (rootPath) => recentBooks.forget(rootPath)
  });
  registerRecentBooksIpc((channel, fn) => ipcMain.handle(channel, fn), recentBooks);
  // 设定库跨书只读（2026-11-24，bible:peek）：来源书的入口就是作品库清单（与 book:open 同一条
  // 信任链）。判定与降级（读不到/坏文件回空表）都在 story-bible-read 那一处，这里只注册。
  // 来源闸/通道档/形状闸都走 trustedHandler 那一份判据（ipc-guard-coverage 钉着不许裸注册）。
  ipcMain.handle(
    IPC_CHANNELS.biblePeek,
    trustedHandler(IPC_CHANNELS.biblePeek, (_event, rootPath: string) =>
      readStoryBibleEntries(rootPath)
    )
  );
  // dialog 的重载签名不好直接对接可测试的窄接口，这里做一层薄适配。
  registerPickDirectoryIpc(ipcMain, {
    showOpenDialog: (options) =>
      dialog.showOpenDialog({
        title: options.title,
        properties: options.properties as ("openDirectory" | "createDirectory")[]
      })
  });
  // 原生菜单栏（File/Edit/View/Window）没有一项是本产品的功能，整条去掉（用户裁定）。
  Menu.setApplicationMenu(null);
  // 无边框：原生标题条整条去掉（用户裁定，QQ/微信同款形态）。顶部拖动用渲染层栏头现成的
  // drag 区，右上角 —□× 走系统窗控叠加区（titleBarOverlay），高度对齐栏头的 50px，配色跟主题走。
  // 【P1-8：加载哪里 = 谁算自己人，一次算完】
  // 打包版**忽略** `ELECTRON_RENDERER_URL`：env 对同用户的任何本机进程都可读可写，
  // 而那条 URL 带着整套 `window.mochen`（preload 不按打包态收窄）。开发态才认它，且只认 http/https。
  const rendererLoad = resolveRendererLoad({
    isPackaged: app.isPackaged,
    envRendererUrl: process.env.ELECTRON_RENDERER_URL,
    packagedIndex: fileURLToPath(new URL("../renderer/index.html", import.meta.url))
  });
  // 来源判定装上：所有 IPC 通道与 `will-navigate` 用的就是这一份（`ipc-guard.ts` 里唯一那份）。
  installRendererTrust(rendererLoad.trust);

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    // 【P2-9：窗口地板】这套三栏布局在地板以下是**裁掉**而不是出滚动条（`.desktop-shell` 是整屏 grid，
    // 再套一层 `overflow: hidden`，三根列各有下限）。数值不抄台账那句「1000 左右」，现读样式与布局
    // store 的真身算出来，逐条钉在 `window-min-size.test.ts`：横向地板 1000 既容得下窄档三列之和（977），
    // 又落在右栏自动收起档（1100）之下——收栏发生在撞地板之前；纵向地板 700 容得下思考窗那一格
    // 按视口扣减后索要的 680。
    minWidth: 1000,
    minHeight: 700,
    show: false,
    title: "墨宸 AI",
    icon: fileURLToPath(new URL("../../resources/icon.ico", import.meta.url)),
    titleBarStyle: "hidden",
    titleBarOverlay: {
      height: 50,
      ...resolveTitleBarOverlayColors(
        initialAppearance,
        resolveTitleBarPreferDark(initialAppearance.mode, nativeTheme.shouldUseDarkColors)
      )
    },
    webPreferences: {
      // CJS 的 .cjs（2026-11-26）：sandbox:true 下 Electron 不加载 ESM 预加载——
      // 产物若还是 .mjs，窗口照常画出来但 window.mochen 是 undefined（全部通道哑掉）。
      preload: fileURLToPath(new URL("../preload/index.cjs", import.meta.url)),
      contextIsolation: true,
      nodeIntegration: false,
      // 沙箱：2026-10-14 在本机开不起来（sandbox:true 下 GPU 连环崩 exit_code=-1073741819、
      // 渲染进程页面加载挂死；--no-sandbox 则一切正常），当时判「本环境的 Chromium 子进程沙箱是坏的」。
      //
      // **2026-11-26 在 Electron 42.5.0 上复测：结论已经过期。** 同一台机器、同一份产物，
      // sandbox:true 下窗口正常渲染、最近作品与设置都读得回来（preload 的整套 `window.mochen` 照常），
      // 观察 30 秒进程不重启、Application 日志里没有 1073741819 一类的崩溃记录。
      // 所以这枚开关现在是 true；其余几道闸（contextIsolation、nodeIntegration:false、
      // will-navigate/setWindowOpenHandler、来源校验的 IPC、CSP）一个都没有撤——沙箱是最后一道结构防线，
      // 不是替代品。若哪天在某台机器上又撞 GPU 崩（表现是窗口不出、GPU 进程反复重启），
      // 先查驱动/安全软件，再考虑退回 false，别把「开不起来」当成常态写死。
      sandbox: true
    }
  });
  win.once("ready-to-show", () => win.show());

  /**
   * 【P1-8：窗口侧两道闸，装在任何加载动作之前】
   *
   * - `will-navigate`：只许继续停在我们那一份页面上（重载、HMR 整页重载、带 query/hash）。
   *   放走一次导航，preload 就把整套 `window.mochen` 注给了外部页面——那是 P1-7 那条链的前半段。
   * - `setWindowOpenHandler`：一律 `deny`（这产品没有第二扇窗），外链只在**现有** http/https 白名单
   *   内交给系统浏览器（`web-source-link.ts` 的 `isOpenableWebSource`，判据不另立第二份）。
   *
   * 为什么 `notify` 只到系统通知＋主进程日志、不是应用内横幅：本轮不许改 `renderer/src/**`，
   * 而主进程→渲染层现有的推送通道只有 `agentEvent` 与退出握手两条。若系统设置里本应用的通知被关掉，
   * 用户在界面上**看不到**这次拦截，只有 console 与 crash.log 里有痕——这条局限写在这里，也写在报告里。
   */
  installWindowGuards({
    onWillNavigate: (handler) => win.webContents.on("will-navigate", handler),
    setWindowOpenHandler: (handler) => win.webContents.setWindowOpenHandler(handler),
    openExternal: (url) => {
      void shell.openExternal(url);
    },
    notify: (text) => {
      if (Notification.isSupported()) {
        new Notification({ title: "墨宸 AI · 拦下一次窗口跳转", body: text }).show();
      }
    }
  });

  // 【审计 R-3：界面进程崩了要有人接】产品只有这一扇窗，渲染进程退出后界面里没有任何可点的
  // 东西——用户唯一能做的就是强杀。首次自动重载一次（限一次，避免崩溃循环），第二次起只报不救；
  // 判据与文案住在 window-recovery.ts，这里只接线。
  installWindowRecovery({
    onRenderProcessGone: (handler) =>
      win.webContents.on("render-process-gone", (_event, details) => handler(details)),
    reload: () => win.reload(),
    log: appendCrashLine,
    notify: (title, detail) => {
      void dialog.showMessageBox({ type: "error", title, message: title, detail });
    }
  });

  // 窗控叠加区配色随主题刷新：外观保存（下面 wrapper）与系统深浅切换（这里）各一条通路。
  // Linux 没有 setTitleBarOverlay 这个方法，typeof 守卫跳过；mode 定死 light/dark 时
  // 系统切换算出的还是同色，刷新无副作用。
  let currentAppearance = initialAppearance;
  const applyTitleBarOverlay = () => {
    if (typeof win.setTitleBarOverlay !== "function") return;
    win.setTitleBarOverlay(
      resolveTitleBarOverlayColors(
        currentAppearance,
        resolveTitleBarPreferDark(currentAppearance.mode, nativeTheme.shouldUseDarkColors)
      )
    );
  };
  nativeTheme.on("updated", applyTitleBarOverlay);

  // 智能体全链：密钥与模型配置只在主进程，渲染层只收 turn-start / delta / event / turn-end。
  const credentials = createCredentialStore(activeDir, migrationCipher);
  const settings = createProviderSettings({ dir: activeDir, credentials });
  // 设置备份：这两条通道由主进程直接读写密钥（密文才进包），明文从不过 IPC。
  installSettingsBackupIpc({
    win,
    dir: activeDir,
    credentials,
    cipher: migrationCipher,
    reload: () => settings.reload()
  });
  // 模型枚举只在这条线上出网：baseURL 与密钥都从 settings 里取，渲染层递不进任何一个字。
  const modelLister = createModelLister({ settings });
  // 额度与模型名单同一条出网线：地址与密钥都从 settings 里取，渲染层递不进任何一个字。
  const quotaReader = createQuotaReader({ settings });
  // 挂入技能的读取走同一条真身（skill-service 的读取守卫），装配层不自己拼路径。
  /** 本书全局停用的技能 id（P0-4）：没开书 / 老书没写策略，一律空集（与升级前行为一致）。 */
  const disabledSkillIds = (): string[] => skillPolicyOf(service.current()?.meta).disabled;
  // 技能读取三条（清单 / 正文 / 附属文件）与导入两条通道（2026-12-12）都在 skill-file-wiring.ts：
  // 装配层只递来源（都迟一步求值——skillService 在本函数后半段才建）。
  const skillFiles = wireSkillFiles({
    list: () => skillService.list(),
    readBody: (source, relPath) => skillService.read(source, relPath),
    dirOf: (source) => skillService.dirOf(source),
    disabledIds: disabledSkillIds,
    handle: (channel, fn) => ipcMain.handle(channel, fn),
    pick: (options) => dialog.showOpenDialog(win, options),
    // 打开留档目录（2026-12-12）：真正的「打开一个目录」只有 Electron 的 shell 给得出，
    // 而它必须在装配层递进来（那份接线模块被用例直接 import，不能顶层引 electron）。
    openPath: (target) => shell.openPath(target)
  });
  // 插件运行时（2026-10-07 批次 5-㉘）：扫 `<appData>/plugins/`，把按 DeepSeek Harness
  // 官方文档写的插件挂进来，它们注册的工具**叠加**到智能体工具表后面。
  // 只读全局目录，绝不往书目录里塞东西（与技能市场同一条铁律）。
  const pluginsDir = path.join(activeDir, "plugins");
  // 先把内置插件种进目录，**再**扫目录挂载——顺序反了就得等下次重启才认得它们。
  const planted = seedBuiltinPlugins(pluginsDir);
  if (planted.length > 0) {
    console.log(`[插件] 内置插件已就位：${planted.join("、")}`);
  }
  const plugins = createPluginService({
    pluginsDir,
    // 插件读书的入口。**每次现取**：插件挂在启动时，那时通常还没开书，
    // 用户随时会换书——在这里拍快照会让插件换书后还在读上一本（DocsService 头注释记着这条）。
    book: () => {
      const current = service.current();
      return current === null
        ? null
        : { root: current.root, docs: current.docs, title: current.meta.title };
    }
  });
  void plugins.mountAll().then((mounted) => {
    const failed = mounted.filter((one) => !one.ok);
    // 启动时只在**确有装不上的**时候说一句：一句一行，不刷屏。
    for (const one of failed) console.warn(`[插件] ${one.name}：${one.reason}`);
    if (mounted.some((one) => one.ok)) {
      console.log(`[插件] 已挂载 ${mounted.filter((one) => one.ok).length} 个`);
    }
  });
  registerPluginIpc((channel, fn) => ipcMain.handle(channel, fn), plugins);
  // DSH 内核（2026-12-13）：真 cordis + dsh-llm，把外部插件通道摊成本机 OpenAI 网关。
  // 不等它：起不来只是一档功能不可用（装配与理由见 dsh-host-boot.ts）。
  const dshHost = startDshHost((channel, fn) => ipcMain.handle(channel, fn), settings);
  // 同一个出网实现供两处用：对话轮与章末摘要是同一条上游、同一套头形态。
  const providerFetch = toProviderFetch(async (input) => {
    return fetch(input.url, {
      method: "POST",
      headers: input.headers,
      body: input.body,
      signal: input.signal
    });
  });
  // 章末摘要（阶段 C3）：写盘成功后排队，纯旁路。包装层只加这一件事，BookService 其余原样透传；
  // 挂在这里而不是 agent-service 里，是因为「写盘成功」这件事的真身就是 book.writeDoc 的返回。
  const recapQueue = createRecapQueue({
    book: service,
    recap: createChapterRecap({ settings, fetchImpl: providerFetch })
  });
  const bookWithRecap: typeof service = {
    ...service,
    async writeDoc(relPath, content, expectedFingerprint) {
      const result = await service.writeDoc(relPath, content, expectedFingerprint);
      if (result.ok) recapQueue.queue([relPath]);
      return result;
    }
  };
  const agent = createAgentService({
    book: bookWithRecap,
    settings,
    fetchImpl: providerFetch,
    emit: (payload) => win.webContents.send(IPC_CHANNELS.agentEvent, payload),
    newId: () => randomUUID(),
    isoNow: () => new Date().toISOString(),
    promptFor: defaultPromptFor,
    // 技能自选（use_skill，2026-10-23）：清单与正文都走只读的 skillService，停用的先滤掉（P0-4）；
    // 附属文件（2026-12-12）同一条边界——四枚都来自上面那一次接线。
    listSkills: skillFiles.listSkills,
    readSkill: skillFiles.readSkill,
    listSkillFiles: skillFiles.listSkillFiles,
    readSkillFile: skillFiles.readSkillFile,
    skillDisabled: (id: string) => disabledSkillIds().includes(id),
    plugins
  });
  registerAgentIpc((channel, fn) => ipcMain.handle(channel, fn), agent);
  // 通道级授权装上（第六十九节 self 档 / 第七十四节 sensitive 档）：两枚查询器只有在这里才齐——
  // 判据真身分别在 book-service（`service.current()?.root`）与 agent-service（`agent.hasRunningTurn()`），
  // 装配层只递查询器、不写第二份判定（铁律 6）。位置必须早于渲染层发得出 IPC：`win.loadURL/loadFile`
  // 在下方 592 行才跑，这里已经装好了。
  installChannelTrustDeps({
    currentBookRoot: () => service.current()?.root ?? null,
    turnRunning: () => agent.hasRunningTurn()
  });
  registerProviderIpc(
    (channel, fn) => ipcMain.handle(channel, fn),
    settings,
    modelLister,
    quotaReader
  );
  // 技能库只读：全局那份跟着 activeDir 走；书内那份跟着当前书走。
  // 注意（F-4 的已知边界）：§12 只搬那三个已知**文件**，全局 `skills/` 目录不在其中——
  // 用户自己放进去的技能会留在旧目录里（旧目录只改名不删除，所以没丢），需要时自取。
  const globalSkillsDir = path.join(activeDir, "skills");
  const skillService = createSkillService({
    globalSkillsDir,
    bookRoot: () => service.current()?.root ?? null
  });
  registerSkillIpc((channel, fn) => ipcMain.handle(channel, fn), skillService);
  // 内置技能首启落盘（2026-10-23）：把审核检查那四条写成全局技能，之后与用户技能同一套。
  // 不阻塞启动——写盘失败只丢一条内置技能，不该拦住应用起来。
  void seedBuiltinSkills(globalSkillsDir).catch(() => undefined);
  // 技能市场（2026-10-07）：列、装、卸。装卸**只写全局 skills 目录**，
  // 书目录是用户的作品，应用不往里塞文件（见 skill-market-service.ts 的三条守卫）。
  // 两个来源的技能根从只读那套 `dirOf` 借：`<appData>/skills` 与 `<书>/.mochen/skills`
  // 各只在一处拼，市场里再拼一遍就是第二份「技能在哪」的判定。
  const skillMarket = createSkillMarketService({
    catalog: SKILL_CATALOG,
    dirOf: (source) => skillService.dirOf(source)
  });
  registerSkillMarketIpc((channel, fn) => ipcMain.handle(channel, fn), skillMarket);
  // 技能兑换码（离线自包含）：与市场一样只写全局技能目录，且装之前先查同名、**绝不覆盖**。
  // 全局根仍借只读那套的 dirOf，装配层不重拼 `<appData>/skills`（第二份判据）。
  const skillRedeem = createSkillRedeemService({ dirOf: skillService.dirOf });
  registerSkillRedeemIpc((channel, fn) => ipcMain.handle(channel, fn), skillRedeem);
  // 在线技能源（2026-11-10）：列源 / 取正文 / 装进全局目录。正文运行时从上游取，仓里不存副本；
  // 只写全局技能目录，且装之前查同名、绝不覆盖（与市场、兑换码同一条边界）。
  const skillRemote = createSkillRemoteService({ dirOf: skillService.dirOf });
  registerSkillRemoteIpc((channel, fn) => ipcMain.handle(channel, fn), skillRemote);
  // 网页转技能（2026-11-10）：抓网页正文转写成技能落盘。抓取复用 web_read 那一套
  // （URL 闸/超时/中文错误），写盘与 remote 同一条边界——只写全局、绝不覆盖。
  const skillWebpage = createSkillWebpageService({ dirOf: skillService.dirOf });
  registerSkillWebpageIpc((channel, fn) => ipcMain.handle(channel, fn), skillWebpage);
  // 自己写技能与删除（同一条写边界）。删除独立成一条，是因为内置市场的卸载只认它自己的清单，
  // 网上装的、自写的都不在清单里——不给这条通道就是「装得进来、删不掉」。
  const skillAuthor = createSkillAuthorService({ dirOf: skillService.dirOf });
  registerSkillAuthorIpc((channel, fn) => ipcMain.handle(channel, fn), skillAuthor);
  // 导入技能包（2026-12-12）：通道已随 skillFiles 一并接上（两条入口都由主进程弹框，
  // 渲染层递不进路径）；落点借只读那套的 `dirOf("global")`，四条闸在导入服务文件头。
  // 改稿历史：列、读一条、把一篇文稿回滚到某条备份。回滚要落盘，所以它跟着**当前书**走——
  // 换书之后句柄就失效了，fs-store 那边的 realpath 守卫会直接拒掉越界的那条。
  const changesService = createChangesService({
    bookRoot: () => service.current()?.root ?? null,
    retention: retentionStore
  });
  registerChangesIpc((channel, fn) => ipcMain.handle(channel, fn), changesService);
  // 书稿回收站（2026-10-10）：删=移进 .mochen/trash，还原=按小抄搬回。跟当前书走。
  const trashService = createTrashService({
    book: (): TrashSnapshot | null => {
      const current = service.current();
      return current === null
        ? null
        : {
            root: current.root,
            docs: current.docs.map((d) => ({ relPath: d.relPath, title: d.title }))
          };
    }
  });
  registerTrashIpc((channel, fn) => ipcMain.handle(channel, fn), trashService);
  // 整书备份（2026-10-10）：复制不打包——`.mochen/` 之外的整本书抄进 .mochen/backups/。
  // 与回收站同一口径跟着当前书走；daily 档由渲染层开书时调，一天至多一份。
  const backupService = createBookBackupService({
    bookRoot: () => service.current()?.root ?? null
  });
  registerBookBackupIpc((channel, fn) => ipcMain.handle(channel, fn), backupService);
  // 整本备份导出/恢复（2026-12-02）：书外的一个 zip。覆盖档要先关书再换目录，
  // 打开失败会把原来的书换回去——这一段的顺序与回滚全在 book-archive.ts，装配层只接线。
  const archiveService = createBookArchiveService({
    bookRoot: () => service.current()?.root ?? null,
    closeBook: () => service.close(),
    openBook: (root) => service.open(root),
    dialog: {
      showSaveDialog: (options) => dialog.showSaveDialog(win, options),
      showOpenDialog: (options) =>
        dialog.showOpenDialog(win, {
          title: options.title,
          filters: options.filters,
          properties: options.properties as ("openFile" | "openDirectory")[]
        })
    }
  });
  registerBookArchiveIpc((channel, fn) => ipcMain.handle(channel, fn), archiveService);
  // WebDAV 远程备份五条（2026-10-15）：把已经做好的本地整书备份推到用户配的 NAS 上。
  // 配置全局一份（appData/webdav-config.json + credential-store 的 secrets/webdav.enc），
  // verify/push/list 三条复用上面那只 backupService 做「新本地备份」再递归 PUT——远程只是字节搬运。
  // backupFs 直接复用 book-backup.ts 那一份——读写「<书>/.mochen/backups/<name>/」的真身只此一只。
  const webdavConfigStore = createWebdavConfigStore({
    dir: activeDir,
    credentials
  });
  registerWebdavConfigIpc((channel, fn) => ipcMain.handle(channel, fn), webdavConfigStore);
  const webdavService = createWebdavService({
    bookSnapshot: () => {
      const current = service.current();
      return current === null ? null : { root: current.root, metaId: current.meta.id };
    },
    configStore: webdavConfigStore,
    fetch: nodeWebdavFetch,
    backupService,
    backupFs
  });
  registerWebdavServiceIpc((channel, fn) => ipcMain.handle(channel, fn), webdavService);
  // TXT 导入（2026-10-11）：选文件、读字节、切章、落盘全在主进程；对话框挂当前窗口（模态感）。
  const importService = createImportService({
    book: () => {
      const current = service.current();
      return current === null
        ? null
        : { root: current.root, docRelPaths: current.docs.map((d) => d.relPath) };
    },
    dialog: {
      showOpenDialog: (options) =>
        dialog.showOpenDialog(win, {
          title: options.title,
          filters: options.filters,
          properties: options.properties as ("openFile" | "openDirectory")[]
        })
    }
  });
  registerImportIpc((channel, fn) => ipcMain.handle(channel, fn), importService);
  // 上传到素材库（2026-12-13）：文件多选 / 文件夹递归都由主进程弹框，落盘仍走 createDocFile
  // 的既有守卫（安全路径 / 已存在拒绝 / 原子写）——与导入那两条是同一扇门。
  const materialUploadService = createMaterialUploadService({
    book: () => {
      const current = service.current();
      return current === null
        ? null
        : { root: current.root, docRelPaths: current.docs.map((d) => d.relPath) };
    },
    // 弹框适配与壁纸那条共用一份（file-dialog.ts）：同一件事不抄两遍。
    dialog: fileDialogFor(win)
  });
  registerMaterialUploadIpc((channel, fn) => ipcMain.handle(channel, fn), materialUploadService);
  // 壁纸（2026-12-14）：落点 `<应用数据目录>/wallpaper/`——不在书里，所以与开哪本书无关。
  wireWallpaper(win, activeDir);
  wireOcr(win); // 参考图 OCR（2026-12-15）
  // 素材库联网搜索（2026-10-24）：面板里直接搜、直接把结果加成素材卡，不绕对话。
  registerMaterialsWebIpc((channel, fn) => ipcMain.handle(channel, fn));
  // 自动更新（2026-10-10；2026-12-12 补「下载并安装」）：判定、文案与下载顺序在 auto-update.ts，
  // 两条通道的注册在 update-ipc.ts；这里只做两件碰 Electron 的事——把 autoUpdater 适配成
  // UpdaterLike、以及回答「下载完之后谁去退出」。
  const updateFeedUrl = process.env.MOCHEN_UPDATE_URL ?? DEFAULT_UPDATE_FEED_URL;
  const updateService = registerUpdateIpc({
    handle: (channel, fn) => ipcMain.handle(channel, fn),
    updater: {
      setFeedURL: (options) => autoUpdater.setFeedURL(options),
      checkForUpdates: async () => {
        const result = await autoUpdater.checkForUpdates();
        return result === null ? null : { updateInfo: { version: result.updateInfo?.version } };
      },
      downloadUpdate: () => autoUpdater.downloadUpdate(),
      get currentVersion() {
        return { version: autoUpdater.currentVersion.version };
      }
    },
    isPackaged: app.isPackaged,
    feedUrl: updateFeedUrl,
    log: appendCrashLine,
    // 延 800ms：让 updateInstall 的回话先落到渲染层（画面要显示「正在退出安装」）再走。
    requestQuit: () => setTimeout(() => app.quit(), 800)
  });
  // 搜索来源的点开（批次 5-⑨）：本仓唯一递 URL 的一条，靠 http/https 白名单放行。
  registerWebSourceIpc((channel, fn) => ipcMain.handle(channel, fn), shell);
  // 朱雀 AI 文本检测（2026-12-16 改为嵌在主窗口）：地址写死在 zhuque-navigation，渲染层只递矩形。
  installZhuqueDetectorIpc((channel, fn) => ipcMain.handle(channel, fn), win);
  installDshUiIpc((channel, fn) => ipcMain.handle(channel, fn), win, dshHost);
  // 外观读写仍走 appearance-store 同一份真身；保存成功后顺手刷新窗控叠加区配色。
  registerAppearanceIpc((channel, fn) => ipcMain.handle(channel, fn), {
    read: () => appearanceStore.read(),
    save: async (next) => {
      await appearanceStore.save(next);
      currentAppearance = next;
      applyTitleBarOverlay();
    }
  });

  // 导出内容组装（2026-10-05 批次 5-②）：EPUB 是 zip 包要 `node:zlib`，
  // 渲染层 import 那条链会把 Node 模块打进浏览器 bundle ⇒ 首屏白屏。
  // 所以「跑字节的」住主进程，渲染层只留纯函数（估大小 / 文件名 / markdown→html）。
  ipcMain.handle(
    IPC_CHANNELS.buildExport,
    // 通道名在这里出现两次是有意的：一次给 electron 注册，一次给闸认「这条被挡时回什么形状、日志写谁」。
    // 渲染层有一条源码契约测试钉着上面那句字面量（`export-dialog-wiring.test.ts`），所以不改注册写法，
    // 只把 handler 交给 `trustedHandler` 包一层——判据仍然只有 `ipc-guard.ts` 那一份。
    trustedHandler(
      IPC_CHANNELS.buildExport,
      async (
        _evt,
        docs: ExportableDoc[],
        meta: BookMeta | null,
        options: Partial<ExportOptions>
      ) => {
        const result = buildExportContent(docs, meta, options);
        // Buffer 经 contextBridge 出去要变成 Uint8Array 才认得（Buffer 是它的子类，但结构化克隆按原型看）
        return { ...result, bytes: result.bytes === null ? null : new Uint8Array(result.bytes) };
      }
    )
  );

  // 文件导出保存桥：渲染层递内容和文件名，主进程弹保存对话框并写盘。
  //
  // **content 收 `string | Uint8Array`**（2026-10-05 批次 5-②）：EPUB 是个 zip 包，
  // 按 utf-8 写盘就是一堆乱码。不新开一条 IPC 通道——那会让 preload / 通道表 / 边界守卫
  // 三处各多一份，而这里一个联合类型就够，且不新开通道＝不改 IPC 计数。
  ipcMain.handle(
    IPC_CHANNELS.saveFileExport,
    // 同 buildExport：注册字面量有契约测试钉着，闸以包 handler 的方式加进来（判据一份，在 ipc-guard）。
    trustedHandler(
      IPC_CHANNELS.saveFileExport,
      async (_evt, content: string | Uint8Array, filename: string, title?: string) => {
        // 2026-10-14 审计项 6：渲染层递来的名字只取末段——路径分隔符与 `..` 在这里全部剥掉，
        // 对话框永远从默认目录起跳。用户在对话框里亲手选的落点不受影响（那一步是用户自己确认的）。
        const safeName = path.basename(typeof filename === "string" ? filename : "").trim();
        const result = await dialog.showSaveDialog(win, {
          title: title ?? "保存文件",
          ...(safeName === "" ? {} : { defaultPath: safeName }),
          filters: [{ name: "所有文件", extensions: ["*"] }]
        });
        if (result.canceled || !result.filePath) return false;
        const fs = await import("node:fs/promises");
        if (typeof content === "string") {
          await fs.writeFile(result.filePath, content, "utf-8");
        } else {
          // 字节直写：Buffer.from 复制一份，避免把渲染层那块内存直接交给 fs 去写
          await fs.writeFile(result.filePath, Buffer.from(content));
        }
        return true;
      }
    )
  );

  // 系统通知桥
  // 【P1-7】这条以前也是裸 `_event`：任何来源都能弹一条系统通知——那是钓鱼与「渲染层被劫持后
  // 还在装正常」的最省事用法，现在来源不对就什么都不弹。
  ipcMain.handle(
    IPC_CHANNELS.appNotify,
    trustedHandler(IPC_CHANNELS.appNotify, async (_evt, title: string, body: string) => {
      if (Notification.isSupported()) {
        new Notification({ title, body }).show();
      }
    })
  );
  win.on("closed", () => {
    agent.dispose();
    void dshHost?.stop();
  });

  /**
   * 退出前的落盘握手（2026-10-09 全仓扫描 P0-6）：拦一次，请渲染层把每格没落盘的字写回盘，
   * 落成了才走、落不下去先问人、等不到回话就按原样放行。三条规矩与用例都在 `quit-flush.ts`。
   *
   * 为什么非得问渲染层：没保存的字只在那个窗口的内存里，主进程看不见，自己写不了。
   * 日志与崩溃钩子共用 `crash.log`——这两类事故本来就是同一次报障要看的两个现场。
   */
  installQuitFlush({
    // 接线由真机量出来（Electron 42.5.0 / Windows，探针与六份日志在 `scratch/quit-order-probe/`）：
    // 用户「点关闭」走的是**窗口的 close**；只挂 `before-quit` 时，那一刻要么根本没来（进程还留在后台），
    // 要么来了而窗口已经销毁——`hasWindow()` 为 false，握手第一步就 return，稿子跟着窗口一起没。
    // 两个事件交的是**同一个** handler：拦一次、超时放行、放行后不再拦，这套状态机的真身仍只有一份。
    onBeforeQuit: (handler) => {
      win.on("close", handler);
      app.on("before-quit", handler);
    },
    onFlushReply: (handler) => {
      // 【P1-7】退出握手收的是渲染层递来的「哪些稿子没落盘」：来源不对就一条都不认，
      // 否则一个外部页面能拿这句把关闭流程按在「有稿子没落盘」上（挡用户退出）。
      ipcMain.handle(
        IPC_CHANNELS.appFlushQuitDone,
        trustedHandler(IPC_CHANNELS.appFlushQuitDone, (_evt, reply: FlushQuitReply) => {
          handler(reply);
        })
      );
    },
    sendFlushRequest: () => {
      win.webContents.send(IPC_CHANNELS.appFlushQuitRequest);
    },
    hasWindow: () => !win.isDestroyed(),
    askUser: (summary) =>
      // 默认停在「留下」，回车/取消也留在：这一趟的初衷就是别把还没落盘的字带走。
      dialog.showMessageBoxSync({
        type: "warning",
        title: "墨宸 AI · 有稿子没能落盘",
        message: "还有稿子没写回磁盘。仍要退出吗？",
        detail: summary,
        buttons: ["仍要退出", "留下"],
        defaultId: 1,
        cancelId: 1
      }) === 0
        ? "quit"
        : "stay",
    after: (ms, onElapsed) => {
      const timer = setTimeout(onElapsed, ms);
      return () => clearTimeout(timer);
    },
    log: appendCrashLine,
    quit: () => app.quit()
  });

  // 【P1-8】加载的目标由上面 `resolveRendererLoad` 那一次算完：打包态永远落在本地 index.html 上，
  // env 只在开发态生效；判据与 trust 用的是同一份，所以「加载的是哪」与「谁算自己人」不会对不上。
  // 【审计 R-3】加载失败原先只落进 crash-guard 的通用崩溃弹窗，用户读不出是「界面没加载出来」；
  // 这里补一条说清的提示并留痕，否则打包后路径错一次就只剩白屏。
  const loading =
    rendererLoad.kind === "url"
      ? win.loadURL(rendererLoad.target)
      : win.loadFile(rendererLoad.target);
  void loading.catch((error: unknown) => {
    const text = loadFailureText(rendererLoad.target, error);
    appendCrashLine(`[窗口] ${text}`);
    void dialog.showMessageBox({
      type: "error",
      title: "墨宸 AI · 界面没能加载",
      message: "界面没能加载出来",
      detail: text
    });
  });

  // 启动自动检查（2026-10-10）：装了包才查；查到新版本弹系统通知指路「设置 → 关于」，其余只落日志。
  // 放在窗口加载之后：检查失败不该让首屏多等一毫秒。
  if (updateFeedUrl.trim() !== "") {
    void checkOnBoot(updateService, {
      notify: (title, body) => {
        if (Notification.isSupported()) new Notification({ title, body }).show();
      },
      log: appendCrashLine
    }).catch((error: unknown) => {
      appendCrashLine(
        `[更新] 启动检查异常：${error instanceof Error ? error.message : String(error)}`
      );
    });
  }
});

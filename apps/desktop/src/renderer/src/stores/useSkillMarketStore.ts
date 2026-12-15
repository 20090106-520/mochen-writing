import { defineStore } from "pinia";
import {
  MARKET_CATEGORIES,
  type MarketCategory,
  type MarketEntry,
  type SkillBackupEntry,
  type SkillPackImportDetail,
  type SkillPackImportResult
} from "@mochen/contracts";
import { copyText } from "../utils/clipboard";
import { copyFailedNote } from "../utils/import-report";
import { useAgentStore } from "./useAgentStore";

/**
 * 技能市场的渲染层状态（2026-10-07）。
 *
 * 【为什么不挂进 useAgentStore / useBookStore】
 * 那一层是「这一轮对话 / 这本书」的状态；市场是**装在应用里的东西**，
 * 与当前书、与当前线程都无关（装一次全局到处能用）。塞进去会让「换一个 store 就是一个作用域」
 * 这条约定失效——本仓的 skill-service 特意在注释里写了「书目录是运行时才有的，所以现问 book.current()」，
 * 市场这一侧压根没有那个依赖。
 * 另外 `useBookStore.ts` 已经正好 800 行（行数预算上限），`useAgentStore` 也只剩 54 行余量。
 *
 * 【判定只在这一份】
 * 装没装归主进程判（`catalogView` 在 contracts），这里只存它回的结果；
 * 「筛选到某一类」这种纯显示判定也住这里，模板不自己 filter。
 */
export type MarketFilter = MarketCategory | "全部";

/** 筛选的那一排：全部分类 + 「全部」。顺序由 `MARKET_CATEGORIES` 的声明序给定，不另写一份。 */
export const MARKET_FILTERS: MarketFilter[] = ["全部", ...MARKET_CATEGORIES];

export const useSkillMarketStore = defineStore("skillMarket", {
  state: () => ({
    /** 主进程回的那张表。空数组 = 还没问过，与「问了但一个都没有」由 `listed` 分开。 */
    entries: [] as MarketEntry[],
    /** null = 还没列过。真出过错（列不出来）时它会带一句中文。 */
    listed: null as boolean | null,
    /** 装/卸过程中的一句中文结果（成功也是一句）。空串 = 此刻没有反馈。 */
    notice: "",
    /** 正在装/卸的目录名；空串 = 此刻没有动作在跑。用于禁掉那颗按钮。 */
    busyDirName: "",
    /** 正在导入技能包（2026-12-12）：对话框开着的时候两颗钮都该是按不下去的。 */
    importing: false,
    /**
     * 上一批导入的逐份明细（2026-12-12）：`detailsOpen` 展开时照着它逐份列。
     * 主进程只在**批量**时给，单份导入是空表——单份的完整回执已经在那句话里了。
     */
    details: [] as SkillPackImportDetail[],
    /** 详情区开着没有。默认收起：回执那一句先说话，细节想要才展开。 */
    detailsOpen: false,
    /** 上一批里有没有「同名被拒」的那一份（2026-12-12）：决定要不要给「覆盖」那颗钮。 */
    canOverwrite: false,
    /**
     * 上一批导入里**有没有发生覆盖**（2026-12-12）：决定要不要给「打开留档目录」那颗钮。
     * 与 `canOverwrite` 分开：那颗钮在**覆盖之前**出现（问「要不要覆盖」），
     * 这一颗在**覆盖之后**出现（「去看看旧的那份」）。
     */
    backedUp: false,
    /**
     * 「恢复上一版」还能不能用（2026-12-13）。
     *
     * 【为什么与 `backedUp` 分开】两者在**恢复成功之后**分道扬镳：主进程的记忆取走即清空，
     * 于是恢复钮该收起（再点只会得到「这一次会话里还没有覆盖过」）；而 `.backup` 里
     * 那几份留档还在盘上，「打开留档目录」仍然是用户下一步最可能要做的事。
     * 用同一个标记管两颗钮，就会在恢复之后一起消失——真机上正是这么丢的。
     */
    canRestore: false,
    /** 刚复制成功的那一个名字（2026-12-12）：钮上短暂改字「已复制」，1.5 秒后自己复原。 */
    copiedName: "",
    /** 复制失败时那一句（空串＝没有失败）。失败必须看得见，不许假装成了。 */
    copyNote: "",
    /**
     * 留档版本清单（2026-12-13）：`<技能根>/.backup` 里现有的那几份，按技能分组、组内新→旧。
     * 由主进程枚举后给出（渲染层不解析目录名），点「查看留档版本」时才读一次。
     */
    backups: [] as SkillBackupEntry[],
    /** 版本清单是否展开（纯显示状态）：收起不清 `backups`，再打开不重读盘。 */
    backupsOpen: false,
    /**
     * 版本清单那一格要说的话：为什么列不出来，或「还没有任何留档」。
     * 【为什么不放 `notice`】`notice` 是导入回执那一格；清单是用户主动点开的旁支，
     * 它的话写在回执里会把「刚才那次导入到底成没成」顶掉。
     */
    backupNote: "",
    filter: "全部" as MarketFilter
  }),
  getters: {
    /** 当前筛选下要显示的那些条。判定在这里，模板只 v-for。 */
    visible(state): MarketEntry[] {
      if (state.filter === "全部") return state.entries;
      return state.entries.filter((e) => e.category === state.filter);
    },
    /** 正在忙的那一条是不是当前这条——模板据此决定按钮文案与禁用。 */
    isBusyOn(state) {
      return (dirName: string): boolean => state.busyDirName === dirName;
    }
  },
  actions: {
    setFilter(filter: MarketFilter): void {
      this.filter = filter;
    },
    /** 列一次市场。失败只写 notice、**不清空已显示的那张表**（与 refreshSkills 同一口径）。 */
    async refresh(): Promise<void> {
      try {
        const result = await window.mochen.listMarket();
        this.entries = result.entries;
        this.listed = result.listed;
        if (result.notice !== "") this.notice = result.notice;
      } catch (err) {
        this.listed = false;
        this.notice = `技能市场没有列出来：${reasonOf(err)}`;
      }
    },
    /**
     * 装一条。装完**必须重列**：已装标记是主进程按盘上实际情况判的，
     * 渲染层自己把 installed 翻成 true 就是第二份判据（铁律 6）。
     */
    async install(dirName: string): Promise<void> {
      await this.runInstall(dirName, window.mochen.installMarketSkill);
    },
    async uninstall(dirName: string): Promise<void> {
      await this.runInstall(dirName, window.mochen.uninstallMarketSkill);
    },
    /** install / uninstall 共用的那一次写盘。**只有这两个入口调它**，模板不调。 */
    async runInstall(dirName: string, call: (name: string) => Promise<string>): Promise<void> {
      if (this.busyDirName !== "") return;
      this.busyDirName = dirName;
      this.notice = "";
      try {
        this.notice = await call(dirName);
      } catch (err) {
        this.notice = `没能装卸这一条：${reasonOf(err)}`;
      } finally {
        this.busyDirName = "";
        await this.refresh();
        // **技能库那张表也得刷**：它是 agent store 里的另一张表（`refreshSkills`），
        // 盘的目录变了它不会自己变。不刷的后果很具体——用户在市场这一页装完，
        // 切回「已有的」看到的还是装之前那张表，新技能根本不在里面，
        // 而 notice 明明写着「装好了」。两张表各刷各的，判定仍只在主进程那一份。
        // 成败都刷：读盘很便宜，漏刷一次要等用户下次重开面板才发现。
        await useAgentStore().refreshSkills();
      }
    },
    /**
     * 导入技能包（2026-12-12）：`zip` = 选一个压缩包，`folder` = 选一个解压好的目录。
     *
     * 【为什么这里只递一个档位、不递路径】两条通道都由主进程弹框，路径在主进程里产生；
     * 渲染层连「从哪读」都说不出来，也就没有「导到任意目录」这条路。
     * 【为什么回执直接用主进程那一句】目录名、丢掉了几个非文本文件、超了哪条上限——
     * 全是主进程才看得见的事实，渲层再拼一句「导入成功」就是第二份判据，而且会说谎
     * （同名被拒、脚本文件被丢，都是「没导入成功」的一部分，得如实转达）。
     *
     * 【为什么回一个 boolean（2026-12-12）】调用点要按成败决定「要不要把用户带到那张卡上」
     * （`browse.revealImportedSkill`）。判成败只能读主进程回的 `ok`，渲染层不许看 notice
     * 文字去猜——那是第二份判据，而回执的字随时会改。
     */
    async importPack(kind: "zip" | "folder"): Promise<boolean> {
      if (this.importing) return false;
      return this.runImport(() =>
        kind === "zip" ? window.mochen.importSkillPackZip() : window.mochen.importSkillPackFolder()
      );
    },
    /**
     * 覆盖重导（2026-12-12）：只重试「上一批里因为同名被拒」的那几份。
     *
     * 【为什么渲染层不传任何东西】覆盖谁、从哪儿读，全在主进程的会话记忆里（见
     * `skills:import-overwrite` 的通道注释）。这里能表达的只有「重试刚才那一下」这个意图——
     * 一旦让渲染层指定目标，「静默替换用户改过的技能」就只差一次参数。
     */
    async overwriteLast(): Promise<boolean> {
      if (this.importing) return false;
      return this.runImport(() => window.mochen.importSkillPackOverwrite());
    },
    /** 两条导入通道共用的那一次写盘：收结果、刷两张表、回执最后写。 */
    async runImport(call: () => Promise<SkillPackImportResult>): Promise<boolean> {
      this.importing = true;
      this.notice = "";
      // 上一次的详情先清掉：新一次导入还挂着旧明细，用户会点开看到上一批的数字。
      this.details = [];
      this.detailsOpen = false;
      this.canOverwrite = false;
      this.backedUp = false;
      this.copiedName = "";
      this.copyNote = "";
      let receipt = "";
      let ok = false;
      let details: SkillPackImportDetail[] = [];
      let canOverwrite = false;
      let backedUp = false;
      try {
        const result = await call();
        // 取消（用户自己关的框）时主进程回空串：这时页面上不该冒出一句话。
        receipt = result.notice;
        ok = result.ok;
        details = result.details ?? [];
        // 覆盖钮只在「同名被拒」时给：别的失败（缺 name、超限）覆盖一次也还是失败。
        canOverwrite = result.canOverwrite === true;
        // 留档钮只在**这一批真的覆盖过**时给：没覆盖就没有「旧的那份」可看。
        backedUp = result.backedUp === true;
        // 覆盖过 ⇒ 主进程此刻记着「覆盖前那一版在哪」，恢复钮可以给。
        // 这一格**不在这里清**：清它的是「恢复成功」，那时才真的没有可恢复的对象。
        if (backedUp) this.canRestore = true;
        if (canOverwrite) this.detailsOpen = true;
      } catch (err) {
        receipt = `没能导入这个技能包：${reasonOf(err)}`;
      } finally {
        this.importing = false;
        // 与上面同一条口径：只有真装成了才存在「表变了」，但读盘很便宜，
        // 而漏刷一次的代价是用户以为导入失败——所以一律刷。
        await this.refresh();
        await useAgentStore().refreshSkills();
        // 【回执必须最后写（2026-12-12）】`refresh()` 在市场清单列不出来时也会写 notice，
        // 写在它前面就会被换掉——用户刚点完导入，看到的第一句话变成了「市场清单没列出来」，
        // 而那一次导入到底成没成，页面上再也找不到（下一句要等到下一次操作）。
        this.notice = receipt;
        this.details = details;
        this.canOverwrite = canOverwrite;
        this.backedUp = backedUp;
      }
      return ok;
    },
    /**
     * 打开留档目录（2026-12-12）：**不递参数**，`<全局技能根>/.backup` 由主进程拼。
     *
     * 【为什么成功不写 notice】成功的反馈是「系统的窗口自己弹出来了」；把它写成一句话
     * 反而会把刚上屏的导入回执顶掉——而那份回执里正写着这次留档到了哪儿。
     * 失败必须写：窗口没弹出来时，界面上一声不响，用户只会以为这颗钮坏了。
     */
    async openBackup(): Promise<void> {
      try {
        const result = await window.mochen.openSkillBackupDir();
        if (!result.ok) this.notice = result.notice;
      } catch (err) {
        this.notice = `打不开留档目录：${reasonOf(err)}`;
      }
    },
    /**
     * 复制一个被丢掉的文件名（2026-12-12）：详情里那些名字现在点了就能粘到别处去
     * （用户拿到名字的第一件事通常是去盘上找它，或者贴进搜索框）。
     *
     * 写剪贴板走 `utils/clipboard` 那一份（全仓唯一的「成没成」判据），不新开 IPC：
     * 渲染层本来就有 `navigator.clipboard`，绕主进程一圈只会多一次跨进程往返。
     */
    async copyDropped(name: string): Promise<void> {
      const done = await copyText(name);
      if (!done) {
        // 失败时把「已复制」一并撤掉：两个都留着，屏上就是一句自相矛盾的假话。
        this.copiedName = "";
        this.copyNote = copyFailedNote(name);
        return;
      }
      this.copyNote = "";
      this.copiedName = name;
      // 1.5 秒后自己复原：这颗钮的反馈是「刚才那一下成了」，不是一条常驻状态。
      if (copyTimer !== null) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        this.copiedName = "";
      }, COPY_FEEDBACK_MS);
    },
    /**
     * 恢复上一版（2026-12-13）：把覆盖前那一版从 `.backup` 里换回来。
     *
     * 【为什么成功也要写 notice】这条回执里有三样只有主进程知道的东西：恢复了哪几个、
     * 回到哪个时间点、**覆盖后的那份现在在哪**（用户很可能只是想看一眼旧版，然后换回去）。
     * 所以它不能像「打开留档目录」那样成功不吭声。
     *
     * 【为什么刷新放在写回执之前】`refresh()` 在市场清单列不出来时也会写 notice，
     * 写在它前面就会被顶掉（同 `runImport` 那条注释里的踩坑）。
     */
    async restoreBackup(): Promise<void> {
      this.importing = true;
      this.notice = "";
      // 两条路（拿到回执 / 通道炸了）都会给它赋值，所以不必先摆一个空串占位。
      let receipt: string;
      let ok = false;
      try {
        const result = await window.mochen.restoreSkillBackup();
        receipt = result.notice;
        ok = result.ok;
      } catch (err) {
        // 通道自己炸了（极少见）：也要出声，否则点了像没点。
        receipt = `没能恢复上一版：${reasonOf(err)}`;
      } finally {
        this.importing = false;
      }
      if (ok) {
        await this.refresh();
        await useAgentStore().refreshSkills();
        // 恢复成功只收起**恢复**那颗钮（2026-12-13 真机）：主进程的记忆取走即清空，
        // 再点只会得到「这一次会话里还没有覆盖过」。`backedUp` 不动——`.backup` 里
        // 那几份留档确实还在，「打开留档目录」得留着（用同一个标记管两颗钮，会把它一起弄丢）。
        this.canRestore = false;
      }
      this.notice = receipt;
    },
    /**
     * 展开 / 收起「留档版本」清单（2026-12-13）。
     *
     * 收起不读盘：清单是盘上快照，用户再打开同一份不需要重新枚举（要看最新的就点「恢复」之后，
     * 那条会自己重读一次——恢复改的正是这个目录）。
     */
    async toggleBackups(): Promise<void> {
      if (this.backupsOpen) {
        this.backupsOpen = false;
        return;
      }
      await this.loadBackups();
    },
    /**
     * 读一次留档清单（2026-12-13）。
     *
     * 【为什么失败不写 `notice`】清单是旁支：写进回执格会把「刚才那次导入成没成」顶掉。
     * 它的话进 `backupNote`，显示在清单那一格里。
     */
    async loadBackups(): Promise<void> {
      try {
        const result = await window.mochen.listSkillBackups();
        this.backups = result.entries;
        this.backupNote = result.ok && result.entries.length > 0 ? "" : result.notice;
      } catch (err) {
        // 通道自己炸了：清单清空并出声——否则用户看到的是上一次的旧清单，还以为盘上就是这样。
        this.backups = [];
        this.backupNote = `列不出留档：${reasonOf(err)}`;
      }
      this.backupsOpen = true;
    },
    /**
     * 把清单里的某一版换回来（2026-12-13）：只递两个名字，落点与判定全在主进程。
     *
     * 与「恢复上一版」同一条写法：成功要刷新技能表（否则库里的卡还是新那版），
     * 回执最后写（`refresh()` 在市场列不出来时也会写 notice）。恢复成功后再读一次清单：
     * 被换回来的那一份离开了 `.backup`，换下来的那一份进了新的留档目录。
     */
    async restoreBackupAt(entry: SkillBackupEntry): Promise<void> {
      this.importing = true;
      this.notice = "";
      let receipt: string;
      let ok = false;
      try {
        const result = await window.mochen.restoreSkillBackupAt({
          dirName: entry.dirName,
          backupName: entry.backupName
        });
        receipt = result.notice;
        ok = result.ok;
      } catch (err) {
        receipt = `没能恢复那一版：${reasonOf(err)}`;
      } finally {
        this.importing = false;
      }
      if (ok) {
        await this.refresh();
        await useAgentStore().refreshSkills();
        await this.loadBackups();
      }
      this.notice = receipt;
    },
    /** 展开 / 收起「导入详情」（2026-12-12）：纯显示状态，连接口都不碰。 */ toggleDetails(): void {
      this.detailsOpen = !this.detailsOpen;
    }
  }
});

/** 「已复制」亮多久（2026-12-12）：够看清、又不至于让用户以为那颗钮换了个功能。 */
const COPY_FEEDBACK_MS = 1500;

/**
 * 复原计时器（模块级一份）：页面只有一个详情区，同一时刻也只可能有一个「已复制」。
 * 连着点两个名字时清掉上一个的计时器，否则先点的那个会提前把后点的那个复原。
 */
let copyTimer: ReturnType<typeof setTimeout> | null = null;

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

import { defineStore } from "pinia";
import type { DshPluginRow, DshUiRect } from "@mochen/contracts";

/**
 * DSH 插件的渲染层状态（2026-12-14）。
 *
 * 【它与 usePluginStore 不是一回事】那一份管本仓自己的插件（插件目录 + `client.js`，
 * 有工具表、有安装前授权）；这一份管应用自有 DSH profile 里的**外部 bundle**——
 * 由 DSH 的 `pluginManager` 用 pnpm 装，装完要重启应用才挂上。
 *
 * 【判定全在主进程】装没装上、能不能卸、要不要重启，都由 DSH 的插件管理器说；
 * 这里只存它回的那张表与那句中文，模板不自己拼状态。
 */
export const useDshPluginStore = defineStore("dshPlugins", {
  state: () => ({
    /** 主进程回的全表（已装的、官方随带的都在）。列表只摆已装的那些。 */
    rows: [] as DshPluginRow[],
    /** null = 还没问过；false = 列不出来（那时 notice 有一句中文）。 */
    listed: null as boolean | null,
    /** 装/卸/列清单的结果（一句话）。空串 = 此刻没有反馈。 */
    notice: "",
    /** 安装框里的那句 spec。装成功之后清空，失败留着让人改。 */
    spec: "",
    /** 正在装或卸：两条都跑 pnpm，同时只允许一件。 */
    busy: false,
    /**
     * DSH 界面那块内嵌面板开没开（2026-12-14）。
     *
     * 视图本身在主进程（`WebContentsView`），这里只是这一侧的开关：模板据它画面板与占位，
     * 关的时候要把主进程那块也收掉，否则它会继续浮在页面上。
     */
    uiOpen: false
  }),
  getters: {
    /** 已装的那些单独摆一档——官方随带的、能按需装的不在这里铺开。 */
    installed(state): DshPluginRow[] {
      return state.rows.filter((one) => one.installed);
    }
  },
  actions: {
    /** 列一次。失败只写 notice、**不清空已显示的那张表**（与插件、技能市场同一口径）。 */
    async refresh(): Promise<void> {
      try {
        const result = await window.mochen.listDshPlugins();
        this.rows = result.rows;
        this.listed = result.ok;
        if (!result.ok) this.notice = result.message;
      } catch (err) {
        this.listed = false;
        this.notice = `DSH 插件清单没有列出来：${reasonOf(err)}`;
      }
    },
    /** 按 spec 装一个。做完一定重列：装没装上由主进程判，界面不自己翻。 */
    async install(): Promise<void> {
      const spec = this.spec.trim();
      if (spec === "") {
        this.notice = "先填一个包名（或仓库地址）。";
        return;
      }
      await this.run(
        () => window.mochen.installDshPlugin(spec),
        `没装上「${spec}」`,
        () => {
          this.spec = "";
        }
      );
    },
    /** 卸一个已装的。 */
    async remove(name: string): Promise<void> {
      await this.run(() => window.mochen.removeDshPlugin(name), `没卸掉「${name}」`);
    },
    /**
     * 打开 DSH 界面（2026-12-14）。
     *
     * 【rect 由调用方递】那块区域是页面排版量出来的，store 不碰 DOM。`null`＝面板还没排出来
     * （面板刚挂上、下一帧再量）；这时把开关关回去，并留一句话，不摆一块空白的白板。
     * 内核的 web 界面要现起，所以这一步会等一会儿：成功之前主进程不会回 `ok`。
     */
    async openUi(rect: DshUiRect | null): Promise<void> {
      if (rect === null) {
        this.uiOpen = false;
        this.notice = "界面还没排好：稍等一下再点一次。";
        return;
      }
      try {
        const result = await window.mochen.openDshUi(rect);
        this.uiOpen = result.ok;
        if (!result.ok) this.notice = result.message;
      } catch (err) {
        this.uiOpen = false;
        this.notice = `DSH 界面没打开：${reasonOf(err)}`;
      }
    },
    /** 面板挪了或窗口改了大小：把新位置报过去。没打开时什么都不做。 */
    async moveUi(rect: DshUiRect | null): Promise<void> {
      if (!this.uiOpen || rect === null) return;
      try {
        await window.mochen.moveDshUi(rect);
      } catch {
        // 挪位置失败不值得打扰用户：下一次尺寸变化还会再报。
      }
    },
    /** 收起面板。主进程那边已经关掉时也把开关落回来——留一个「开着」的假象更糟。 */
    async closeUi(): Promise<void> {
      this.uiOpen = false;
      try {
        await window.mochen.closeDshUi();
      } catch {
        // 窗口先一步关了：这边一致就行。
      }
    },
    async run(
      action: () => Promise<{ ok: boolean; message: string }>,
      fallback: string,
      done?: () => void
    ): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      try {
        const result = await action();
        this.notice = result.message;
        if (result.ok) done?.();
      } catch (err) {
        this.notice = `${fallback}：${reasonOf(err)}`;
      } finally {
        this.busy = false;
        // 成败都重列：失败时界面要回到真身说的那一态，不能停在乐观的假象上。
        await this.refresh();
      }
    }
  }
});

/** 失败原因那句话：不把英文技术串透给用户（与 usePluginStore 同一条规矩）。 */
function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

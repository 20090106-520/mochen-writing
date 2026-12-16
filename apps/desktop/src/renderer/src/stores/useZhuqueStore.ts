import { defineStore } from "pinia";
import type { DshUiRect } from "@mochen/contracts";

/**
 * 朱雀 AI 文本检测内嵌面板的渲染层状态（2026-12-16）。
 *
 * 【为什么单开一座 store】检测页写死在主进程（`zhuque-detector.ts`），这里只记「那块
 * `WebContentsView` 开没开、上一句回执是什么」，并把手上的矩形递给主进程。与 DSH 界面
 * （`useDshPluginStore.uiOpen`）同一套形状；不塞进免费模型或 DSH 插件 store——那两座各有
 * 各的台账，混进去读到的会是不相干的字段。
 */
export const useZhuqueStore = defineStore("zhuque", {
  state: () => ({
    /**
     * 内嵌视图开没开：视图在主进程（`WebContentsView`），这里只是这一侧的开关。
     * 关的时候要把主进程那块也收掉，否则它会继续浮在页面上。
     */
    uiOpen: false,
    /** 最近一次打开失败的那句中文；空串 = 没有要说的。 */
    notice: ""
  }),
  actions: {
    /**
     * 打开（或重新贴齐）内嵌视图。`rect` 由调用方从 DOM 量出来，`null` = 面板还没排好，
     * 这时不摆一块空白的白板，留一句话并保持开关为关。
     */
    async openUi(rect: DshUiRect | null): Promise<void> {
      if (rect === null) {
        this.uiOpen = false;
        this.notice = "面板还没排好：稍等一下再点一次。";
        return;
      }
      try {
        const result = await window.mochen.openZhuqueUi(rect);
        this.uiOpen = result.ok;
        this.notice = result.ok ? "" : result.message;
      } catch (err) {
        this.uiOpen = false;
        this.notice = `朱雀检测页面没打开：${reasonOf(err)}`;
      }
    },
    /** 面板挪了或窗口改了大小：把新位置报过去。没打开时什么都不做。 */
    async moveUi(rect: DshUiRect | null): Promise<void> {
      if (!this.uiOpen || rect === null) return;
      try {
        await window.mochen.moveZhuqueUi(rect);
      } catch {
        // 挪位置失败不值得打扰用户：下一次尺寸变化还会再报。
      }
    },
    /** 收起面板。主进程那边已经关掉时也把开关落回来——留一个「开着」的假象更糟。 */
    async closeUi(): Promise<void> {
      this.uiOpen = false;
      try {
        await window.mochen.closeZhuqueUi();
      } catch {
        // 窗口先一步关了：这边一致就行。
      }
    }
  }
});

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

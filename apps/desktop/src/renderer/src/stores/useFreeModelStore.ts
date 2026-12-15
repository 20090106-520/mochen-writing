import { defineStore } from "pinia";
import { OFM_BASE_URL, type FreeModelStatus } from "@mochen/contracts";
import { useProviderStore } from "./useProviderStore";

/**
 * 「免费模型」开关的渲染层状态（2026-12-16）。
 *
 * 【它只管这一枚开关】开关的两态与动作全在主进程（`dsh-free-model.ts`）：起停 DSH 内核、
 * 建网关连接与模型档案、关的时候切回原来的模型。这里只存它回的状态与那句中文，
 * 拨完之后顺手把模型 store 刷一下——输入卡与模型面板读的是同一份 `ProviderView`。
 *
 * 【为什么单开一座 store 而不是塞进 useDshPluginStore】那座是「DSH 插件管理」的台账
 * （bundle 清单、pnpm 装/卸），这一座是模型通路的开关；混进去两边都得读不相干的字段。
 */
export const useFreeModelStore = defineStore("freeModel", {
  state: () => ({
    /** 主进程回的当前状态；null = 还没问过。 */
    status: null as FreeModelStatus | null,
    /** 正在拨开关：一次只允许拨一下。 */
    busy: false,
    /** 最近一次动作给用户看的那句话；空串 = 此刻没有反馈。 */
    notice: ""
  }),
  getters: {
    /** 写作轮此刻是不是在用免费模型。 */
    isOn(state): boolean {
      return state.status?.on === true;
    },
    /** 网关根地址：状态还没回来时也先把应用自己那份真身摆出来，不编第二个数。 */
    baseUrl(state): string {
      return state.status?.baseUrl ?? OFM_BASE_URL;
    }
  },
  actions: {
    /** 读一次状态。失败只写 notice、保留上一次已知状态。 */
    async refresh(): Promise<void> {
      try {
        this.status = await window.mochen.freeModelStatus();
      } catch (err) {
        this.notice = `免费模型状态没读到：${reasonOf(err)}`;
      }
    },
    /**
     * 拨开关：`true`＝打开并用免费模型，`false`＝关掉并切回别的模型。
     *
     * 无论成败都重读一遍模型视图：主进程可能已经改过盘上的启用档案（例如开着的时候关，
     * 原先那条别的模型已经切回去了），不刷新的话输入卡那枚 chip 会停在旧模型上。
     */
    async setOn(on: boolean): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      try {
        const result = await window.mochen.switchFreeModel(on);
        this.status = result.status;
        this.notice = result.message;
      } catch (err) {
        this.notice = `免费模型开关没拨动：${reasonOf(err)}`;
      } finally {
        this.busy = false;
        try {
          await useProviderStore().refresh();
        } catch {
          // 模型视图刷不动不值得盖掉开关那句回执：下次打开设置还会重读。
        }
      }
    }
  }
});

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

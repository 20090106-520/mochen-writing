/**
 * 两版对照的界面状态（2026-12-01）。
 *
 * 单独一枚 store 而不是塞进 useBookStore：这是「历史面板里的一次临时选择」，
 * 关掉面板就该归零，和书稿本身的状态不是一回事；useBookStore 也已贴行数预算。
 * 编排仍在 utils/change-history 的 `compareChangeVersions`，这里只做「第一次点选基准、
 * 第二次点才真去比」的两次点击状态机。
 */
import { defineStore } from "pinia";
import { reactive, toRefs } from "vue";
import type { ChangeEntry } from "@mochen/contracts";
import { compareChangeVersions, type ChangeCompareIo } from "../utils/change-history";

/** 模块级、不捕 `this`：组件永远递不进备份路径，只能递一条历史记录。 */
const changeCompareIpc: ChangeCompareIo = {
  diffPair: (backupARelPath, backupBRelPath, docRelPath) =>
    window.mochen.diffChangePair(backupARelPath, backupBRelPath, docRelPath)
};

export const useChangeCompareStore = defineStore("change-compare", () => {
  const state = reactive({
    changeCompareBusy: false,
    changeCompareBase: null as ChangeEntry | null,
    changeCompare: null as { older: ChangeEntry; newer: ChangeEntry; diff: string } | null,
    changeCompareNotice: ""
  });

  /** 点第一条选基准；点第二条（同篇、不同快照）才真去主进程算 diff；再点基准本身＝取消。 */
  async function pick(entry: ChangeEntry): Promise<void> {
    const base = state.changeCompareBase;
    if (base !== null && base.backupRelPath === entry.backupRelPath) {
      state.changeCompareBase = null;
      state.changeCompare = null;
      state.changeCompareNotice = "";
      return;
    }
    if (base === null || base.docRelPath !== entry.docRelPath) {
      state.changeCompareBase = entry;
      state.changeCompare = null;
      state.changeCompareNotice = "";
      return;
    }
    state.changeCompareBase = null;
    await compareChangeVersions(state, changeCompareIpc, base, entry);
  }

  function clear(): void {
    state.changeCompareBusy = false;
    state.changeCompareBase = null;
    state.changeCompare = null;
    state.changeCompareNotice = "";
  }

  return { ...toRefs(state), pick, clear };
});

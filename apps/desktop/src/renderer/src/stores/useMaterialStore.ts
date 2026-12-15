/**
 * 素材库面板（2026-10-23）。
 *
 * 【为什么另立一个 store】与人物核对 / 时间线核对 / 伏笔台账同一个位置：`useBookStore` 管的是
 * 「当前打开的那一篇」，而素材库要列的是**全书 `materials/` 下的每一篇**——它不随当前标签变。
 *
 * 【为什么这一格只有一个布尔】清单不在这里存第二份：它直接从 `book.docs` 派生
 * （`docs` 已是扫描后的事实，kind === "material" 就是素材库）。存一份就是第二本账，
 * 迟早出现「盘上删了、面板还在」。
 */
import { defineStore } from "pinia";
import type { MaterialUploadSkipped } from "@mochen/contracts";

export const useMaterialStore = defineStore("material", {
  state: () => ({
    /** 浮层是否开着。挂在那枚右栏头部按钮上（与人物核对同一套路子）。 */
    open: false,
    /**
     * 上传进度与回执（2026-12-13）。
     *
     * 【为什么不放在面板组件里】面板是 `v-if` 挂上去的：主进程一弹系统选文件框，
     * 窗口失焦、浮层自己收起，组件当场被卸掉——进度与「收了几篇」的说明就跟着一起没了，
     * 用户点完文件回来只剩一张空界面。所以这三格住在 store 里，组件重挂还在。
     */
    uploading: "" as "" | "files" | "folder",
    /** 这一轮上传的一句话说明（成功说收了几篇，失败说为什么）。 */
    uploadNote: "",
    /** 没收下的文件与原因：原样摆出来，不藏。 */
    uploadSkipped: [] as MaterialUploadSkipped[]
  }),

  actions: {
    toggle(): void {
      this.open = !this.open;
    },

    close(): void {
      this.open = false;
    },

    /** 开一趟上传：先清掉上一轮的回执（否则旧的「已上传 3 篇」会冒充这一轮）。 */
    beginUpload(mode: "files" | "folder"): void {
      this.uploading = mode;
      this.uploadNote = "";
      this.uploadSkipped = [];
    },

    /**
     * 收尾：把回执摊开，并把浮层**放回来**。
     *
     * 【为什么强制 open = true】上传的起点几乎总是一趟系统选文件框，浮层在那时已经因为失焦
     * 收起了。不把它放回来，回执就永远没人看见——用户只会觉得「点了没反应」。
     * 用户点了取消也照样放回来：他只是关了文件框，不是要关素材库。
     */
    finishUpload(note: string, skipped: MaterialUploadSkipped[]): void {
      this.uploading = "";
      this.uploadNote = note;
      this.uploadSkipped = skipped;
      this.open = true;
    }
  }
});

import { defineStore } from "pinia";
import { toRaw } from "vue";
import { createDefaultAppearanceSettings, type AppearanceSettings } from "@mochen/contracts";
import { reconcileStoredSkin } from "../composables/appearanceSkinPreview";

/**
 * 写盘单飞链（2026-12-03）。
 *
 * 【病灶】`update` 是「先 await 写盘、成功才落 state」。两次快速改动（先切深色、紧接着切紧凑）
 * 都在同一份旧 state 上算 `next`，后一笔会把前一笔的字段**原样覆盖掉**；
 * 而界面上两次点击都像是生效了，用户只能过一会儿发现「我选的深色自己变回去了」。
 *
 * 【判据】每一笔改动排在上一笔落地之后再合并——`next` 在任务真正执行时才从 `this.settings` 取，
 * 于是后一笔天然包含前一笔的结果。串行还顺带保证落盘顺序与点击顺序一致，
 * 不会出现「后点的先写、先点的后写」。
 *
 * 链子放在模块里而不是 state 里：Promise 不该被 Pinia 的响应式代理包住；
 * 而且无论哪一笔失败，链子都在 `then(…, …)` 两侧继续往下走，不会卡死后续改动。
 */
let writeChain: Promise<unknown> = Promise.resolve();

/**
 * 外观设置的数据真身：App.vue 只管把 settings 刷上 DOM，读写都走这里。
 * load 在应用挂载时调一次（appearance:get）；update 是「改一处」的入口，
 * 每次都整份写回主进程（appearance:save），成功才落本地 state——
 * 失败时 state 不动（界面弹回原样），error 收一句中文，UI 如实转述，不假装存上了。
 */
export const useAppearanceStore = defineStore("appearance", {
  state: () => ({
    settings: createDefaultAppearanceSettings(),
    loaded: false,
    /**
     * 盘上存着**已被删除的皮肤**时被换掉的那个原 id；没换过是 `null`。
     *
     * 【这条状态为什么存在】2026-10-08 用户裁定「把没有皮肤没有图片的全删了，
     * 只保留有图片有皮肤的」，于是十套素面配色整族删除。而 `skin` 在 contracts 里
     * 是非枚举字符串，老 JSON 存着 `"paper"` 照样解析成功——
     * `load()` 会把它回落成广场第一套（`reconcileStoredSkin`，只改内存不写盘），
     * 这里留下原 id 是给界面**说实话**用的：外观页要说「你原来存的那套已经删除」，
     * 而不是假装它一直用的是现在这一套。
     * 【界面只许读这一条，不许自己查表猜】回落判定只有一份实现（在数据层），
     * 面板再查一遍就是第二份真相。
     */
    replacedSkinId: null as string | null,
    error: null as string | null
  }),
  actions: {
    async load(): Promise<void> {
      try {
        const snapshot = await window.mochen.appearanceGet();
        const { settings, replacedSkinId } = reconcileStoredSkin(snapshot.settings);
        this.settings = settings;
        this.replacedSkinId = replacedSkinId;
        this.loaded = true;
        this.error = null;
      } catch (error) {
        // 读失败就用默认值继续跑（和主进程「坏了退默认」一个口径），但要把话说明白。
        // 默认值自己就是广场第一套（contracts 的出厂默认已经跟着第二刀改成带画的那套），
        // 所以这一条路上没有「已下架」可说，replacedSkinId 保持 null。
        this.error = "外观设置没有读到，用的是默认主题。";
        console.error("appearance:get 失败", error);
      }
    },
    async update(patch: Partial<AppearanceSettings>): Promise<boolean> {
      /**
       * 真正的合并与写盘。**它排在队列里执行**，所以这里读到的 `this.settings`
       * 已经是上一笔落定之后的版本——这正是「连点两下不丢改动」的判据。
       */
      const persist = async (): Promise<boolean> => {
        /**
         * **必须 `toRaw`，不能只 `{ ...this.settings }`**（2026-10-06 真机撞出来的）。
         *
         * 浅展开只解开**顶层**：`this.settings` 是响应式对象，展开出来的 `next.mode` 是原始字符串，
         * 但 `next.light` / `next.dark` 仍然是 Vue 代理。Electron 在 IPC 的 send 端做结构化克隆，
         * 代理当场抛 `An object could not be cloned.` ⇒ **用户改任何外观设置都存不下来**，
         * 而 tsc / eslint / vitest 三关全绿（死掉的不是语法，是「那个值是代理」）。
         *
         * `toRaw(this.settings)` 返回的是 raw target，它的嵌套值本来就是 raw 的，
         * 一次就把整棵树解开。与批次 5-② 那个 EPUB `buildExport(toRaw(...))`、
         * 以及 `useBookStore.saveMeta` 的 `{ ...toRaw(this.meta), ...patch }` 是同一条口径。
         */
        const next: AppearanceSettings = { ...toRaw(this.settings), ...patch };
        try {
          await window.mochen.appearanceSave(next);
        } catch (error) {
          this.error = "外观设置没有保存成功，界面已弹回原来的样子。";
          console.error("appearance:save 失败", error);
          return false;
        }
        this.settings = next;
        /* 「已下架」那句到此收起：用户刚刚点过一次，写回盘上的就是他现在看到的这一套，
           再继续提示会变成一句过期的话。
           （这也是回落**不写盘**的那条边界另一侧：只有他主动点一次，
             盘上那份存着已删 id 的设置才会被换掉。） */
        this.replacedSkinId = null;
        this.error = null;
        return true;
      };

      const run = writeChain.then(persist, persist);
      // 链子只关心「上一笔什么时候结束」，不吞结果：调用方拿到的仍是这一笔的布尔值。
      writeChain = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    /**
     * 恢复出厂外观（2026-12-03）。
     *
     * 【判据】整份写回 contracts 的默认值，而不是在面板里逐字段「猜默认」——
     * 出厂只有一份（`createDefaultAppearanceSettings`），抄第二份就会在下次改默认时漂。
     * 走的是 `update` 同一条队列，所以连点「恢复默认」也不会和别的改动互相覆盖。
     */
    async resetToDefaults(): Promise<boolean> {
      return this.update(createDefaultAppearanceSettings());
    }
  }
});

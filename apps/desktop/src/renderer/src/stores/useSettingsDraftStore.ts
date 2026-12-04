import { defineStore } from "pinia";

/**
 * 设置页的会话内草稿（2026-12-03）。
 *
 * 【病灶】「AI 记忆」的摘要/人物状态与「远程备份」的地址/密码都只存在各自组件的本地 ref。
 * 设置页的分类是 `v-if` 切换的，切走即卸载，那一格连同用户刚敲的字一起消失——
 * 没有提示，也没有暂存。用户的原话是「我就去看了眼模型配置，回来全没了」。
 *
 * 【判据】草稿是**这一次设置会话的视图态**，不是设置真身：不进 localStorage、不写盘，
 * 离开设置页（SettingsPage 卸载）就整份清掉。真身仍旧只有两处——
 * 摘要住 `book.json` 的 `digest`，WebDAV 配置住主进程，面板存盘成功即把草稿清掉。
 *
 * 【为什么摘要草稿要带 base】章末摘要会自动重写 `digest`。若用户离开的这段时间摘要
 * 被后台改过，再把旧草稿灌回去就是把新生成的内容悄悄盖掉。所以草稿记下「离开时的盘上值」，
 * 回来时只有盘上仍是那一份才认它；对不上就作废、以盘上为准。
 */
export interface DigestDraft {
  readonly summary: string;
  readonly cast: string;
  /** 离开时盘上的摘要与人物状态：回来时用来判断「后台有没有改写过」。 */
  readonly baseSummary: string;
  readonly baseCast: string;
}

export interface WebdavDraft {
  readonly url: string;
  readonly username: string;
  /** 只活在本进程内存里，绝不落盘（与组件里那格 passwordDraft 同一条口径）。 */
  readonly password: string;
}

export const useSettingsDraftStore = defineStore("settingsDraft", {
  state: () => ({
    digest: null as DigestDraft | null,
    webdav: null as WebdavDraft | null
  }),
  actions: {
    setDigest(draft: DigestDraft): void {
      this.digest = draft;
    },
    clearDigest(): void {
      this.digest = null;
    },
    setWebdav(draft: WebdavDraft): void {
      this.webdav = draft;
    },
    clearWebdav(): void {
      this.webdav = null;
    },
    /** 离开设置页：草稿只服务这一次会话，带走一段没存的摘要或一个密码都是隐患。 */
    reset(): void {
      this.digest = null;
      this.webdav = null;
    }
  }
});

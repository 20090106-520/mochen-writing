/**
 * 设置页的会话草稿（2026-12-03）。
 *
 * 【病灶】十个分类是 `v-if` 切换的，切走即卸载：记忆页改到一半的摘要、远程备份页
 * 刚敲的地址与密码都只活在组件本地 ref，回去时一片空白，也没有任何提示。
 * 【判据】草稿只活在这一次设置会话里（不落盘），离开设置页整份清掉；
 * 摘要草稿还带「离开时的盘上值」，后台重写过就不恢复，免得悄悄盖掉新摘要。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useSettingsDraftStore } from "./useSettingsDraftStore";

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("useSettingsDraftStore · 会话内草稿", () => {
  it("摘要草稿带基准：存进去什么样，读回来什么样", () => {
    const draft = useSettingsDraftStore();
    draft.setDigest({
      summary: "改到一半的摘要",
      cast: "改到一半的人物状态",
      baseSummary: "盘上的摘要",
      baseCast: "盘上的人物状态"
    });
    expect(draft.digest).toEqual({
      summary: "改到一半的摘要",
      cast: "改到一半的人物状态",
      baseSummary: "盘上的摘要",
      baseCast: "盘上的人物状态"
    });
    draft.clearDigest();
    expect(draft.digest).toBeNull();
  });

  it("WebDAV 草稿三格都在（密码只在内存，不进任何持久化）", () => {
    const draft = useSettingsDraftStore();
    draft.setWebdav({ url: "https://dav.example.com", username: "me", password: "pw" });
    expect(draft.webdav?.password).toBe("pw");
    draft.clearWebdav();
    expect(draft.webdav).toBeNull();
  });

  it("离开设置页：两类草稿一起清掉，不把没存的字和密码带出这一页", () => {
    const draft = useSettingsDraftStore();
    draft.setDigest({ summary: "s", cast: "c", baseSummary: "bs", baseCast: "bc" });
    draft.setWebdav({ url: "u", username: "n", password: "p" });
    draft.reset();
    expect(draft.digest).toBeNull();
    expect(draft.webdav).toBeNull();
  });
});

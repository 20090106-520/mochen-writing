/**
 * 设置页的两处「改完就丢」修复（2026-12-03）：
 * ① 切分类不重置滚动：内容区是滚动容器，而分类切换只改 settingsTab；
 * ② 切分类即卸载：记忆与远程备份的未保存草稿要能接上，离开设置页再清掉。
 *
 * 本仓 `.vue` 零类型检查、零运行时覆盖（见 provider-settings-wiring 顶部那条），
 * 所以接线只能读源码钉住：钉的是「有没有那一步」，不是渲染结果。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, vueSource } from "../utils/vue-source-reader";

const page = vueSource("components/SettingsPage.vue");
const memoryScript = scriptSource("components/MemoryPanel.vue");
const memoryMarkup = templateSource("components/MemoryPanel.vue");
const webdavScript = scriptSource("components/WebdavPanel.vue");
const webdavMarkup = templateSource("components/WebdavPanel.vue");

describe("设置页 · 切分类回到顶部", () => {
  it("内容区挂了 ref，settingsTab 一变就把 scrollTop 归零", () => {
    expect(page).toContain('ref="contentEl"');
    expect(page).toContain("watch(settingsTab");
    expect(page).toContain(".scrollTop = 0");
  });

  it("离开设置页把会话草稿一起清掉（草稿不跟着出这一页）", () => {
    expect(page).toContain("useSettingsDraftStore");
    expect(page).toContain("settingsDraft.reset()");
  });
});

describe("AI 记忆 · 草稿能接上", () => {
  it("挂载先认草稿、再认盘上；草稿与盘上对不上就作废", () => {
    expect(memoryScript).toContain("const saved = draftStore.digest");
    expect(memoryScript).toContain("saved.baseSummary === current.summary");
    expect(memoryScript).toContain("draftStore.clearDigest()");
  });

  it("键入即写草稿；存盘成功清掉并说明「这次是从草稿恢复的」", () => {
    expect(memoryScript).toContain("draftStore.setDigest({");
    expect(memoryMarkup).toContain('v-if="restoredFromDraft"');
  });
});

describe("远程备份 · 地址/用户名/密码的草稿能接上", () => {
  it("挂载时若有草稿就原样还回来，否则才从盘上灌值", () => {
    expect(webdavScript).toContain("const saved = draftStore.webdav");
    expect(webdavScript).toContain("urlDraft.value = saved.url");
    expect(webdavScript).toContain("passwordDraft.value = saved.password");
  });

  it("与盘上完全一致时清掉草稿：没动过不算「上次没存」", () => {
    expect(webdavScript).toContain("draftStore.clearWebdav()");
    expect(webdavScript).toContain("sameAsSaved");
  });
});

describe("破坏性操作 · 清密码也要两步", () => {
  it("「清除密码」只打开确认条，确认条里才真调 clearPassword", () => {
    expect(webdavMarkup).toContain('@click="confirmClear = true"');
    expect(webdavMarkup).toContain('@click="clearPassword"');
    expect(webdavMarkup).toContain("settings-confirm-row");
  });
});

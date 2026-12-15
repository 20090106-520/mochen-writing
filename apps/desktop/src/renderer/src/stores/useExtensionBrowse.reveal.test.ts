import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { INSTALLED_FILTER, useExtensionBrowseStore } from "./useExtensionBrowse";

/**
 * 「导入成功后把用户带到那张卡上」的那一步（2026-12-12）。
 *
 * 为什么值得一条用例：导入的**可见性**与「装没装成」是两件事。卡落在盘上、
 * 回执也说「已经能看到它」，而用户当时停在「文风」那一档——列表里就是没有，
 * 他会以为导入失败。这条用例钉的是「切哪一档 / 什么时候不切 / 哪些条件不许动」。
 */

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("useExtensionBrowse · 导入后把新卡带进视野", () => {
  it("停在具体分类档时会切到「已安装」（导入的技能一定在盘上，那一档一定看得见它）", () => {
    const browse = useExtensionBrowseStore();
    browse.setFilter("skills", "文风");
    browse.revealImportedSkill();
    expect(browse.pages.skills.filter).toBe(INSTALLED_FILTER);
  });

  it("已经在「全部 / 已安装」时也照做一遍：重设同样的档是无害的，条件一并清干净", () => {
    const browse = useExtensionBrowseStore();
    browse.revealImportedSkill();
    expect(browse.pages.skills.filter).toBe(INSTALLED_FILTER);
    browse.setFilter("skills", INSTALLED_FILTER);
    browse.revealImportedSkill();
    expect(browse.pages.skills.filter).toBe(INSTALLED_FILTER);
  });

  it("搜索词也清掉：留着它，新卡照样会被那一词挡住（回执却说装好了）", () => {
    const browse = useExtensionBrowseStore();
    browse.pages.skills.draft = "节奏";
    browse.submitSearch("skills");
    browse.setFilter("skills", "结构");

    browse.revealImportedSkill();

    // 2026-12-12 改判：上一版这里断言「搜索词一概不碰」，结果成了另一种「导入了但看不到」。
    expect(browse.pages.skills.query).toBe("");
    expect(browse.pages.skills.draft).toBe("");
  });

  it("插件那一页的档不受影响（两页各管一份）", () => {
    const browse = useExtensionBrowseStore();
    browse.setFilter("plugins", INSTALLED_FILTER);
    browse.setFilter("skills", "文风");

    browse.revealImportedSkill();

    expect(browse.pages.plugins.filter).toBe(INSTALLED_FILTER);
    expect(browse.pages.skills.filter).toBe(INSTALLED_FILTER);
  });
});

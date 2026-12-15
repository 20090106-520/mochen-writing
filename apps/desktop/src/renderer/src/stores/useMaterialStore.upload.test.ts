import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMaterialStore } from "./useMaterialStore";

/**
 * 素材库面板的上传回执（2026-12-13）。
 *
 * 起因是真机上踩到的一处：面板是浮层，主进程一弹系统选文件框，窗口失焦、浮层自己收起，
 * 面板组件当场被 `v-if` 卸掉——回执若住在组件里，用户点完文件回来只剩一张空界面。
 * 所以回执住 store，并且**收尾必须把浮层放回来**。这里钉的就是这两条。
 */

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("上传回执", () => {
  it("开一趟上传先清掉上一轮的回执（旧的「已上传 3 篇」不许冒充这一轮）", () => {
    const store = useMaterialStore();
    store.finishUpload("已上传 3 篇到素材库：「参考」", [{ name: "a.png", reason: "读不出字" }]);
    store.beginUpload("files");
    expect(store.uploading).toBe("files");
    expect(store.uploadNote).toBe("");
    expect(store.uploadSkipped).toEqual([]);
  });

  it("收尾把回执摊开，并把浮层放回来——弹过系统文件框之后它已经收起了", () => {
    const store = useMaterialStore();
    store.open = false; // 模拟「选文件框一弹，浮层因失焦自己收起」
    store.beginUpload("folder");
    store.finishUpload("已上传 1 篇到素材库：「潮汐表」", []);
    expect(store.uploading).toBe("");
    expect(store.uploadNote).toContain("潮汐表");
    expect(store.open).toBe(true);
  });

  it("取消也放回来：用户只是关了文件框，不是要关素材库", () => {
    const store = useMaterialStore();
    store.open = false;
    store.beginUpload("files");
    store.finishUpload("", []);
    expect(store.uploading).toBe("");
    expect(store.uploadNote).toBe("");
    expect(store.open).toBe(true);
  });
});

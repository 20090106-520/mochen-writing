/// <reference types="node" />
/**
 * 写作目标字数的接线契约（2026-12-02 / 2026-12-03）。
 *
 * `.vue` 的 `<script setup>` 不进类型程序，装配层有没有真的把「每篇基准」接上，
 * 只能读源钉。三件事：
 * ① 基准来自 goal-baseline（不是装配层自己又养一份 lastSavedContent）；
 * ② 字数由「写盘真的成功」这一事件驱动——保存 / 关标签 / 退出兜底同一个口子；
 * ③ 不再用 `book.saving` 的翻动去猜「刚才写的是哪一篇」。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { countNeedle, scriptSource } from "../utils/vue-source-reader";

const APP = scriptSource("App.vue");
const STORE = readFileSync(path.join(__dirname, "../stores/useBookStore.ts"), "utf8");

describe("写作目标 · 每篇文稿的保存基准", () => {
  it("基准来自 goal-baseline，装配层不自己维护一份 lastSavedContent", () => {
    expect(APP).toContain("createWritingBaseline()");
    expect(APP).not.toContain("lastSavedContent");
    expect(countNeedle("recordWriting(", APP), "写盘事件只记一次").toBe(1);
  });

  it("干净稿载入时记基准、写盘成功后读基准并推进", () => {
    expect(APP).toContain("goalBaseline.remember(relPath, draft)");
    expect(APP).toContain("goalBaseline.get(relPath)");
    expect(APP).toContain("goalBaseline.remember(relPath, content)");
  });
});

describe("写作目标 · 写盘成功这一件事只有一条来源", () => {
  it("装配层订阅 onDocWritten，不再看 book.saving 猜归属", () => {
    expect(APP).toContain("onDocWritten(");
    expect(APP).toContain("stopDocWritten = onDocWritten");
    expect(APP).toContain("stopDocWritten?.()");
    expect(APP).not.toContain("pendingSave");
    expect(APP).not.toContain("() => book.saving");
  });

  it("useBookStore 的写盘口指向 writeDocTracked：保存 / 关标签 / 退出共用同一个函数", () => {
    expect(STORE).toContain('const writeDocIpc: FlushIO["write"] = writeDocTracked;');
    // 反向：store 里不许再留一条直连 window.mochen.writeDoc 的旁路。
    expect(STORE).not.toContain("window.mochen.writeDoc");
  });
});

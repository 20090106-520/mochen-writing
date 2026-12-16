/**
 * 黄金三章诊断面板（2026-12-16）。
 *
 * 与人物设定核对、时间线核对同一个位置：**另立一个 store**（useBookStore 是当前打开的那一篇，
 * 这里读的是全书前几章正文）。判定真身在 `contracts/golden-three`（纯函数、单测在那边），
 * 这里只负责读盘、组输入、存结果。
 *
 * 读盘纪律同人物核对：
 * - `allSettled`：一章读不到不拖垮整张表；
 * - 读不到 / 空章**不冒充没问题**：单独记一句「跳过几章」，不悄悄当它们通过；
 * - 只读前几章（默认 3 章）且只读不写、不出网。
 */
import { defineStore } from "pinia";
import {
  GOLDEN_THREE_DEFAULT_COUNT,
  goldenThreeChapterStats,
  goldenThreeOf,
  splitFrontmatter,
  type GoldenThreeChapter,
  type GoldenThreeReport
} from "@mochen/contracts";
import type { GoldenThreePanelChapter } from "../utils/golden-three-readout";
import { useBookStore } from "./useBookStore";

/** 剥 frontmatter 取正文——切分真身在 contracts 的 splitFrontmatter，不另写围栏规则。 */
function bodyOf(raw: string): string {
  return splitFrontmatter(raw).body;
}

export const useGoldenThreeStore = defineStore("goldenThree", {
  state: () => ({
    open: false,
    busy: false,
    /** 读盘失败或跳过空章时的中文说明；空串 = 前几章都读到了。 */
    notice: "" as string,
    report: null as GoldenThreeReport | null,
    /** 参与诊断的章节读数（章节号沿用它在书里的位置，不重排）。 */
    chapters: [] as GoldenThreePanelChapter[]
  }),

  actions: {
    async load(): Promise<void> {
      const book = useBookStore();
      const docs = book.docs
        .filter((doc) => doc.kind === "chapter")
        .slice(0, GOLDEN_THREE_DEFAULT_COUNT);
      this.notice = "";
      this.report = null;
      this.chapters = [];
      if (docs.length === 0) {
        this.notice = "这本书还没有章节正文，没得诊断。";
        return;
      }
      this.busy = true;
      try {
        const raws = await Promise.allSettled(
          docs.map((doc) => window.mochen.readDoc(doc.relPath))
        );
        const inputs: GoldenThreeChapter[] = [];
        const rows: GoldenThreePanelChapter[] = [];
        let unreadable = 0;
        let empty = 0;
        docs.forEach((doc, index) => {
          const one = raws[index];
          if (one?.status !== "fulfilled") {
            unreadable += 1;
            return;
          }
          const text = bodyOf(one.value.content);
          if (text.trim() === "") {
            empty += 1;
            return;
          }
          const no = index + 1;
          const chapter: GoldenThreeChapter = { no, title: doc.title, text };
          inputs.push(chapter);
          rows.push({
            no,
            title: doc.title,
            relPath: doc.relPath,
            ...goldenThreeChapterStats(chapter)
          });
        });
        const notes: string[] = [];
        if (unreadable > 0) notes.push(`有 ${unreadable} 章没读出来，未计入`);
        if (empty > 0) notes.push(`有 ${empty} 章是空的，未计入`);
        this.notice = notes.length > 0 ? `${notes.join("；")}。` : "";
        if (inputs.length === 0) return;
        this.chapters = rows;
        this.report = goldenThreeOf(inputs);
      } catch (err) {
        this.notice = `章节没读回来：${
          err instanceof Error && err.message !== "" ? err.message : String(err)
        }`;
      } finally {
        this.busy = false;
      }
    },

    async toggle(): Promise<void> {
      this.open = !this.open;
      if (this.open) await this.load();
    },

    close(): void {
      this.open = false;
    }
  }
});

/**
 * 提示词一键增强的编排（2026-12-15，从 CenterColumn 的 onEnhancePrompt 抽出来）。
 *
 * 为什么单开一份：CenterColumn.vue 已经贴着 800 行预算，而这段「取故事原料 → 交给纯函数
 * enhancePrompt」的逻辑只有两处外部依赖（读盘、读当前书状态），搬出来既省行数又能单测。
 * 判定仍在 utils/prompt-enhance（拼文本）；这里只做「去哪取料、取不到就空着」，
 * 不编造：读不到上一章就不带承接口，而不是拿本章末尾凑一句。
 */
import { chapterTail } from "./chapter-reference";
import { enhancePrompt, isEnhancedPrompt } from "./prompt-enhance";
import type { StyleGuide } from "./style-guide";

export interface EnhanceChapterRef {
  relPath: string;
  title: string;
}

export interface EnhanceDraftInput {
  draft: string;
  chapters: readonly EnhanceChapterRef[];
  activeRelPath: string | null;
  foreshadows: readonly string[];
  characters: readonly string[];
  styleGuide: StyleGuide;
  readDoc: (relPath: string) => Promise<{ content: string }>;
}

export type EnhanceDraftResult =
  { kind: "empty" } | { kind: "already" } | { kind: "done"; text: string };

export async function enhanceDraftWithStory(input: EnhanceDraftInput): Promise<EnhanceDraftResult> {
  if (input.draft.trim() === "") return { kind: "empty" };
  if (isEnhancedPrompt(input.draft)) return { kind: "already" };

  const { chapters } = input;
  const active = chapters.find((doc) => doc.relPath === input.activeRelPath) ?? chapters.at(-1);
  let prevTitle = "";
  let prevTail = "";
  if (active !== undefined) {
    const index = chapters.findIndex((doc) => doc.relPath === active.relPath);
    const prev = index > 0 ? chapters[index - 1] : undefined;
    if (prev !== undefined) {
      prevTitle = prev.title;
      try {
        prevTail = chapterTail((await input.readDoc(prev.relPath)).content);
      } catch {
        // 读不到上一章就不带承接口：宁可不写，不编一句。
      }
    }
  }
  const next = enhancePrompt(input.draft, {
    chapterTitle: active?.title ?? "",
    prevChapterTitle: prevTitle,
    prevTail,
    foreshadows: input.foreshadows,
    characters: input.characters,
    styleGuide: input.styleGuide
  });
  if (next === input.draft) return { kind: "already" };
  return { kind: "done", text: next };
}

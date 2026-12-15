/**
 * 提示词一键增强（2026-12-15）。
 *
 * 对应 huaguoxingkong/dsh-prompt-rewriter 的「一键增强」：
 * 把作者随手写的一句「续写这一章」补成一份|带上本书上下文的完整委托——
 * 本章、上一章承接口、待回收伏笔、人物、用语规范、落笔要求。
 * 纯函数、不调模型；已经带增强标记的文本原样返回（重复点不会套娃）。
 */
import { styleGuideIsEmpty, styleGuideLines, type StyleGuide } from "./style-guide";

export const ENHANCE_MARKER = "【写前对齐 · 提示词已增强】";
export const ENHANCE_MAX_FORESHADOWS = 6;
export const ENHANCE_MAX_CHARACTERS = 8;

export interface EnhanceContext {
  chapterTitle: string;
  prevChapterTitle: string;
  prevTail: string;
  foreshadows: readonly string[];
  characters: readonly string[];
  styleGuide: StyleGuide;
}

export function isEnhancedPrompt(text: string): boolean {
  return text.includes(ENHANCE_MARKER);
}

function clipList(items: readonly string[], max: number): string {
  const clean = items.map((item) => item.trim()).filter((item) => item !== "");
  if (clean.length === 0) return "";
  const shown = clean.slice(0, max).join("、");
  return clean.length > max ? `${shown} 等 ${clean.length} 项` : shown;
}

export function enhancePrompt(draft: string, context: EnhanceContext): string {
  const base = draft.trim();
  if (base === "") return "";
  if (isEnhancedPrompt(base)) return base;

  const blocks: string[] = [base, ENHANCE_MARKER];
  const chapter = context.chapterTitle.trim();
  if (chapter !== "") blocks.push(`- 本章：《${chapter}》`);
  const prevTitle = context.prevChapterTitle.trim();
  const tail = context.prevTail.trim();
  if (tail !== "") {
    blocks.push(
      prevTitle === ""
        ? `- 上一章承接口（收尾）：${tail}`
        : `- 上一章承接口（《${prevTitle}》收尾）：${tail}`
    );
  }
  const foreshadows = clipList(context.foreshadows, ENHANCE_MAX_FORESHADOWS);
  if (foreshadows !== "") blocks.push(`- 待回收伏笔：${foreshadows}`);
  const characters = clipList(context.characters, ENHANCE_MAX_CHARACTERS);
  if (characters !== "") blocks.push(`- 场上有名字的人物：${characters}`);
  if (!styleGuideIsEmpty(context.styleGuide)) {
    const lines = styleGuideLines(context.styleGuide)
      .map((line) => `${line.label}：${line.value}`)
      .join("；");
    blocks.push(`- 用语规范：${lines}`);
  }

  blocks.push(
    [
      "【落笔要求】",
      "1. 先接住上一章最后发生的事，再往下写，不要重新交代前情。",
      "2. 伏笔只在自然的地方碰，不许为了回收硬塞。",
      "3. 人物称呼、叙述人称与口吻严格按上面的用语规范；没写的按正文既有习惯。",
      "4. 只输出正文，不写解释、总结与「总之」式收尾。",
      "5. 写完停在一个动作或悬念上，别替下一章收束。"
    ].join("\n")
  );
  return blocks.join("\n");
}

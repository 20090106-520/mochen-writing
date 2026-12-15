/**
 * 开写前取齐（2026-12-15）：把「落笔前该摆在手边的四样」拼成一段可填入输入框的简报。
 *
 * 对应 siweina/dsh-novel-writer 的开写前取齐：
 * 上一章承接口 / 待回收伏笔 / 人物卡 / 用语规范。
 * 只做纯拼接，不猜、不补、不调用模型；缺哪一格就如实写缺。
 */
import { styleGuideBrief, type StyleGuide } from "./style-guide";

export interface PrewriteForeshadow {
  title: string;
  plantedIn: string;
}

export interface PrewriteCharacter {
  title: string;
  summary: string;
}

export interface PrewriteBriefInput {
  /** 要写的这一章（可为空串：还没选章）。 */
  chapterTitle: string;
  prevChapterTitle: string;
  prevTail: string;
  foreshadows: readonly PrewriteForeshadow[];
  characters: readonly PrewriteCharacter[];
  styleGuide: StyleGuide;
}

export const PREWRITE_NO_CHAPTER = "（还没打开章节——先选一章，或直接拿这四样写新章）";
export const PREWRITE_NO_PREV = "（这是第一章，前面没有可接的上文）";
export const PREWRITE_NO_FORESHADOW = "（台账里没有待回收的伏笔）";
export const PREWRITE_NO_CHARACTER = "（设定库里还没有人物卡）";

export function buildPrewriteBrief(input: PrewriteBriefInput): string {
  const chapter = input.chapterTitle.trim();
  const head = `【开写前取齐】${chapter === "" ? PREWRITE_NO_CHAPTER : `为「${chapter}」备齐四样`}`;
  const prevHead =
    input.prevChapterTitle.trim() === ""
      ? "## 一、上一章承接口"
      : `## 一、上一章承接口（《${input.prevChapterTitle.trim()}》收尾）`;
  const tail = input.prevTail.trim();
  const prevBlock = prevHead + "\n" + (tail === "" ? PREWRITE_NO_PREV : tail);

  const foreshadowBlock =
    "## 二、待回收伏笔（" +
    `${input.foreshadows.length} 条）\n` +
    (input.foreshadows.length === 0
      ? PREWRITE_NO_FORESHADOW
      : input.foreshadows
          .map((row) => {
            const planted = row.plantedIn.trim();
            return planted === "" ? `- ${row.title}` : `- ${row.title}（埋于 ${planted}）`;
          })
          .join("\n"));

  const characterBlock =
    "## 三、人物卡（" +
    `${input.characters.length} 人）\n` +
    (input.characters.length === 0
      ? PREWRITE_NO_CHARACTER
      : input.characters
          .map((one) => {
            const summary = one.summary.trim();
            return summary === "" ? `- ${one.title}` : `- ${one.title}：${summary}`;
          })
          .join("\n"));

  const style = styleGuideBrief(input.styleGuide);
  const styleBlock = "## 四、用语规范\n" + (style === "" ? "（还没填用语规范）" : style);

  return [
    head,
    prevBlock,
    foreshadowBlock,
    characterBlock,
    styleBlock,
    "落笔前先对齐上面四样：承接口接得上，伏笔不漏，人物称呼与用语规范不走样。"
  ].join("\n\n");
}

/** 人物卡摘要：去掉档案头后取第一段，压成一行，最多 60 字。 */
export function characterSummaryOf(content: string): string {
  const body = content
    .replace(/^\uFEFF?\s*---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
    .filter((line) => line !== "")
    .join(" ");
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length <= 60 ? flat : `${flat.slice(0, 60)}…`;
}

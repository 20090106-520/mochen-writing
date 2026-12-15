/**
 * 审校 + 考据（2026-12-15）：对应 lifangjin/dsh-maoying 主编五帮手里的「审校 / 考据」。
 *
 * 审校：复用既有本地读数（reviewReport）与 AI 味词表（findAiSlop），不调模型、不联网，
 * 再把读数拼成一段可交给助手的清单。
 * 考据：从正文里抽出「像需要查证」的年代、职官、地名、书名、度量、外文缩写；
 * 只给线索（含行号与次数），**不下真伪判断**，提问里也写明「查不到就标存疑」。
 */
import { reviewReport, type ReviewReport } from "./review-score";
import { findAiSlop, slopVerdict, type SlopHit, type SlopVerdict } from "./ai-slop";

export const RESEARCH_CATEGORY_LABELS = {
  year: "纪年",
  office: "职官",
  place: "地名",
  measure: "度量",
  work: "书名",
  acronym: "外文缩写"
} as const;

export type ResearchCategory = keyof typeof RESEARCH_CATEGORY_LABELS;

export interface ResearchItem {
  category: ResearchCategory;
  term: string;
  count: number;
  /** 首次出现的 1 起行号。 */
  line: number;
  /** 首次出现处前后一截原文。 */
  context: string;
}

export const MAX_RESEARCH_ITEMS = 60;

interface Pattern {
  category: ResearchCategory;
  re: RegExp;
}

const PATTERNS: readonly Pattern[] = [
  {
    category: "year",
    re: /(?:公元|西元)?\d{2,4}年(?:[初末]|间|代|前)?|(?!(?:这|那|当|今|明|去|来|每|同|次|前|后|几|数|某|本|上|下|一))[\u4e00-\u9fa5]{2}(?:元|[一二三四五六七八九十百千零〇]{1,4})年(?:[初末]|间|代|前)?/g
  },
  {
    category: "office",
    re: /(?:尚书|侍郎|知府|知县|将军|都督|提督|总监|经理|局长|科长|校长|院长|掌门|宗主|长老)/g
  },
  {
    category: "place",
    re: /[\u4e00-\u9fa5]{1,3}(?:省|市|县|镇|村|关|岛|国|州)/g
  },
  {
    category: "measure",
    re: /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百千万零〇两]+)\s*(?:公里|里|米|厘米|尺|寸|斤|公斤|两|钱|文|贯|大洋|元|块|时辰|刻|更)/g
  },
  { category: "work", re: /《[^》\n]{1,24}》/g },
  { category: "acronym", re: /\b[A-Z][A-Za-z0-9-]{2,}\b/g }
];

/** 地名 Regex 会从前一个虚词开始吞：只留末两字起头，免得把「了清河县」整个当地名。 */
function trimPlaceOrOffice(term: string, category: ResearchCategory): string {
  if (category !== "place") return term;
  if (term.length <= 3) return term;
  return term.slice(-3);
}

function contextOf(line: string, at: number): string {
  const start = Math.max(0, at - 12);
  const end = Math.min(line.length, at + 16);
  return `${start > 0 ? "…" : ""}${line.slice(start, end).trim()}${end < line.length ? "…" : ""}`;
}

export function extractResearchItems(content: string): ResearchItem[] {
  if (content.trim() === "") return [];
  const lines = content.split("\n");
  const map = new Map<string, ResearchItem>();
  lines.forEach((line, index) => {
    if (line.trim() === "") return;
    for (const { category, re } of PATTERNS) {
      re.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(line)) !== null) {
        const raw = match[0].trim();
        if (raw === "") continue;
        const term = trimPlaceOrOffice(raw, category);
        const key = `${category}\u0000${term}`;
        const existing = map.get(key);
        if (existing === undefined) {
          map.set(key, {
            category,
            term,
            count: 1,
            line: index + 1,
            context: contextOf(line, match.index)
          });
        } else {
          existing.count += 1;
        }
      }
    }
  });
  return [...map.values()].slice(0, MAX_RESEARCH_ITEMS);
}

export interface ChapterReview {
  report: ReviewReport;
  verdict: SlopVerdict;
  hits: readonly SlopHit[];
}

/** 审校读数：直接调既有 reviewReport 与 findAiSlop，不另造判据。 */
export function reviewChapter(content: string): ChapterReview {
  const hits = findAiSlop(content);
  return { report: reviewReport(content), verdict: slopVerdict(hits, content), hits };
}

export const NO_CHAPTER_FOR_REVIEW = "当前打开的不是章节正文——审校与考据只对章节生效。";

export function formatReviewPrompt(chapterTitle: string, review: ChapterReview): string {
  const title = chapterTitle.trim() === "" ? "当前章" : `《${chapterTitle.trim()}》`;
  const scores = review.report.scores
    .map((score) => `- ${score.label} ${score.score}：${score.hint}（${score.reading}）`)
    .join("\n");
  const hits = review.hits.slice(0, 20).map((hit) => {
    const strength = hit.strength === "strong" ? "强" : "弱";
    return `- 第 ${hit.line} 行「${hit.matched}」（${strength}）：${hit.why}`;
  });
  return [
    `【审校清单】${title}`,
    `本地读数：综合 ${review.report.overall}——${review.report.summary}`,
    scores === "" ? "（没有打分项）" : scores,
    `去 AI 味：${review.verdict.label}（强信号 ${review.verdict.strong} 条 / 共 ${review.verdict.hits} 条）`,
    hits.join("\n") === "" ? "词表没扫出套话。" : `最先要看的命中：\n${hits.join("\n")}`,
    "请对上面每一处逐条给出改法（第几行、原文改成什么、为什么）；本地读数只描述现象，不是质量判决。"
  ].join("\n\n");
}

export function formatResearchPrompt(
  chapterTitle: string,
  items: readonly ResearchItem[],
  extra = ""
): string {
  const title = chapterTitle.trim() === "" ? "当前章" : `《${chapterTitle.trim()}》`;
  const list =
    items.length === 0
      ? "（这一章没扫出像需要考据的专名或数字）"
      : items
          .map(
            (item) =>
              `- [${RESEARCH_CATEGORY_LABELS[item.category]}] ${item.term}（第 ${item.line} 行，×${item.count}）`
          )
          .join("\n");
  const extraText = extra.trim();
  return [
    `【考据清单】${title}`,
    "下面是从正文里扫出的线索，只表示「值得核一下」，不代表写错了：",
    list,
    ...(extraText === "" ? [] : [`补充要考的：${extraText}`]),
    "请逐条核对年代、官制、地理、度量与出处；查不到就明确标「存疑」，不要编来源。"
  ].join("\n\n");
}

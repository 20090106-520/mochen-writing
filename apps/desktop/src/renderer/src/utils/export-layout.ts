/**
 * 导出排版预览的纯判定（2026-12-01）。
 *
 * 导出的「成品长什么样」原先只能在导出之后打开文件才知道：标题层级、每章从哪一页起、
 * 目录里写着哪些条——这三件事全在文件里，用户却要在按「保存」之前就决定要不要导。
 * 这里把正文按卷/章摆成**纸张分页**的样子，导出前就能看见。
 *
 * 三条口径写在这儿，界面上不再另编一套说法：
 * ① **frontmatter 一律不摆**：它是文件头，不是成品正文。
 * ② **分页是估算**：按每页字数切，不模拟字体、行高、页边距（那是阅读器的事）。
 * ③ **卷标只用于分组**：实际导出的 HTML / EPUB 目前只写章标题，不写卷标题；
 *    预览把卷摆出来是为了让作者按卷读结构，界面必须如实说这一句。
 *
 * 纯函数：不读盘、不调模型、不碰全局状态。判定住这里，组件只负责画。
 */
import { proseCharCount, splitFrontmatter } from "@mochen/contracts";
import type { ExportableDoc } from "@mochen/fs-store/export-shared";
import {
  groupChaptersByVolume,
  type VolumeOutlineSource,
  type WritingChapter
} from "./writing-stats";

/** 一页按多少字估算。中文长篇一页约 800–1000 字，取中间值。 */
export const LAYOUT_CHARS_PER_PAGE = 900;
/** 目录每页最多多少条：再多就翻页，不把整本书的目录挤成一堵墙。 */
export const LAYOUT_TOC_ENTRIES_PER_PAGE = 32;

export type LayoutBlockKind = "heading" | "paragraph" | "quote" | "list" | "code" | "divider";

export interface LayoutBlock {
  kind: LayoutBlockKind;
  text: string;
  /** 仅标题块有；1 = 卷，2 = 章，3 = 章内小标题。 */
  level?: 1 | 2 | 3;
}

export interface LayoutTocEntry {
  title: string;
  /** 1 = 卷，2 = 章。 */
  level: 1 | 2;
  page: number;
}

export type LayoutPageKind = "cover" | "toc" | "content";

export interface LayoutPage {
  number: number;
  kind: LayoutPageKind;
  volumeTitle: string | null;
  chapterTitle: string | null;
  blocks: LayoutBlock[];
  /** 仅目录页有内容。 */
  toc: LayoutTocEntry[];
}

export interface ExportLayoutMeta {
  title: string;
  /** 扉页上的几行信息（当前阶段 / 权限档 / 阶段数）。空数组 = 只有书名。 */
  lines: readonly string[];
}

export interface ExportLayoutOptions {
  includeMeta: boolean;
  /** 每页字数，缺省 {@link LAYOUT_CHARS_PER_PAGE}。 */
  charsPerPage?: number;
}

export interface BuildExportLayoutInput {
  docs: readonly ExportableDoc[];
  /** 卷纲（标题与章标题），与字数面板同一份来源。没有就整本按章排。 */
  outlines?: readonly VolumeOutlineSource[];
  meta?: ExportLayoutMeta | null;
  options: ExportLayoutOptions;
}

export interface ExportLayout {
  pages: LayoutPage[];
  toc: LayoutTocEntry[];
  chapterCount: number;
  totalChars: number;
  charsPerPage: number;
  /** 没有可预览的章节时的一句中文；有内容就是空串。 */
  emptyNote: string;
}

function blockCost(block: LayoutBlock): number {
  return proseCharCount(block.text);
}

/** 一行是不是分隔线。与 markdown 的三种写法对齐（`---` / `***` / `___`）。 */
function isDividerLine(line: string): boolean {
  return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
}

/**
 * 正文 markdown → 排版块。只认「看得见的块」：标题、段落、引用、列表、代码、分隔线。
 * 行内记号（加粗、链接、行内代码）原样保留——预览要让人认出这是自己写的那一句，
 * 而不是先替它把记号洗掉。
 */
export function parseLayoutBlocks(content: string): LayoutBlock[] {
  const body = splitFrontmatter(content ?? "").body.replace(/\r\n?/g, "\n");
  const blocks: LayoutBlock[] = [];
  let paragraph: string[] = [];
  let code: string[] | null = null;

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };

  for (const line of body.split("\n")) {
    if (code !== null) {
      if (/^\s*```/.test(line)) {
        blocks.push({ kind: "code", text: code.join("\n") });
        code = null;
      } else {
        code.push(line);
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushParagraph();
      code = [];
      continue;
    }
    if (line.trim() === "") {
      flushParagraph();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (heading !== null) {
      flushParagraph();
      const hashes = heading[1] ?? "";
      const level = Math.min(3, hashes.length) as 1 | 2 | 3;
      blocks.push({ kind: "heading", text: heading[2] ?? "", level });
      continue;
    }
    if (isDividerLine(line)) {
      flushParagraph();
      blocks.push({ kind: "divider", text: "" });
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote !== null) {
      flushParagraph();
      blocks.push({ kind: "quote", text: quote[1] ?? "" });
      continue;
    }
    const list = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (list !== null) {
      flushParagraph();
      blocks.push({ kind: "list", text: list[1] ?? "" });
      continue;
    }
    paragraph.push(line);
  }
  if (code !== null) blocks.push({ kind: "code", text: code.join("\n") });
  flushParagraph();
  return blocks;
}

interface PreparedGroup {
  title: string;
  /** 这一组要不要摆卷标题：整本没有卷纲时整本书就是一组「未分卷」，不再摆一层假卷名。 */
  showVolumeHeading: boolean;
  chapters: { doc: ExportableDoc; blocks: LayoutBlock[] }[];
}

function prepareGroups(
  docs: readonly ExportableDoc[],
  outlines: readonly VolumeOutlineSource[]
): PreparedGroup[] {
  const chapters = docs.filter((doc) => doc.kind === "chapter");
  const docByPath = new Map(chapters.map((doc) => [doc.relPath, doc]));
  const stats: WritingChapter[] = chapters.map((doc) => ({
    relPath: doc.relPath,
    title: doc.title,
    chars: proseCharCount(splitFrontmatter(doc.content ?? "").body)
  }));
  const groups = groupChaptersByVolume(outlines, stats);
  return groups
    .map((group) => ({
      title: group.title,
      showVolumeHeading: outlines.length > 0,
      chapters: group.chapters
        .map((chapter) => docByPath.get(chapter.relPath))
        .filter((doc): doc is ExportableDoc => doc !== undefined)
        .map((doc) => ({ doc, blocks: parseLayoutBlocks(doc.content) }))
    }))
    .filter((group) => group.chapters.length > 0);
}

function metaLines(meta: ExportLayoutMeta): LayoutBlock[] {
  return meta.lines
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => ({ kind: "paragraph", text: line }));
}

/**
 * 组装排版预览。
 *
 * 分页规则只有四条，都是为了让人看得懂而不是为了模拟排版引擎：
 * - 一章从新页起；紧跟卷标题的第一章可以同页（否则卷标题那一页只剩一行）；
 * - 当前页放不下这一块就翻页；标题块提前一点翻，避免标题孤零零落在页脚；
 * - 目录页数先按条目数算好，正文页码从它后面起（这样目录里的页码是终值）；
 * - 扉页只在要元信息且真有章节时出现。
 */
export function buildExportLayout(input: BuildExportLayoutInput): ExportLayout {
  const charsPerPage = Math.max(
    200,
    Math.floor(input.options.charsPerPage ?? LAYOUT_CHARS_PER_PAGE)
  );
  const outlines = input.outlines ?? [];
  const groups = prepareGroups(input.docs, outlines);
  const chapterCount = groups.reduce((sum, group) => sum + group.chapters.length, 0);
  const totalChars = groups.reduce(
    (sum, group) =>
      sum +
      group.chapters.reduce(
        (inner, chapter) => inner + proseCharCount(splitFrontmatter(chapter.doc.content).body),
        0
      ),
    0
  );

  if (chapterCount === 0) {
    return {
      pages: [],
      toc: [],
      chapterCount: 0,
      totalChars: 0,
      charsPerPage,
      emptyNote: "没有可预览的章节——先勾选要导出的章节。"
    };
  }

  const tocEntryCount = groups.reduce(
    (sum, group) => sum + group.chapters.length + (group.showVolumeHeading ? 1 : 0),
    0
  );
  const coverPages = input.options.includeMeta && input.meta ? 1 : 0;
  const tocPages = Math.ceil(tocEntryCount / LAYOUT_TOC_ENTRIES_PER_PAGE);
  const contentStartPage = coverPages + tocPages + 1;

  const contentPages: LayoutPage[] = [];
  const toc: LayoutTocEntry[] = [];
  let current: LayoutPage | null = null;
  let used = 0;

  const pageNumberOfCurrent = (): number => contentStartPage + contentPages.length;

  const openPage = (volumeTitle: string | null, chapterTitle: string | null): void => {
    if (current !== null) contentPages.push(current);
    current = {
      number: 0,
      kind: "content",
      volumeTitle,
      chapterTitle,
      blocks: [],
      toc: []
    };
    used = 0;
  };

  const addBlock = (block: LayoutBlock): void => {
    if (current === null) return;
    const cost = blockCost(block);
    const ceiling = block.kind === "heading" ? charsPerPage * 0.82 : charsPerPage;
    if (current.blocks.length > 0 && used + cost > ceiling) {
      openPage(current.volumeTitle, current.chapterTitle);
      if (current === null) return;
    }
    current.blocks.push(block);
    used += cost;
  };

  for (const group of groups) {
    const volumeTitle = group.showVolumeHeading ? group.title : null;
    if (group.showVolumeHeading) {
      openPage(group.title, null);
      toc.push({ title: group.title, level: 1, page: pageNumberOfCurrent() });
      addBlock({ kind: "heading", text: group.title, level: 1 });
    }
    group.chapters.forEach((chapter, index) => {
      const firstAfterVolume = group.showVolumeHeading && index === 0;
      if (!firstAfterVolume) openPage(volumeTitle, chapter.doc.title);
      if (current === null) return;
      current.chapterTitle = chapter.doc.title;
      toc.push({ title: chapter.doc.title, level: 2, page: pageNumberOfCurrent() });
      addBlock({ kind: "heading", text: chapter.doc.title, level: 2 });
      for (const block of chapter.blocks) addBlock(block);
    });
  }
  if (current !== null) contentPages.push(current);

  contentPages.forEach((page, index) => {
    page.number = contentStartPage + index;
  });

  const cover: LayoutPage[] =
    input.options.includeMeta && input.meta
      ? [
          {
            number: 1,
            kind: "cover",
            volumeTitle: null,
            chapterTitle: null,
            blocks: [
              { kind: "heading", text: input.meta.title, level: 1 },
              ...metaLines(input.meta)
            ],
            toc: []
          }
        ]
      : [];

  const tocPageList: LayoutPage[] = [];
  for (let index = 0; index < toc.length; index += LAYOUT_TOC_ENTRIES_PER_PAGE) {
    tocPageList.push({
      number: coverPages + tocPageList.length + 1,
      kind: "toc",
      volumeTitle: null,
      chapterTitle: null,
      blocks: [],
      toc: toc.slice(index, index + LAYOUT_TOC_ENTRIES_PER_PAGE)
    });
  }

  return {
    pages: [...cover, ...tocPageList, ...contentPages],
    toc,
    chapterCount,
    totalChars,
    charsPerPage,
    emptyNote: ""
  };
}

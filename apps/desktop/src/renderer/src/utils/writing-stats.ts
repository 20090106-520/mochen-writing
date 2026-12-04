/**
 * 写作统计的纯判定（2026-12-01）：把「章」按「卷纲」归卷。
 *
 * 为什么需要单独一层：字数面板原来只有一张平铺的章节分布，一卷几十章时要靠标题前缀
 * 自己认卷。卷纲（`kind === "volume"`）里已经写好了每卷有哪几章，按它的次序归组，
 * 作者才看得到「这一卷写厚了、那一卷还空着」。判定不进 `.vue`：面板只负责读盘与展示。
 */
/** 字数面板喂进来的那一章（`DocRef.chars` 已算好，这里不再读正文）。 */
export interface WritingChapter {
  relPath: string;
  title: string;
  chars: number;
}

export interface VolumeOutlineSource {
  /** 卷纲文稿的 relPath（只用于分组键，不参与匹配）。 */
  relPath: string;
  title: string;
  /** 卷纲里列出的章标题（顺序即卷纲里的顺序）。 */
  chapterTitles: readonly string[];
}

export interface VolumeGroup {
  key: string;
  title: string;
  /** 没有卷纲可归的零散章节（卷纲存在，但这些章的标题对不上）。 */
  isUnassigned: boolean;
  chars: number;
  chapters: WritingChapter[];
}

function totalOf(chapters: readonly WritingChapter[]): number {
  return chapters.reduce((sum, chapter) => sum + (chapter.chars ?? 0), 0);
}

/**
 * 按卷纲把章节归组。
 *
 * 匹配规则只有一条：章标题**逐字相同**，且一章只能归进第一个认领它的卷
 * （同名章重复时不重复计数）。对不上的章进「未归卷」——不猜「大概率是这一卷的」，
 * 猜错会让两卷的字数一起说谎。没有任何卷纲时整本书就是一组「未分卷」。
 */
export function groupChaptersByVolume(
  outlines: readonly VolumeOutlineSource[],
  chapters: readonly WritingChapter[]
): VolumeGroup[] {
  if (outlines.length === 0) {
    return [
      {
        key: "all",
        title: "未分卷",
        isUnassigned: false,
        chars: totalOf(chapters),
        chapters: [...chapters]
      }
    ];
  }

  const assigned = new Set<number>();
  const groups: VolumeGroup[] = outlines.map((outline, index) => {
    const picked: WritingChapter[] = [];
    for (const title of outline.chapterTitles) {
      const at = chapters.findIndex(
        (chapter, chapterIndex) => !assigned.has(chapterIndex) && chapter.title === title
      );
      const chapter = at === -1 ? undefined : chapters[at];
      if (chapter === undefined) continue;
      assigned.add(at);
      picked.push(chapter);
    }
    return {
      key: `${index}:${outline.relPath}`,
      title: outline.title,
      isUnassigned: false,
      chars: totalOf(picked),
      chapters: picked
    };
  });

  const rest = chapters.filter((_, index) => !assigned.has(index));
  if (rest.length > 0) {
    groups.push({
      key: "unassigned",
      title: "未归卷",
      isUnassigned: true,
      chars: totalOf(rest),
      chapters: rest
    });
  }
  return groups;
}

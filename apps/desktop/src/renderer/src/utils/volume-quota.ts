/**
 * 卷目标与已写字数的对照（2026-12-01）。
 *
 * 本仓没有「章属于哪一卷」的字段（见 contracts/book.ts 的 BOOK_DIGEST_ARC 注释），
 * 所以这里**不猜**卷章关系：卷纲自己列了哪些章，就按**章标题**找到书内那一篇，
 * 把 `DocRef.chars`（扫描时算好的正文字数）加起来。
 * 卷纲里列了、书里还没建的章按 0 算；认不出来的小节（`isLoose`，多半是分组标题）不计。
 *
 * 【为什么按标题而不是 planDocRelPath(title)（2026-12-02）】
 * 文件可以被改名（`renameDocFile`），此时标题没变、路径变了；旧写法会算出一个盘上
 * 不存在的路径，于是页脚说「本卷已写 0 字」，而同一个面板的「按卷分布」按标题匹配
 * 却有字数——同一卷两个数。字数统计（`writing-stats`）本来就是按标题归卷，
 * 这里改成同一条口径，两处不再各说各话。同名章只认第一处，避免重复计数。
 */
import { parseVolumeOutline } from "@mochen/contracts";

export interface VolumeQuotaDoc {
  relPath: string;
  title: string;
  chars?: number;
}

export interface VolumeQuotaStats {
  /** 卷纲里认出来的章数（不含分组小节）。 */
  chapterCount: number;
  /** 其中在书内找得到、参与字数统计的章数。 */
  matchedCount: number;
  /** 这些章的正文总字数。 */
  chars: number;
}

export function volumeQuotaStats(
  outlineText: string,
  docs: readonly VolumeQuotaDoc[]
): VolumeQuotaStats {
  const remaining = [...docs];
  let chapterCount = 0;
  let matchedCount = 0;
  let chars = 0;
  for (const chapter of parseVolumeOutline(outlineText).chapters) {
    if (chapter.isLoose) continue;
    chapterCount += 1;
    const at = remaining.findIndex((doc) => doc.title === chapter.title);
    if (at === -1) continue;
    const [doc] = remaining.splice(at, 1);
    if (doc === undefined) continue;
    matchedCount += 1;
    const value = doc.chars ?? 0;
    if (Number.isFinite(value) && value > 0) chars += Math.floor(value);
  }
  return { chapterCount, matchedCount, chars };
}

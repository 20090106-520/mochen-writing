/**
 * 章节拆分 / 合并的落盘通路（2026-12-01 从 useBookStore 拆出：那一份已贴 800 行预算）。
 *
 * 拆出去的不只是行数：这两条动作都要「先读盘上此刻的正文 → 写一篇 → 再动另一篇」，
 * 与书稿树 / 伏笔台账 / 改稿历史没有交集，只碰草稿四格、标签、draftsByPath 与 docs 重扫。
 * 宿主以第一参递进来（写法同 book-doc-rename 的 DocRenameHost）。
 */
import type { DocRef } from "@mochen/contracts";
import {
  chapterFrontmatter,
  mergeChapterBodies,
  splitChapterText,
  unusedChapterPath
} from "../utils/chapter-ops";
import { failureReasonOf, type DocState } from "../utils/draft-flush";

/** 宿主（useBookStore）里被这一族读写的那几格与方法。 */
export interface ChapterOpsHost {
  notice: string;
  docs: DocRef[];
  docTabs: string[];
  activeDocTab: string | null;
  draft: string;
  savedFingerprint: string;
  dirty: boolean;
  conflict: { currentFingerprint: string } | null;
  draftsByPath: Record<string, DocState>;
  refOf(relPath: string): DocRef | null;
  saveActive(): Promise<unknown>;
  reloadActive(): Promise<void>;
  openDocTab(relPath: string): Promise<void>;
  refreshDocs(): Promise<void>;
}

/**
 * 拿到「盘上此刻」的正文与指纹。
 *
 * 当前标签正有没落盘的字时先走一次 saveActive（与手动保存同一条通路）；
 * 存不下去（冲突 / 盘拒绝）就停在这里说清楚，绝不拿旧盘内容去覆盖用户眼前的手改。
 */
async function chapterSourceFor(
  host: ChapterOpsHost,
  relPath: string
): Promise<{ content: string; fingerprint: string } | null> {
  if (host.activeDocTab === relPath && host.dirty) {
    await host.saveActive();
    if (host.dirty || host.conflict !== null) {
      host.notice = "这一章还有没存下的改动，先处理保存再拆分或合并。";
      return null;
    }
  }
  try {
    return await window.mochen.readDoc(relPath);
  } catch (error) {
    host.notice = `没能读到 ${relPath}：${failureReasonOf(error)}`;
    return null;
  }
}

/**
 * 从 `offset` 处把一章拆成两章。
 *
 * 顺序是「先建新章、写后半段，再截断原章」：任何一步失败都不会出现
 * 「原章被截短、后半段却丢了」这种不可逆的坏；最差情况是后半段多出一份可回收副本。
 */
export async function splitChapterAt(
  host: ChapterOpsHost,
  relPath: string,
  offset: number,
  nextTitle: string
): Promise<boolean> {
  const chapter = host.refOf(relPath);
  if (!chapter || chapter.kind !== "chapter") {
    host.notice = "只有章节可以拆分。";
    return false;
  }
  const title = nextTitle.trim();
  if (title === "") {
    host.notice = "给拆出来的新章起个名字。";
    return false;
  }
  const source = await chapterSourceFor(host, relPath);
  if (source === null) return false;
  const parts = splitChapterText(source.content, offset);
  if (parts === null) {
    host.notice = "这个位置拆不出两段正文，换个切点。";
    return false;
  }
  const target = unusedChapterPath(
    title,
    host.docs.map((doc) => doc.relPath)
  );
  if (target === null) {
    host.notice = "这个标题起不了文件名，换一个。";
    return false;
  }
  const created = await window.mochen.createDoc(target.relPath, target.title);
  if (!created.ok) {
    host.notice = created.message;
    return false;
  }
  const tailContent = `${chapterFrontmatter(target.title)}${parts.tail}`;
  const tailWrite = await window.mochen.writeDoc(target.relPath, tailContent, created.fingerprint);
  if (!tailWrite.ok) {
    host.notice =
      tailWrite.reason === "stale"
        ? "新建的那一章刚被别处改过，后半段没写进去。"
        : `新章建好了，但后半段没写进去：${tailWrite.message}`;
    await host.refreshDocs();
    return false;
  }
  const headWrite = await window.mochen.writeDoc(relPath, parts.head, source.fingerprint);
  if (!headWrite.ok) {
    host.notice =
      headWrite.reason === "stale"
        ? "原章刚被别处改过，没有截断；新章里已有后半段。"
        : `新章已生成，但原章没截断：${headWrite.message}`;
    await host.refreshDocs();
    return false;
  }
  if (host.activeDocTab === relPath) await host.reloadActive();
  await host.refreshDocs();
  host.notice = `已拆出「${target.title}」`;
  return true;
}

/**
 * 把下一章并进当前章：正文拼接后写回当前章，下一章移入回收站（可还原）。
 * 写回失败就到此为止——宁可不合，也不先把下一篇删掉。
 */
export async function mergeChapterWithNext(
  host: ChapterOpsHost,
  relPath: string
): Promise<boolean> {
  const chapters = host.docs.filter((doc) => doc.kind === "chapter");
  const index = chapters.findIndex((doc) => doc.relPath === relPath);
  if (index === -1) {
    host.notice = "只有章节可以合并。";
    return false;
  }
  const next = chapters[index + 1];
  if (next === undefined) {
    host.notice = "这是最后一章，后面没有可以并进来的章节。";
    return false;
  }
  const current = await chapterSourceFor(host, relPath);
  if (current === null) return false;
  const following = await chapterSourceFor(host, next.relPath);
  if (following === null) return false;
  const merged = mergeChapterBodies(current.content, following.content);
  const written = await window.mochen.writeDoc(relPath, merged, current.fingerprint);
  if (!written.ok) {
    host.notice =
      written.reason === "stale"
        ? "这一章刚被别处改过，没有合并。"
        : `合并没写成：${written.message}`;
    return false;
  }
  const trashed = await window.mochen.trashDoc(next.relPath);
  if (!trashed.ok) {
    host.notice = `正文已并进这一章，但「${next.title}」没移进回收站。`;
    await host.refreshDocs();
    return false;
  }
  // 无论前台还是后台，被并掉的下一章都不该再留标签或存档（2026-12-03）：
  // 只清「当前正开着它」那一格，后台开着的 next 会变成指向已删文件的死标签。
  host.docTabs = host.docTabs.filter((path) => path !== next.relPath);
  delete host.draftsByPath[next.relPath];
  if (host.activeDocTab === next.relPath) {
    // 前台恰是被并掉的章：先复位 live，再打开合并后的那一章——
    // 只置空 activeDocTab 会让用户停在一片空白上，正文明明已经并进前一章。
    host.activeDocTab = null;
    host.draft = "";
    host.savedFingerprint = "";
    host.dirty = false;
    host.conflict = null;
    await host.openDocTab(relPath);
  } else if (host.activeDocTab === relPath) {
    await host.reloadActive();
  }
  await host.refreshDocs();
  host.notice = `已把「${next.title}」并进「${chapters[index]?.title ?? relPath}」`;
  return true;
}

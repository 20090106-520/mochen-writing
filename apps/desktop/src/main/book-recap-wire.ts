import type { BookRecapPush } from "@mochen/contracts";
import type { BookService } from "./book-service.js";
import {
  createChapterRecap,
  createRecapQueue,
  type ChapterRecapDeps,
  type RecapBook
} from "./chapter-recap.js";

/**
 * 章末摘要（阶段 C3）的主进程装配（2026-12-18 自 index.ts 抽出）。
 *
 * 做两件事，缺一不可：
 * ① 写盘成功后排一次摘要（纯旁路；只有章节正文入队，别的 kind 在队列里按当前书筛掉）；
 * ② 摘要并进 book.json 之后，把这一格推给渲染层（`book:recap`）。
 *
 * 为什么非推不可：「本章参考 → 前情回顾」与「设置 → 记忆 → 各章前情摘要」读的都是
 * `book.meta.recaps`，而原先这份 meta 只随开书 / 重扫刷新——摘要回来时界面上仍是旧版。
 * 这里只在 `mergeRecaps` 真的落盘（返回书 id）后推；跨书丢弃返回 null，一个字都不推。
 */
export interface RecapWireDeps {
  settings: ChapterRecapDeps["settings"];
  fetchImpl: ChapterRecapDeps["fetchImpl"];
  /** 主进程 → 渲染层；装配点传 `win.webContents.send(IPC_CHANNELS.bookRecap, payload)`。 */
  notify: (payload: BookRecapPush) => void;
}

export function withRecapQueue(service: BookService, deps: RecapWireDeps): BookService {
  const recapQueue = createRecapQueue({
    book: service as RecapBook,
    recap: createChapterRecap({ settings: deps.settings, fetchImpl: deps.fetchImpl })
  });
  return {
    ...service,
    async writeDoc(relPath, content, expectedFingerprint) {
      const result = await service.writeDoc(relPath, content, expectedFingerprint);
      if (result.ok) recapQueue.queue([relPath]);
      return result;
    },
    async mergeRecaps(relPath, text) {
      const bookId = await service.mergeRecaps(relPath, text);
      if (typeof bookId === "string" && bookId !== "") {
        deps.notify({ bookId, relPath, recap: text });
      }
      return bookId;
    }
  };
}

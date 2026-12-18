import type { BookMeta, BookRecapPush } from "@mochen/contracts";

/**
 * 章末摘要推送的渲染层落地（2026-12-18）。
 *
 * 摘要由主进程后台生成并写进 `book.json` 的 `recaps`；这里只做一件事：把推来的那一格
 * 并进当前书的 `meta.recaps`，让「本章参考 → 前情回顾」与「设置 → 记忆 → 各章前情摘要」
 * 不必等下一次开书 / 重扫才看到新摘要。
 *
 * 纪律与主进程同一条：只认与当前书 `meta.id` 相同的推送——摘要生成要几十秒，期间换了书，
 * 上一本迟到的这一格直接丢，绝不写进新书的记忆里。
 */
export interface RecapSyncTarget {
  meta: BookMeta | null;
}

/** 只声明用到的那一个订阅面：store 传 `window.mochen`，测试传假身即可。 */
export interface RecapSyncApi {
  onBookRecap(listener: (payload: BookRecapPush) => void): () => void;
}

export function applyRecapPush(target: RecapSyncTarget, payload: BookRecapPush): boolean {
  const meta = target.meta;
  if (meta === null || meta.id !== payload.bookId) return false;
  if (payload.relPath.trim() === "" || payload.recap.trim() === "") return false;
  if (meta.recaps?.[payload.relPath] === payload.recap) return false;
  target.meta = { ...meta, recaps: { ...(meta.recaps ?? {}), [payload.relPath]: payload.recap } };
  return true;
}

export function installBookRecapListener(target: RecapSyncTarget, api: RecapSyncApi): () => void {
  return api.onBookRecap((payload) => {
    applyRecapPush(target, payload);
  });
}

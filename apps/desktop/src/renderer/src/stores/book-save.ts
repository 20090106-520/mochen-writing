/**
 * 保存当前文稿的落盘通路（2026-12-03 从 useBookStore 拆出：那一份已贴 800 行预算）。
 *
 * 搬出来只为一件事：await 之后**不能再读实时字段**。切章发生在写盘往返之间时，
 * 旧标签的结果若照旧 `Object.assign` 进 live 四格，就会把 A 的指纹写进 B 的草稿，
 * B 下次保存必然撞假 stale。所以这里进入时先捕获路径、正文与期望指纹，结果按
 * 「标签是否还是同一条」分流：活动标签写 live，非活动标签只写 draftsByPath。
 *
 * 手动保存另做单飞：在途时记下路径，这一单收尾后若那条标签仍脏，再补跑一次，
 * 避免连按 Ctrl+S 让第二单带着旧指纹并发出去。
 */
import type { DocWriteResult } from "@mochen/contracts";
import { failureReasonOf, saveOutcomeOf, type DocState } from "../utils/draft-flush";

/** 宿主（useBookStore）里被这条通路读写的那几格与方法。 */
export interface BookSaveHost {
  activeDocTab: string | null;
  saving: boolean;
  conflict: { currentFingerprint: string } | null;
  draft: string;
  savedFingerprint: string;
  dirty: boolean;
  draftsByPath: Record<string, DocState>;
  notice: string;
  stashActive(): void;
  scheduleAutoSave(): void;
}

/** 写盘真身由宿主递进来（模块级 writeDocTracked，不捕 this）。 */
export type SaveWriter = (
  relPath: string,
  content: string,
  expectedFingerprint: string
) => Promise<DocWriteResult>;

/** 在途期间被按下的手动保存：只记路径，收尾后按同一条标签补跑。 */
let pendingManualSavePath: string | null = null;

export async function saveActiveInto(
  host: BookSaveHost,
  write: SaveWriter,
  options: { auto?: boolean } = {}
): Promise<void> {
  const relPath = host.activeDocTab;
  if (!relPath) return;
  if (host.saving) {
    if (options.auto !== true) pendingManualSavePath = relPath;
    return;
  }
  if (options.auto === true && host.conflict !== null) return;
  host.saving = true;
  const submitted = host.draft;
  const expectedFingerprint = host.savedFingerprint;
  try {
    let result: DocWriteResult;
    try {
      result = await write(relPath, submitted, expectedFingerprint);
    } catch (error) {
      // IPC 抛错＝一个字都没落盘：理由上屏，指纹一步都不前进（前进就等于承认写成了）。
      // 只有这一条标签还在前台时才存 live——否则会把当前标签的正文当成它的存档。
      host.notice = `保存失败：${failureReasonOf(error)}`;
      if (host.activeDocTab === relPath) host.stashActive();
      return;
    }
    const active = host.activeDocTab === relPath;
    const stashed = host.draftsByPath[relPath];
    // dirty 判定只认同一条标签的正文：切走之后 live draft 已经属于别的标签。
    const liveDraft = active ? host.draft : (stashed?.draft ?? submitted);
    const outcome = saveOutcomeOf({
      result,
      submitted,
      liveDraft,
      auto: options.auto === true
    });
    host.notice = outcome.notice;
    if (active) {
      Object.assign(host, outcome.patch);
      host.stashActive();
    } else {
      const base: DocState = stashed ?? {
        draft: submitted,
        savedFingerprint: expectedFingerprint,
        dirty: true,
        conflict: null
      };
      host.draftsByPath[relPath] = { ...base, ...outcome.patch };
    }
    if (outcome.reschedule && host.activeDocTab === relPath) host.scheduleAutoSave();
  } finally {
    host.saving = false;
    const pending = pendingManualSavePath;
    pendingManualSavePath = null;
    if (pending !== null && host.activeDocTab === pending && host.dirty) {
      void saveActiveInto(host, write);
    }
  }
}

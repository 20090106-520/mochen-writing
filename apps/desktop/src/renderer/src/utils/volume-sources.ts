/**
 * 卷纲读取（2026-12-01）：导出排版预览要按卷分组，而卷纲是独立文稿、正文不在导出选择里。
 *
 * 单独住一个模块而不是塞进 ExportDialog：`.vue` 里那一次 `readDoc` 是正文加载的既有契约
 * （`publish-check-wiring.test.ts` 钉着「检查不许再发一轮读盘」），卷纲这一轮必须与它分开数。
 * 读不出来的卷纲不挡导出，只把篇数交回去让界面说一句——悄悄并进「未归卷」等于篡改结构。
 */
import { parseVolumeOutline, type DocRef } from "@mochen/contracts";
import type { VolumeOutlineSource } from "./writing-stats";

export interface LoadedVolumeSources {
  sources: VolumeOutlineSource[];
  failedCount: number;
}

export async function loadVolumeSources(docs: readonly DocRef[]): Promise<LoadedVolumeSources> {
  const volumes = docs.filter((doc) => doc.kind === "volume");
  if (volumes.length === 0) return { sources: [], failedCount: 0 };
  const results = await Promise.allSettled(
    volumes.map(async (doc): Promise<VolumeOutlineSource> => {
      const loaded = await window.mochen.readDoc(doc.relPath);
      return {
        relPath: doc.relPath,
        title: doc.title,
        chapterTitles: parseVolumeOutline(loaded.content).chapters.map((chapter) => chapter.title)
      };
    })
  );
  return {
    sources: results
      .filter(
        (result): result is PromiseFulfilledResult<VolumeOutlineSource> =>
          result.status === "fulfilled"
      )
      .map((result) => result.value),
    failedCount: results.filter((result) => result.status === "rejected").length
  };
}

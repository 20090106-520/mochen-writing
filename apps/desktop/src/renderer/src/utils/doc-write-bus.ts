import type { DocWriteResult } from "@mochen/contracts";

/**
 * 写盘的唯一出口与「写成了」的广播（2026-12-03）。
 *
 * 【为什么要有它】写作目标的字数以前只听 `book.saving` 的 false→true→false：
 * 手动保存与自动保存走那条，**关标签 / 退出兜底**走 `flushDocBeforeDrop` 却绕开了 `saving`，
 * 于是那一次真写进盘的字一个都没算进今日字数。给 `flushDocBeforeDrop` 再补一套保存机制
 * 就会变成两条落盘通路；正确做法是让**所有稿子写盘**都穿过同一个口子，成功之后广播一次。
 *
 * 只广播 `ok:true`：失败、冲突（stale）都没有新内容落到盘上，不该记成「今天写的」。
 * 结构改写（拆章 / 合章 / 改名 / 卷纲）不经过这里——它们不是「用户在这一篇上敲字」，
 * 目标统计不该把整章搬移算成当天的产出。
 */

export interface DocWrittenEvent {
  readonly relPath: string;
  /** 这次真正写出去的正文。 */
  readonly content: string;
  /** 写成功之后盘上的新指纹。 */
  readonly fingerprint: string;
}

type DocWrittenListener = (event: DocWrittenEvent) => void;

const listeners = new Set<DocWrittenListener>();

/** 订阅「某篇稿子真的写进盘了」。返回退订函数，装配层卸载时调用。 */
export function onDocWritten(listener: DocWrittenListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 稿子写盘：保存 / 关标签 / 退出兜底共用的唯一入口。 */
export async function writeDocTracked(
  relPath: string,
  content: string,
  expectedFingerprint: string
): Promise<DocWriteResult> {
  const result = await window.mochen.writeDoc(relPath, content, expectedFingerprint);
  if (result.ok) {
    const event: DocWrittenEvent = { relPath, content, fingerprint: result.fingerprint };
    // 复制一份再遍历：监听器里若顺手退订，不该改变这一轮的分发。
    for (const listener of [...listeners]) listener(event);
  }
  return result;
}

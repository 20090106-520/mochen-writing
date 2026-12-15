import { frequentPhrases } from "@mochen/contracts";
import type { AssembledContext } from "@mochen/agent-runtime";

/**
 * 反跨章自我复读（2026-12-05）——写前提醒。
 *
 * 短语统计住在 `@mochen/contracts` 的 repetition.ts：主进程写前提醒与渲染层写后扫描
 * 必须用同一份算法，否则作者看到的提醒和模型拿到的提醒会对不上。
 *
 * 【它补哪一层】现有动态段已经查：通用 AI 词、句首趋同、重复台词、章尾套路——
 * 但没有查「这本书自己反复用的四到六字说法」。模板感有很大一部分不是抄别人，
 * 是作者/模型自己把一个意象、一个动作短语用到包浆；跨章统计能把它点出来。
 *
 * 【为什么只提醒、不判退】短语重复常常是有意为之（口癖、仪式动作、回环结构）。
 * 这里只报「近几章反复出现」，让模型自己决定换不换；进闸会把它变成禁词表，反而伤文风。
 */
export function selfRepeatSentence(assembled: AssembledContext): string {
  const chapters = assembled.items
    .filter((item) => item.kind === "chapter" && !item.active)
    .map((item) => item.text);
  const phrases = frequentPhrases(chapters);
  if (phrases.length < 2) return "";
  const list = phrases
    .map((phrase) => `「${phrase.text}」（${phrase.count} 次 / ${phrase.chapters} 章）`)
    .join("、");
  return (
    `本书近几章反复出现的说法（跨章统计）：${list}。` +
    "写这一章时换一种说法；这不是禁词，是提醒——有意重复的口癖与回环可以保留。"
  );
}

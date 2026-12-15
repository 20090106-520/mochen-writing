import { computed, ref } from "vue";
import { defineStore } from "pinia";
import {
  STYLE_SAMPLE_MAX_CHARS,
  STYLE_SAMPLES_LIMIT,
  normalizeStyleSamples,
  styleSampleKindOf,
  type StyleSample
} from "@mochen/contracts";
import { useBookFileData } from "../composables/useBookFileData";
import { useBookStore } from "./useBookStore";

/**
 * 作者范文库（2026-12-05）。
 *
 * 落盘走 `useBookFileData` 那条与笔记 / 故事圣经同一套的通路：按书隔离、读不懂不许盖、
 * 写失败说人话。这里只管「收哪一段、去重、上限、删哪一段」。
 *
 * 与自动样本的分工见 contracts/style-samples.ts：自动样本取常态，这里只收作者点过头的段落。
 */
export const useStyleSamplesStore = defineStore("styleSamples", () => {
  const samples = ref<StyleSample[]>([]);
  const { saveError, flush } = useBookFileData<StyleSample[]>({
    key: "style-samples",
    data: samples,
    empty: () => [],
    // 认得出「数组」或「{ samples: [] }」才算读懂了；其余形状返回 null，通路会停止写入，
    // 免得拿一个空库盖掉盘上读不懂但可能还有内容的那份。
    normalize: (parsed) => {
      if (Array.isArray(parsed)) return normalizeStyleSamples(parsed);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        Array.isArray((parsed as { samples?: unknown }).samples)
      ) {
        return normalizeStyleSamples(parsed);
      }
      return null;
    }
  });

  const book = useBookStore();
  /** 面板展示用：新建的在前。 */
  const newestFirst = computed(() =>
    [...samples.value].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );
  const count = computed(() => samples.value.length);
  const error = computed(() => saveError.value);

  function nextId(): string {
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /** 存一段范文；返回一句给用户看的结果，不抛错。 */
  async function add(
    text: string,
    sourceRelPath: string
  ): Promise<{ ok: boolean; message: string }> {
    const trimmed = text.trim();
    if (trimmed.length < 2) return { ok: false, message: "选段太短，先划一整句。" };
    if (trimmed.length > STYLE_SAMPLE_MAX_CHARS) {
      return { ok: false, message: `单段范文最多 ${STYLE_SAMPLE_MAX_CHARS} 字，分两段来。` };
    }
    if (book.rootPath === null) return { ok: false, message: "还没打开作品，范文没地方存。" };
    if (samples.value.some((sample) => sample.text.trim() === trimmed)) {
      return { ok: false, message: "这一段已经在范文库里了。" };
    }
    if (samples.value.length >= STYLE_SAMPLES_LIMIT) {
      return { ok: false, message: `范文库最多 ${STYLE_SAMPLES_LIMIT} 段，先删两段再加。` };
    }
    const sample: StyleSample = {
      id: nextId(),
      kind: styleSampleKindOf(trimmed),
      text: trimmed,
      sourceRelPath,
      createdAt: new Date().toISOString()
    };
    samples.value = [...samples.value, sample];
    const saved = await flush();
    if (!saved) {
      samples.value = samples.value.filter((item) => item.id !== sample.id);
      return { ok: false, message: saveError.value || "范文没存进这本书，稍后再试。" };
    }
    return {
      ok: true,
      message: `已加入范文库（${sample.kind === "dialogue" ? "对话" : "叙述"}）。`
    };
  }

  /** 删一段；写盘失败就把它放回去，不假装删掉了。 */
  async function remove(id: string): Promise<{ ok: boolean; message: string }> {
    const index = samples.value.findIndex((sample) => sample.id === id);
    if (index < 0) return { ok: false, message: "这一段已经不在范文库里了。" };
    const backup = samples.value[index]!;
    samples.value = samples.value.filter((sample) => sample.id !== id);
    const saved = await flush();
    if (!saved) {
      samples.value = [...samples.value.slice(0, index), backup, ...samples.value.slice(index)];
      return { ok: false, message: saveError.value || "没删掉：写盘失败，范文已放回原处。" };
    }
    return { ok: true, message: "已删除。" };
  }

  return { samples, newestFirst, count, error, add, remove };
});

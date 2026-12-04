<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import {
  BOOK_DIGEST_CAST_MAX_CHARS,
  BOOK_DIGEST_SUMMARY_MAX_CHARS,
  sortDocs
} from "@mochen/contracts";
import { useBookStore } from "../stores/useBookStore";
import { useSettingsDraftStore } from "../stores/useSettingsDraftStore";

const book = useBookStore();
/** 会话草稿：切分类时面板会被卸载，草稿让「改到一半」的那两格活到回来（见 store 顶部）。 */
const draftStore = useSettingsDraftStore();

const summary = ref("");
const cast = ref("");
const saving = ref(false);
/** 挂载时盘上那一份：既是草稿「认不认」的基准，也是脏判定的另一头。 */
const baseSummary = ref("");
const baseCast = ref("");
/** 这一次是从草稿恢复的（模板要说一句，别让用户以为盘上已经存了）。 */
const restoredFromDraft = ref(false);

function digestText(): { summary: string; cast: string } {
  const digest = book.meta?.digest;
  return { summary: digest?.summary ?? "", cast: digest?.cast ?? "" };
}

const dirty = computed(
  () =>
    summary.value.trim() !== (book.meta?.digest?.summary ?? "") ||
    cast.value.trim() !== (book.meta?.digest?.cast ?? "")
);

/**
 * 灌值：先认草稿，再认盘上。
 * 草稿只在这段时间摘要没被后台重写过时才认（盘上仍是离开时那一份）；
 * 对不上就以盘上为准、旧草稿作废——否则恢复草稿等于把新生成的摘要悄悄盖掉。
 */
onMounted(() => {
  const current = digestText();
  const saved = draftStore.digest;
  const sameBase =
    saved !== null && saved.baseSummary === current.summary && saved.baseCast === current.cast;
  if (saved !== null && sameBase) {
    summary.value = saved.summary;
    cast.value = saved.cast;
    restoredFromDraft.value = true;
  } else {
    if (saved !== null) draftStore.clearDigest();
    summary.value = current.summary;
    cast.value = current.cast;
  }
  baseSummary.value = current.summary;
  baseCast.value = current.cast;
});

/**
 * 面板开着时后台把摘要重写了（章末自动生成）。没动过的格跟着刷新；
 * 动过的保留用户的字，只把新值换成脏判定与草稿的基准——不替用户丢掉正在改的内容。
 */
watch(
  () => book.meta?.digest,
  (digest) => {
    const nextSummary = digest?.summary ?? "";
    const nextCast = digest?.cast ?? "";
    if (!dirty.value) {
      summary.value = nextSummary;
      cast.value = nextCast;
    }
    baseSummary.value = nextSummary;
    baseCast.value = nextCast;
    // 用户正改着时盘上被改：把草稿的基准一起换成新值。否则切页回来会按旧基准
    // 判成「对不上」而丢掉草稿——那正是这条 watcher 要防的「替用户丢掉正在改的内容」。
    if (dirty.value) {
      draftStore.setDigest({
        summary: summary.value,
        cast: cast.value,
        baseSummary: nextSummary,
        baseCast: nextCast
      });
    } else {
      draftStore.clearDigest();
    }
  }
);

/** 每一次键入都把草稿写进会话 store：切到别的分类再回来还能接着改。 */
watch([summary, cast], () => {
  if (!dirty.value) {
    draftStore.clearDigest();
    // 改回原样 = 没有未保存的东西了，那句「上次没存」也不该再挂着。
    restoredFromDraft.value = false;
    return;
  }
  draftStore.setDigest({
    summary: summary.value,
    cast: cast.value,
    baseSummary: baseSummary.value,
    baseCast: baseCast.value
  });
});

async function save(): Promise<void> {
  if (!dirty.value || saving.value) return;
  const nextSummary = summary.value.trim();
  const nextCast = cast.value.trim();
  const previous = book.meta?.digest;
  // 两格都清空 = 用户想删掉这段记忆；传 undefined 才能让 JSON 里这一格真的消失。
  // 有一段时带上 manual：这是「手动接管」的开关，后台队列见到它就不再改写这两格。
  // 顺着带上 arc——手改的是摘要与人物，不该把本段摘要一起抹掉。
  const digest =
    nextSummary === "" && nextCast === ""
      ? undefined
      : {
          summary: nextSummary,
          cast: nextCast,
          manual: true,
          ...(previous?.arc === undefined ? {} : { arc: previous.arc })
        };
  saving.value = true;
  const ok = await book.persistMeta({ digest }, "记忆没有保存");
  saving.value = false;
  if (ok) {
    book.notice = "AI 记忆已保存。";
    // 存上了：草稿使命结束，基准换成刚落盘的值（免得回来时按旧基准把它判成「可恢复」）。
    draftStore.clearDigest();
    restoredFromDraft.value = false;
    baseSummary.value = nextSummary;
    baseCast.value = nextCast;
  }
}

/**
 * 手动接管：用户存过之后，章末自动摘要会跳过这两格（判据在 chapter-recap / book-service 两处）。
 * 「交回自动更新」只是把标记去掉，内容原样留着，下一章写完继续自动滚动。
 */
const manual = computed(() => book.meta?.digest?.manual === true);

async function resumeAuto(): Promise<void> {
  if (saving.value) return;
  const current = book.meta?.digest;
  if (current === null || current === undefined) return;
  saving.value = true;
  // 这里刻意不写 manual:false，而是整格不带——JSON 里少一个键，读的人不用猜 false 算不算接管。
  const digest = {
    summary: current.summary,
    cast: current.cast,
    ...(current.arc === undefined ? {} : { arc: current.arc })
  };
  const ok = await book.persistMeta({ digest }, "没能交回自动更新");
  saving.value = false;
  if (ok) {
    book.notice = "记忆已交回自动更新：下一章写完会继续滚动。";
    baseSummary.value = current.summary;
    baseCast.value = current.cast;
  }
}

/**
 * 各章前情摘要（只读）。顺序跟章节次序走；盘上还有摘要、正文却被删掉的，
 * 排在最后并把 relPath 亮出来——不凭空隐藏一条已经有内容的事实。
 */
const recapRows = computed(() => {
  const recaps = book.meta?.recaps ?? {};
  const ordered = sortDocs(book.docs, book.meta?.chapterOrder ?? []).map((doc) => doc.relPath);
  const known = new Set(ordered);
  const orphans = Object.keys(recaps)
    .filter((rel) => !known.has(rel))
    .sort((a, b) => a.localeCompare(b, "zh-CN"));
  return [...ordered, ...orphans]
    .filter((rel) => (recaps[rel] ?? "") !== "")
    .map((rel) => ({
      rel,
      title: book.docs.find((doc) => doc.relPath === rel)?.title ?? rel,
      text: recaps[rel] ?? ""
    }));
});
</script>

<template>
  <div class="memory-panel">
    <section class="settings-group">
      <h2 class="settings-group-title">全书摘要</h2>
      <p class="settings-group-note">
        每写完一章，系统会自动更新这段记忆，并在下一轮对话里交给模型。你可以随时改。
      </p>
      <!-- 从草稿恢复时说一句实话：盘上还没有这两笔，别让用户以为已经存了。 -->
      <p v-if="restoredFromDraft" class="settings-group-note" role="status">
        上次离开前没保存的修改还在这儿；确认无误后点「保存记忆」落盘。
      </p>
      <!-- 手动接管要有一句明说：否则用户不知道为什么下一章写完这段字没再变。 -->
      <div v-if="manual" class="memory-manual" role="status">
        <span>这段记忆已由你手动接管，章末自动摘要不会覆盖它。</span>
        <button class="memory-resume" type="button" :disabled="saving" @click="resumeAuto">
          交回自动更新
        </button>
      </div>
      <div class="settings-card memory-card">
        <label class="memory-field">
          <span class="memory-label">一句话摘要</span>
          <textarea
            v-model="summary"
            class="memory-input"
            rows="2"
            :maxlength="BOOK_DIGEST_SUMMARY_MAX_CHARS"
            placeholder="故事讲到哪儿了？例如：主角逃出北境，正在寻找第三块残碑。"
          ></textarea>
          <span class="memory-count">
            {{ summary.length }} / {{ BOOK_DIGEST_SUMMARY_MAX_CHARS }}
          </span>
        </label>

        <label class="memory-field">
          <span class="memory-label">人物状态</span>
          <textarea
            v-model="cast"
            class="memory-input"
            rows="6"
            :maxlength="BOOK_DIGEST_CAST_MAX_CHARS"
            placeholder="一行一人。例如：沈青崖——左臂受伤，已到云州。"
          ></textarea>
          <span class="memory-count"> {{ cast.length }} / {{ BOOK_DIGEST_CAST_MAX_CHARS }} </span>
        </label>

        <div class="memory-actions">
          <button
            class="memory-save"
            type="button"
            :disabled="!dirty || saving || book.metaSaving"
            @click="save"
          >
            {{ saving ? "保存中…" : "保存记忆" }}
          </button>
          <span v-if="!book.meta" class="memory-empty">还没有打开作品。</span>
        </div>
      </div>
    </section>

    <section class="settings-group">
      <h2 class="settings-group-title">各章前情摘要</h2>
      <p class="settings-group-note">
        每章写完自动生成，只读。改了正文后，下一轮生成的摘要会自然替换旧的。
      </p>
      <div v-if="recapRows.length === 0" class="settings-card memory-empty-card">
        还没有前情摘要——写完一章后会自动生成。
      </div>
      <div v-else class="settings-card memory-recap-list">
        <article v-for="row in recapRows" :key="row.rel" class="memory-recap">
          <h3 class="memory-recap-title">{{ row.title }}</h3>
          <p class="memory-recap-text">{{ row.text }}</p>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.memory-panel {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.memory-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px 18px;
}

.memory-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  position: relative;
}

.memory-label {
  font-size: 0.928571rem;
  color: var(--text-soft);
}

.memory-input {
  width: 100%;
  resize: vertical;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: var(--editor);
  color: var(--text);
  font: inherit;
  font-size: var(--control-font-md);
  line-height: 1.7;
  transition: border-color var(--dur-fast) var(--ease-out-soft);
}

.memory-input:hover {
  border-color: var(--line);
}

.memory-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}

.memory-count {
  align-self: flex-end;
  font-size: 0.857143rem;
  color: var(--text-faint);
}

.memory-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.memory-save {
  padding: 6px 16px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-control);
  background: var(--accent);
  color: #fff;
  cursor: pointer;
}

.memory-save:disabled {
  opacity: 0.45;
  cursor: default;
}

.memory-empty {
  font-size: var(--control-font-lg);
  line-height: var(--leading-body);
  color: var(--text-faint);
}

.memory-manual {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-control);
  background: var(--accent-soft);
  color: var(--text-soft);
  font-size: var(--control-font-md);
  line-height: var(--leading-body);
}

.memory-resume {
  flex: none;
  padding: 4px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-card);
  color: var(--text);
  cursor: pointer;
}

.memory-resume:disabled {
  opacity: 0.45;
  cursor: default;
}

.memory-empty-card {
  padding: 16px 18px;
  font-size: var(--control-font-lg);
  line-height: var(--leading-body);
  color: var(--text-faint);
}

.memory-recap-list {
  display: flex;
  flex-direction: column;
}

.memory-recap {
  padding: 12px 18px;
  border-bottom: 1px solid var(--line-soft);
}

.memory-recap:last-child {
  border-bottom: none;
}

.memory-recap-title {
  margin: 0 0 4px;
  font-size: 0.928571rem;
  font-weight: 600;
}

.memory-recap-text {
  margin: 0;
  font-size: 0.928571rem;
  line-height: 1.7;
  color: var(--text-soft);
  white-space: pre-wrap;
}
</style>

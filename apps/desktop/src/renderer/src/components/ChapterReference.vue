<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { overlappingPhrases, type RepeatedPhrase } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import SubmissionChecklist from "./SubmissionChecklist.vue";
import { useBookStore } from "../stores/useBookStore";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { useSubmissionChecklistStore } from "../stores/useSubmissionChecklistStore";
import { voiceBriefs } from "../utils/voice-brief";
import {
  ambiguousOutlineText,
  briefFields,
  briefForeshadows,
  chapterTail,
  EMPTY_FIELDS_TEXT,
  FIRST_CHAPTER_NO_RECAP_TEXT,
  FORESHADOW_LOADING_TEXT,
  foreshadowTag,
  lookupChapterOutline,
  mentionedCharacters,
  NO_CHARACTER_CARDS_TEXT,
  NO_DOC_TEXT,
  NO_FORESHADOWS_TEXT,
  NO_NAMED_CHARACTERS_TEXT,
  NO_OUTLINE_FOR_CAST_TEXT,
  NO_PENDING_FORESHADOWS_TEXT,
  NO_PREVIOUS_CHAPTER_TEXT,
  NO_PRIOR_RECAP_TEXT,
  noOutlineText,
  notChapterText,
  OUTLINE_LOADING_TEXT,
  outlineText,
  previousChapterDocs,
  PRIOR_RECAP_NOTE,
  priorChapterRecaps,
  TAIL_EMPTY_TEXT,
  TAIL_LOADING_TEXT,
  TAIL_UNREADABLE_TEXT,
  type ChapterTailStatus,
  type OutlineLookup
} from "../utils/chapter-reference";

/**
 * 本章参考（2026-11-09 W-03）：右栏常驻的一条只读参考带，位置在视图切换条与正文之间。
 *
 * 它不做任何写入：章纲与人物只走 `book.docs` + `readDoc`，伏笔只读既有 store 台账。
 * 「本章」永远指 `activeDocTab` 指的那一篇；没打开文稿或打开的不是章节时，
 * 如实显示空态，绝不拿上一章的数据顶着。
 */

const book = useBookStore();
const bible = useStoryBibleStore();
const checklist = useSubmissionChecklistStore();
const checkAnchor = ref<HTMLElement>();
/**
 * 默认收起（2026-11-27 整体 UI 收口）：这一条原先一进来就摊开四块正文，
 * 右栏 530px 里正文要等它让出 ~170px 才露头；写作时它是「随手可查」的参考，
 * 不是必须先读的正文。收起后只留一行「本章参考 / 体检」，点开仍看到同一份数据。
 */
const collapsed = ref(true);
const lookup = ref<OutlineLookup>({ kind: "none" });
const searching = ref(false);
/** 换章 / 换书时的竞态闸门：只有最后一次发起的读取能落地。 */
let reloadToken = 0;

const visible = computed(() => book.meta !== null && book.rightPaneMode === "manuscript");

/** 离开文稿态就把体检浮层收掉，免得它跟着飘到别的视图上。 */
watch(visible, (on) => {
  if (!on) checklist.close();
});

const activeDoc = computed(() => {
  const relPath = book.activeDocTab;
  if (relPath === null) return null;
  return book.docs.find((doc) => doc.relPath === relPath) ?? null;
});

/** 只有章节正文才谈得上「本章」；其它文稿一律走 notChapterText。 */
const chapterDoc = computed(() => (activeDoc.value?.kind === "chapter" ? activeDoc.value : null));
const chapterTitle = computed(() => chapterDoc.value?.title ?? "");
const activeRelPath = computed(() => chapterDoc.value?.relPath ?? "");

const docsSignature = computed(() =>
  book.docs.map((doc) => `${doc.relPath}\u0000${doc.title}\u0000${doc.kind}`).join("\u0001")
);

const characterCards = computed(() => book.docs.filter((doc) => doc.kind === "character"));

const summaryFields = computed(() => {
  const value = lookup.value;
  return value.kind === "ok" ? briefFields(value.match.chapter) : [];
});

const namedCharacters = computed(() => {
  const value = lookup.value;
  if (value.kind !== "ok") return [];
  return mentionedCharacters(characterCards.value, outlineText(value.match.chapter));
});

/** 人物嗓音（W-09）：只摘本章提到、又在设定里写了嗓音三格的人物；空数组就不占版面。 */
const voices = computed(() => {
  const value = lookup.value;
  if (value.kind !== "ok") return [];
  return voiceBriefs(bible.activeEntries, outlineText(value.match.chapter));
});

const foreshadow = computed(() => briefForeshadows(book.foreshadowRows, activeRelPath.value));

/**
 * 前情回顾（2026-12-18）：最近 5 章已生成的章末摘要。
 * 数据就是装配层读的同一份 `book.meta.recaps`；后台摘要落盘后由主进程推送并进 meta，这里跟着响应。
 */
const priorRecaps = computed(() =>
  priorChapterRecaps(book.docs, activeRelPath.value, book.meta?.recaps)
);
const hasPriorChapter = computed(
  () => previousChapterDocs(book.docs, activeRelPath.value, 1).length > 0
);

const foreshadowError = computed(() =>
  book.foreshadowRows.length === 0 && book.notice.includes("伏笔台账没读回来") ? book.notice : ""
);

/**
 * 写后跨章复读（2026-12-05）。
 *
 * 写前提醒已经在系统提示里；这里补的是「写完在界面上看得见」：把当前章与最近四章对比，
 * 只报当前章也用到、且前文也出现过的四到六字说法。与提示词共用 contracts/repetition.ts
 * 的同一份统计，不另立口径。
 *
 * 【读盘范围】只读当前章 + 最近四章，最多五篇；面板收起时不扫，展开或保存完成才扫。
 * 读不到就保持空态——参考带是锦上添花，不弹错、不拦写作。
 */
interface RepeatScan {
  status: "idle" | "loading" | "ok" | "none";
  phrases: RepeatedPhrase[];
}
const repeatScan = ref<RepeatScan>({ status: "idle", phrases: [] });
let repeatToken = 0;

async function reloadRepeat(): Promise<void> {
  const token = ++repeatToken;
  const relPath = activeRelPath.value;
  if (relPath === "") {
    repeatScan.value = { status: "idle", phrases: [] };
    return;
  }
  const previous = previousChapterDocs(book.docs, relPath, 4);
  if (previous.length === 0) {
    repeatScan.value = { status: "none", phrases: [] };
    return;
  }
  repeatScan.value = { status: "loading", phrases: [] };
  const [current, ...older] = await Promise.all([
    window.mochen.readDoc(relPath).catch(() => null),
    ...previous.map((doc) => window.mochen.readDoc(doc.relPath).catch(() => null))
  ]);
  if (token !== repeatToken) return;
  if (current === null) {
    repeatScan.value = { status: "none", phrases: [] };
    return;
  }
  // `readDoc` 回的是 { relPath, content, fingerprint } 一整份回执，不是正文本身
  // （2026-12-14 修：这里原先把整个回执当字符串递进 overlappingPhrases，
  //  它只会从对象上读不到字，复读面板于是永远「没有共用说法」）。
  const phrases = overlappingPhrases(
    current.content,
    older.filter((one) => one !== null).map((one) => one.content)
  );
  repeatScan.value =
    phrases.length > 0 ? { status: "ok", phrases } : { status: "none", phrases: [] };
}

/**
 * 上一章收尾（2026-12-14）：只读紧邻的上一章，摘最后三句。
 *
 * 与「跨章复读」同一次展开/保存时机刷新，但**各带一条令牌**：两份读取互不覆盖，
 * 一条失败也不许把另一条的结果顶掉。读不到就照实说，不用空字符串假装「没有上文」。
 */
const tail = ref<{ status: ChapterTailStatus; text: string }>({ status: "idle", text: "" });
let tailToken = 0;

async function reloadTail(): Promise<void> {
  const token = ++tailToken;
  const relPath = activeRelPath.value;
  if (relPath === "") {
    tail.value = { status: "idle", text: "" };
    return;
  }
  const [previous] = previousChapterDocs(book.docs, relPath, 1);
  if (previous === undefined) {
    tail.value = { status: "none", text: "" };
    return;
  }
  tail.value = { status: "loading", text: "" };
  const raw = await window.mochen.readDoc(previous.relPath).catch(() => null);
  if (token !== tailToken) return;
  if (raw === null) {
    tail.value = { status: "unreadable", text: "" };
    return;
  }
  // 与跨章复读同一件事：回执里取的才是正文；摘录用 `content`，不把整份回执当字。
  const text = chapterTail(raw.content);
  tail.value = text === "" ? { status: "empty", text: "" } : { status: "ok", text };
}

watch(
  [activeRelPath, docsSignature, collapsed],
  () => {
    if (visible.value && !collapsed.value) {
      void reloadRepeat();
      void reloadTail();
    }
  },
  { immediate: true }
);
// 保存完成后再扫一次：写作时盘上正文还是上一版，扫太早只会报旧的。
watch(
  () => book.saving,
  (saving, wasSaving) => {
    if (wasSaving && !saving && visible.value && !collapsed.value) {
      void reloadRepeat();
      void reloadTail();
    }
  }
);

/** 章纲读取：标题变了就先清空，避免把上一章的摘要留在新标题底下。 */
async function reloadOutline(): Promise<void> {
  const token = ++reloadToken;
  const title = chapterTitle.value;
  lookup.value = { kind: "none" };
  if (title === "") {
    searching.value = false;
    return;
  }
  searching.value = true;
  const next = await lookupChapterOutline(book.docs, title, (relPath) =>
    window.mochen.readDoc(relPath)
  );
  if (token !== reloadToken) return;
  lookup.value = next;
  searching.value = false;
}

watch([docsSignature, chapterTitle], () => void reloadOutline(), { immediate: true });

/**
 * 伏笔台账走既有 store 通道；只在「这本书还没读过 / 文稿清单变了」时读一次。
 * store 自己带在途标志，两边同时打开也不会并发读。
 */
watch(
  [() => book.meta?.id ?? "", docsSignature],
  () => {
    if (book.docs.length === 0 || book.foreshadowsBusy) return;
    void book.loadForeshadows();
  },
  { immediate: true }
);

const sourceLabel = computed(() => {
  const value = lookup.value;
  if (value.kind !== "ok") return "";
  return `取自《${value.match.sourceTitle}》第 ${value.match.chapter.order} 章`;
});
</script>

<template>
  <section v-if="visible" class="chapter-brief" aria-label="本章参考">
    <div class="chapter-brief-head">
      <button
        class="chapter-brief-toggle"
        type="button"
        :aria-expanded="!collapsed"
        @click="collapsed = !collapsed"
      >
        <AppIcon
          class="chapter-brief-chevron"
          :class="{ 'is-collapsed': collapsed }"
          name="chevron"
          :size="11"
        />
        <strong>本章参考</strong>
        <span v-if="chapterTitle" class="chapter-brief-who">《{{ chapterTitle }}》</span>
      </button>
      <button
        ref="checkAnchor"
        class="chapter-brief-check"
        type="button"
        aria-label="交稿体检"
        title="交稿体检：汇总本章既有检查里还没收拾的条目"
        @click="checklist.toggle()"
      >
        <AppIcon name="check" :size="10" />
        体检
      </button>
    </div>

    <div v-if="!collapsed" class="chapter-brief-body">
      <p v-if="activeDoc === null" class="chapter-brief-empty">{{ NO_DOC_TEXT }}</p>
      <p v-else-if="chapterDoc === null" class="chapter-brief-empty">
        {{ notChapterText(activeDoc?.title ?? "") }}
      </p>

      <template v-else>
        <div class="chapter-brief-block">
          <p class="chapter-brief-label">上一章收尾</p>
          <p v-if="tail.status === 'loading'" class="chapter-brief-empty">
            {{ TAIL_LOADING_TEXT }}
          </p>
          <p v-else-if="tail.status === 'none'" class="chapter-brief-empty">
            {{ NO_PREVIOUS_CHAPTER_TEXT }}
          </p>
          <p v-else-if="tail.status === 'unreadable'" class="chapter-brief-empty">
            {{ TAIL_UNREADABLE_TEXT }}
          </p>
          <p v-else-if="tail.status === 'empty'" class="chapter-brief-empty">
            {{ TAIL_EMPTY_TEXT }}
          </p>
          <p v-else-if="tail.status === 'ok'" class="chapter-brief-tail">{{ tail.text }}</p>
        </div>

        <div class="chapter-brief-block">
          <p class="chapter-brief-label">前情回顾</p>
          <p v-if="!hasPriorChapter" class="chapter-brief-empty">
            {{ FIRST_CHAPTER_NO_RECAP_TEXT }}
          </p>
          <p v-else-if="priorRecaps.length === 0" class="chapter-brief-empty">
            {{ NO_PRIOR_RECAP_TEXT }}
          </p>
          <template v-else>
            <ul class="chapter-brief-recaps">
              <li v-for="item in priorRecaps" :key="item.relPath" class="chapter-brief-recap">
                <span class="chapter-brief-recap-title">{{ item.title }}</span>
                <span class="chapter-brief-recap-text">{{ item.recap }}</span>
              </li>
            </ul>
            <p class="chapter-brief-hint">{{ PRIOR_RECAP_NOTE }}</p>
          </template>
        </div>

        <div class="chapter-brief-block">
          <p class="chapter-brief-label">本章章纲摘要</p>
          <p v-if="searching" class="chapter-brief-empty">{{ OUTLINE_LOADING_TEXT }}</p>
          <p v-else-if="lookup.kind === 'none'" class="chapter-brief-empty">
            {{ noOutlineText(chapterTitle) }}
          </p>
          <p v-else-if="lookup.kind === 'ambiguous'" class="chapter-brief-empty">
            {{ ambiguousOutlineText(chapterTitle, lookup.count) }}
          </p>
          <template v-else>
            <p class="chapter-brief-source">{{ sourceLabel }}</p>
            <dl v-if="summaryFields.length > 0" class="chapter-brief-fields">
              <div v-for="item in summaryFields" :key="item.field" class="chapter-brief-field">
                <dt>{{ item.label }}</dt>
                <dd>{{ item.value }}</dd>
              </div>
            </dl>
            <p v-else class="chapter-brief-empty">{{ EMPTY_FIELDS_TEXT }}</p>
          </template>
        </div>

        <div class="chapter-brief-block">
          <p class="chapter-brief-label">出场人物</p>
          <p v-if="searching" class="chapter-brief-empty">{{ OUTLINE_LOADING_TEXT }}</p>
          <p
            v-else-if="lookup.kind === 'none' || lookup.kind === 'ambiguous'"
            class="chapter-brief-empty"
          >
            {{ NO_OUTLINE_FOR_CAST_TEXT }}
          </p>
          <p v-else-if="characterCards.length === 0" class="chapter-brief-empty">
            {{ NO_CHARACTER_CARDS_TEXT }}
          </p>
          <p v-else-if="namedCharacters.length === 0" class="chapter-brief-empty">
            {{ NO_NAMED_CHARACTERS_TEXT }}
          </p>
          <ul v-else class="chapter-brief-people">
            <li v-for="name in namedCharacters" :key="name" class="chapter-brief-person">
              {{ name }}
            </li>
          </ul>
        </div>

        <div v-if="voices.length > 0" class="chapter-brief-block">
          <p class="chapter-brief-label">人物嗓音</p>
          <ul class="chapter-brief-voices">
            <li v-for="one in voices" :key="one.name" class="chapter-brief-voice-row">
              <span class="chapter-brief-voice-name">{{ one.name }}</span>
              <span class="chapter-brief-voice">{{ one.line }}</span>
            </li>
          </ul>
        </div>

        <div class="chapter-brief-block">
          <p class="chapter-brief-label">待回收伏笔</p>
          <p
            v-if="book.foreshadowsBusy && book.foreshadowRows.length === 0"
            class="chapter-brief-empty"
          >
            {{ FORESHADOW_LOADING_TEXT }}
          </p>
          <p v-else-if="foreshadowError !== ''" class="chapter-brief-empty">
            {{ foreshadowError }}
          </p>
          <p v-else-if="book.foreshadowRows.length === 0" class="chapter-brief-empty">
            {{ NO_FORESHADOWS_TEXT }}
          </p>
          <template v-else>
            <p v-if="foreshadow.pendingTotal === 0" class="chapter-brief-empty">
              {{ NO_PENDING_FORESHADOWS_TEXT }}
            </p>
            <ul v-else class="chapter-brief-foreshadows">
              <li
                v-for="row in foreshadow.rows"
                :key="row.relPath"
                class="chapter-brief-foreshadow"
              >
                <span class="chapter-brief-tag">{{ foreshadowTag(row, activeRelPath) }}</span>
                <span class="chapter-brief-foreshadow-title">{{ row.title }}</span>
              </li>
            </ul>
            <p v-if="foreshadow.pendingTotal > foreshadow.rows.length" class="chapter-brief-more">
              另有 {{ foreshadow.pendingTotal - foreshadow.rows.length }} 条待回收，去「审稿 →
              伏笔台账」看全部。
            </p>
            <p v-if="foreshadow.brokenTotal > 0" class="chapter-brief-note">
              另有 {{ foreshadow.brokenTotal }} 条状态字段没认出来，去伏笔台账看一眼。
            </p>
            <p v-if="foreshadow.unknownTotal > 0" class="chapter-brief-note">
              另有 {{ foreshadow.unknownTotal }} 条原文读不到，状态未知。
            </p>
          </template>
        </div>

        <div v-if="repeatScan.status === 'ok'" class="chapter-brief-block">
          <p class="chapter-brief-label">跨章复读</p>
          <ul class="chapter-brief-repeats">
            <li
              v-for="phrase in repeatScan.phrases"
              :key="phrase.text"
              class="chapter-brief-repeat"
            >
              <span class="chapter-brief-repeat-phrase">「{{ phrase.text }}」</span>
              <span class="chapter-brief-repeat-meta">
                {{ phrase.count }} 次 / {{ phrase.chapters }} 章
              </span>
            </li>
          </ul>
          <p class="chapter-brief-note">本章与近四章共用的说法；有意保留的口癖与回环可以忽略。</p>
        </div>
      </template>
    </div>

    <SubmissionChecklist
      v-if="checklist.open && checkAnchor"
      :anchor="checkAnchor"
      :chapter-rel-path="activeRelPath"
      :chapter-title="chapterTitle"
      @close="checklist.close()"
    />
  </section>
</template>

<!-- 参考图 OCR 转设定（2026-12-15）：选一张截图 / 参考图，认图里的字，清洗后整理成设定描述，
     可存进设定库对应档位，或落成一份素材文稿。识别与清洗判定在 utils/ocr-setting 与主进程 ocr-service；
     这一层只管选图、预览与存到哪儿。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import { planDocRelPath, type BibleEntryType } from "@mochen/contracts";
import { useModalFocus } from "../composables/useModalFocus";
import { useDialogMotion } from "../composables/useDialogMotion";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { useNotificationStore } from "../stores/useNotificationStore";
import { BIBLE_CREATABLE_TYPES, BIBLE_TYPE_LABEL } from "../utils/bible-scope";
import {
  OCR_FALLBACK_TITLE,
  normalizeOcrText,
  ocrSettingContent,
  ocrSettingPoints,
  ocrSettingTitle
} from "../utils/ocr-setting";

const emit = defineEmits<{ close: [] }>();
const dialogRoot = ref<HTMLElement>();
useModalFocus({ root: dialogRoot, close: () => emit("close") });
useDialogMotion({ root: dialogRoot });

const book = useBookStore();
const bible = useStoryBibleStore();
const notif = useNotificationStore();

const raw = ref("");
const kind = ref<BibleEntryType>("character");
const title = ref("");
const sourceName = ref("");
const engine = ref("");
const recognizing = ref(false);
const working = ref(false);
const truncated = ref(false);
const error = ref("");
const doneIn = ref<"bible" | "material" | null>(null);

const cleaned = computed(() => normalizeOcrText(raw.value));
const points = computed(() => ocrSettingPoints(raw.value));
const effectiveTitle = computed(() => {
  const typed = title.value.trim();
  return typed === "" ? OCR_FALLBACK_TITLE : typed;
});
const ready = computed(() => cleaned.value !== "" && book.hasBook);

/** 选图并识别：全部在主进程做（选图框、读图、Windows OCR），这里只收原文。 */
async function recognize(): Promise<void> {
  if (recognizing.value) return;
  error.value = "";
  doneIn.value = null;
  if (!book.hasBook) {
    error.value = "先在左栏打开一本书，再导参考图。";
    return;
  }
  recognizing.value = true;
  try {
    const result = await window.mochen.pickImageOcr();
    if (result.status === "canceled") return;
    if (result.status === "rejected") {
      error.value = result.message;
      return;
    }
    raw.value = result.text;
    sourceName.value = result.sourceName;
    engine.value = result.engine;
    truncated.value = result.truncated;
    title.value = ocrSettingTitle(result.text);
  } catch {
    error.value = "识别时出错了，稍后再试一次，或者把图里的文字直接贴到下面。";
  } finally {
    recognizing.value = false;
  }
}

/** 存进设定库：用 bible.addEntry（与面板里新建走同一条落盘通路）。 */
function saveToBible(): void {
  error.value = "";
  if (!book.hasBook) {
    error.value = "先在左栏打开一本书，再存设定。";
    return;
  }
  const content = ocrSettingContent(raw.value);
  if (content === "") {
    error.value = "还没有可保存的文字——先选一张参考图，或者把文字贴进来。";
    return;
  }
  const entry = bible.addEntry(kind.value, effectiveTitle.value, content);
  doneIn.value = "bible";
  notif.notify({
    title: "已存进设定库",
    message: `「${entry.title}」已加进设定库的「${BIBLE_TYPE_LABEL[kind.value]}」档。`,
    level: "success"
  });
}

/** 存成素材文稿：与聊天导入同一条路（建文稿 → 过指纹闸写入 → 刷新 → 打开）。 */
async function saveToMaterial(): Promise<void> {
  error.value = "";
  if (!book.hasBook) {
    error.value = "先在左栏打开一本书，再存素材。";
    return;
  }
  const content = ocrSettingContent(raw.value);
  if (content === "") {
    error.value = "还没有可保存的文字——先选一张参考图，或者把文字贴进来。";
    return;
  }
  working.value = true;
  try {
    const baseTitle =
      effectiveTitle.value === OCR_FALLBACK_TITLE ? "参考图设定" : effectiveTitle.value;
    let finalTitle = baseTitle;
    let relPath = planDocRelPath("material", finalTitle);
    if (relPath === null) {
      error.value = "这个标题起不了文件名（不能只含空格或点），换一个。";
      return;
    }
    let suffix = 2;
    while (book.docs.some((doc) => doc.relPath === relPath)) {
      finalTitle = `${baseTitle} ${suffix}`;
      relPath = planDocRelPath("material", finalTitle);
      if (relPath === null) {
        error.value = "这个标题起不了文件名，换一个。";
        return;
      }
      suffix += 1;
    }
    const created = await window.mochen.createDoc(relPath, finalTitle);
    if (!created.ok) {
      error.value = created.message;
      return;
    }
    const written = await window.mochen.writeDoc(created.relPath, content, created.fingerprint);
    if (!written.ok) {
      error.value =
        written.reason === "stale"
          ? "写入撞上了别的保存，请再试一次。"
          : `写入失败：${written.message}`;
      return;
    }
    await book.refreshDocs();
    await book.openDocTab(created.relPath);
    doneIn.value = "material";
    notif.notify({
      title: "已存成素材",
      message: `「${finalTitle}」已放进素材库，可以接着改。`,
      level: "success"
    });
  } catch {
    error.value = "存素材时出错了，稍后再试一次。";
  } finally {
    working.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="dialog-backdrop" @mousedown.self="emit('close')">
      <section
        ref="dialogRoot"
        class="workspace-dialog ocr-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ocr-import-title"
        tabindex="-1"
      >
        <header>
          <div>
            <span class="dialog-eyebrow">参考图进设定</span>
            <h2 id="ocr-import-title">参考图 OCR 转设定</h2>
          </div>
          <button
            class="dialog-close"
            type="button"
            aria-label="关闭参考图转设定"
            @click="emit('close')"
          >
            ×
          </button>
        </header>

        <div class="dialog-content">
          <p class="dialog-description">
            选一张截图或参考图，用系统自带的 OCR
            认图里的字；认出来会自动去掉中文字间的空格、整理成设定描述，可存进设定库或素材库。认不准的字可以在下面直接改。
          </p>

          <div class="ocr-import-file-row">
            <button
              class="dialog-secondary-button"
              type="button"
              :disabled="recognizing || working"
              @click="recognize"
            >
              <AppIcon name="image" :size="14" />
              {{ recognizing ? "正在识别…" : "选一张参考图…" }}
            </button>
            <span class="ocr-import-source">{{
              sourceName === "" ? "未选图（也可以把图里的文字直接贴到下面）" : `来源：${sourceName}`
            }}</span>
          </div>
          <p v-if="engine !== ''" class="ocr-import-meta">识别引擎：{{ engine }}</p>
          <p v-if="truncated" class="ocr-import-note">
            图里的字太多，只取了前面一部分——需要全文请分几张图截。
          </p>

          <label class="ocr-import-field">
            <span>识别原文（可直接粘贴或修改）</span>
            <textarea
              v-model="raw"
              class="ocr-import-textarea"
              rows="7"
              placeholder="选一张参考图后会出现在这里；也可以把图里的文字直接贴进来。"
            />
          </label>

          <p v-if="cleaned !== ''" class="ocr-import-summary">
            清洗后 {{ cleaned.length }} 字 · 整理要点 {{ points.length }} 条
          </p>

          <label class="ocr-import-field">
            <span>存成哪一档设定</span>
            <div class="ocr-import-kinds" role="radiogroup" aria-label="设定类型">
              <button
                v-for="item in BIBLE_CREATABLE_TYPES"
                :key="item.id"
                :class="['ocr-import-kind', { 'is-active': kind === item.id }]"
                type="button"
                role="radio"
                :aria-checked="kind === item.id"
                @click="kind = item.id"
              >
                {{ item.label }}
              </button>
            </div>
          </label>

          <label class="ocr-import-field">
            <span>条目名</span>
            <input
              v-model="title"
              type="text"
              class="ocr-import-input"
              aria-label="条目名"
              :placeholder="OCR_FALLBACK_TITLE"
            />
          </label>

          <p v-if="doneIn === 'bible'" class="ocr-import-done">已存进设定库，可以关掉这扇窗了。</p>
          <p v-if="doneIn === 'material'" class="ocr-import-done">
            已存成素材文稿并打开，可以接着改。
          </p>
          <p v-if="error !== '' && !working" class="provider-error">{{ error }}</p>
        </div>

        <div class="dialog-actions">
          <button class="dialog-secondary-button" type="button" @click="emit('close')">
            {{ doneIn === null ? "取消" : "完成" }}
          </button>
          <button
            class="dialog-secondary-button"
            type="button"
            :disabled="!ready || working"
            @click="saveToBible"
          >
            {{ `存为设定（${BIBLE_TYPE_LABEL[kind]}）` }}
          </button>
          <button
            class="dialog-primary-button"
            type="button"
            :disabled="!ready || working"
            @click="saveToMaterial"
          >
            {{ working ? "正在保存…" : "存为素材" }}
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/ocr-import.css"></style>

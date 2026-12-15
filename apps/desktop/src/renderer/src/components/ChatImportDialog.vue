<!-- 导入聊天记录（2026-12-15）：把微信 / QQ / Markdown / JSON 的旧对话粘进来，
     解析成说话人 + 时间 + 正文，排成一份 markdown 落进当前书的素材库。
     解析与排版判定全在 utils/chat-import；这一层只管贴、看预览、确认落盘。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import { planDocRelPath } from "@mochen/contracts";
import { useModalFocus } from "../composables/useModalFocus";
import { useDialogMotion } from "../composables/useDialogMotion";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import {
  CHAT_FORMAT_LABELS,
  chatImportPreview,
  chatToMarkdown,
  parseChatLog
} from "../utils/chat-import";

const emit = defineEmits<{ close: [] }>();
const dialogRoot = ref<HTMLElement>();
useModalFocus({ root: dialogRoot, close: () => emit("close") });
useDialogMotion({ root: dialogRoot });

const book = useBookStore();
const raw = ref("");
const title = ref("旧对话导入");
const sourceName = ref("");
const working = ref(false);
const error = ref("");
const done = ref<string | null>(null);

const parsed = computed(() => parseChatLog(raw.value));
const preview = computed(() => chatImportPreview(parsed.value, 4));
const ready = computed(() => parsed.value.messages.length > 0 && book.hasBook);

/** 复用 TXT 导入的选文件预览：只借它读文件与解码，不登记章节。 */
async function loadFromFile(): Promise<void> {
  error.value = "";
  working.value = true;
  try {
    const result = await window.mochen.importTxtPreview();
    if (!result.ok) {
      if (result.reason !== "canceled") error.value = result.message;
      return;
    }
    sourceName.value = result.fileName;
    raw.value = result.chapters.map((chapter) => chapter.content).join("\n\n");
  } catch {
    error.value = "读这个文件时出错了，换一个试试。";
  } finally {
    working.value = false;
  }
}

async function commit(): Promise<void> {
  if (!book.hasBook) {
    error.value = "先在左栏打开一本书，再导聊天记录。";
    return;
  }
  if (parsed.value.messages.length === 0) {
    error.value = "还没认出消息——把聊天记录粘进来，或者从文件读入。";
    return;
  }
  working.value = true;
  error.value = "";
  try {
    const baseTitle = title.value.trim() === "" ? "旧对话导入" : title.value.trim();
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
    const content = chatToMarkdown(finalTitle, parsed.value, sourceName.value);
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
    done.value = finalTitle;
  } catch {
    error.value = "导入时出错了，稍后再试一次。";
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
        class="workspace-dialog chat-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chat-import-title"
        tabindex="-1"
      >
        <header>
          <div>
            <span class="dialog-eyebrow">旧对话进资料</span>
            <h2 id="chat-import-title">导入聊天记录</h2>
          </div>
          <button
            class="dialog-close"
            type="button"
            aria-label="关闭导入聊天记录"
            @click="emit('close')"
          >
            ×
          </button>
        </header>

        <div class="dialog-content">
          <p class="dialog-description">
            把微信 / QQ 导出的文本、Markdown 对话或 JSON
            会话粘进来，认出的每一条会带说话人与时间，排成一份素材文稿放进这本书的「素材库」。
          </p>

          <div class="chat-import-file-row">
            <button
              class="dialog-secondary-button"
              type="button"
              :disabled="working"
              @click="loadFromFile"
            >
              <AppIcon name="download" :size="14" />
              从 TXT 文件读入…
            </button>
            <span class="chat-import-source">{{
              sourceName === "" ? "未选文件（也可以直接粘贴）" : `来源：${sourceName}`
            }}</span>
          </div>

          <label class="chat-import-field">
            <span>素材标题</span>
            <input v-model="title" type="text" class="chat-import-input" aria-label="素材标题" />
          </label>

          <label class="chat-import-field">
            <span>聊天记录原文</span>
            <textarea
              v-model="raw"
              class="chat-import-textarea"
              rows="8"
              placeholder="例：&#10;小明 2024-01-01 12:00:00&#10;你到了吗&#10;小红 2024-01-01 12:01:05&#10;快了"
            />
          </label>

          <p v-if="raw.trim() !== ''" class="chat-import-summary">
            {{ CHAT_FORMAT_LABELS[preview.format] }} · 认出 {{ preview.messageCount }} 条 · 说话人
            {{ preview.speakers.length === 0 ? "（无）" : preview.speakers.join("、") }}
          </p>

          <ul v-if="preview.first.length > 0" class="chat-import-preview">
            <li v-for="(message, index) in preview.first" :key="index">
              <strong>{{ message.speaker }}</strong>
              <span v-if="message.time !== ''">{{ message.time }}</span>
              <p>{{ message.text }}</p>
            </li>
          </ul>

          <p v-if="done !== null" class="dialog-description chat-import-done">
            已导入素材「{{ done }}」，可以在素材库里接着改。
          </p>
          <p v-if="error !== '' && !working" class="provider-error">{{ error }}</p>
        </div>

        <div class="dialog-actions">
          <button class="dialog-secondary-button" type="button" @click="emit('close')">
            {{ done !== null ? "完成" : "取消" }}
          </button>
          <button
            class="dialog-primary-button"
            type="button"
            :disabled="working || !ready"
            @click="commit"
          >
            {{ working ? "正在处理…" : "导入为素材" }}
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/chat-import.css"></style>

<!-- 作者范文库（2026-12-05）：列出作者亲手选的段落，允许删除，也允许直接粘贴一段。
     入口在正文选中工具条；选段保存动作在那一侧，这里负责看、删与粘贴导入。
     焦点 / Esc / 入场动画走仓库统一那两枚 composable，不另写一套。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import {
  STYLE_SAMPLE_KIND_LABELS,
  STYLE_SAMPLE_MAX_CHARS,
  STYLE_SAMPLES_LIMIT
} from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useStyleSamplesStore } from "../stores/useStyleSamplesStore";
import { useModalFocus } from "../composables/useModalFocus";
import { useDialogMotion } from "../composables/useDialogMotion";

const emit = defineEmits<{ close: [] }>();
const store = useStyleSamplesStore();
const dialogRoot = ref<HTMLElement>();
const pendingDelete = ref<string | null>(null);
const note = ref("");
const draft = ref("");
const addBusy = ref(false);

useModalFocus({ root: dialogRoot, close: () => emit("close") });
useDialogMotion({ root: dialogRoot });

const countLabel = computed(() => `${store.count} / ${STYLE_SAMPLES_LIMIT} 段`);
const canAdd = computed(
  () =>
    !addBusy.value &&
    draft.value.trim() !== "" &&
    draft.value.trim().length <= STYLE_SAMPLE_MAX_CHARS
);

/**
 * 粘贴导入（2026-12-05）：与正文选段走同一个 `store.add`，只把来源留空
 * （面板会显示「未记录来源」）。不在这边另写去重 / 上限 / 失败回滚，避免两套口径。
 */
async function addPasted(): Promise<void> {
  if (!canAdd.value) return;
  addBusy.value = true;
  const result = await store.add(draft.value.trim(), "");
  addBusy.value = false;
  note.value = result.message;
  if (result.ok) draft.value = "";
}

/** 第一次点只变成「确认删除」，第二次才真删——范文是作者手选的，别一下点没。 */
async function remove(id: string): Promise<void> {
  if (pendingDelete.value !== id) {
    pendingDelete.value = id;
    note.value = "";
    return;
  }
  const result = await store.remove(id);
  note.value = result.message;
  pendingDelete.value = null;
}

/** 只显示路径最后两节，长路径不把行撑爆。 */
function shortPath(relPath: string): string {
  if (relPath === "") return "未记录来源";
  return relPath.split("/").slice(-2).join("/");
}
</script>

<template>
  <Teleport to="body">
    <div class="dialog-backdrop" @mousedown.self="emit('close')">
      <div
        ref="dialogRoot"
        class="workspace-dialog style-samples-dialog"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        aria-label="作者范文库"
      >
        <header>
          <p class="dialog-eyebrow">墨宸 AI</p>
          <h2>作者范文库</h2>
          <button class="dialog-close" type="button" aria-label="关闭" @click="emit('close')">
            <AppIcon name="close" :size="15" />
          </button>
        </header>
        <div class="dialog-content">
          <p class="dialog-description">
            在正文里选中一段，点「设为范文」就会收进这里。写作时按对话 / 叙述各取最新一段注入，
            比自动样本更优先——教模型照的是你认过的好段落，不是这本书的平均值。
          </p>
          <p v-if="store.error !== ''" class="sample-error">{{ store.error }}</p>
          <p v-if="note !== ''" class="sample-note">{{ note }}</p>
          <div class="sample-import">
            <label class="sample-import-label" for="style-sample-draft">粘贴一段范文</label>
            <textarea
              id="style-sample-draft"
              v-model="draft"
              class="sample-import-input"
              rows="3"
              :maxlength="STYLE_SAMPLE_MAX_CHARS"
              placeholder="从别处看到的好段落，直接贴进来；来源会标成「未记录来源」。"
            />
            <div class="sample-import-actions">
              <span class="sample-import-count">
                {{ draft.length }} / {{ STYLE_SAMPLE_MAX_CHARS }} 字
              </span>
              <button
                class="dialog-secondary-button sample-import-button"
                type="button"
                :disabled="!canAdd"
                @click="addPasted"
              >
                {{ addBusy ? "加入中…" : "加入范文库" }}
              </button>
            </div>
          </div>
          <div v-if="store.count === 0" class="sample-empty">
            还没有范文。选一段你自己觉得写得好的正文，点「设为范文」，或贴一段进来。
          </div>
          <ul v-else class="sample-list">
            <li v-for="sample in store.newestFirst" :key="sample.id" class="sample-row">
              <div class="sample-meta">
                <span class="sample-kind">{{ STYLE_SAMPLE_KIND_LABELS[sample.kind] }}</span>
                <span class="sample-source">{{ shortPath(sample.sourceRelPath) }}</span>
                <span class="sample-size">{{ sample.text.length }} 字</span>
              </div>
              <p class="sample-text">{{ sample.text }}</p>
              <div class="sample-actions">
                <span class="sample-count">{{ countLabel }}</span>
                <button
                  class="dialog-secondary-button sample-delete"
                  :class="{ 'is-pending': pendingDelete === sample.id }"
                  type="button"
                  @click="remove(sample.id)"
                >
                  {{ pendingDelete === sample.id ? "确认删除" : "删除" }}
                </button>
              </div>
            </li>
          </ul>
        </div>
        <div class="dialog-actions">
          <button class="dialog-secondary-button" type="button" @click="emit('close')">关闭</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

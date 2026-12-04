<!-- 右栏正文工具栏（从 DocumentPane.vue 抽出：纯渲染，判定住在 utils/markdown-snippets.ts）。
     2026-12-02 起它不只插片段：末尾多一枚「排版」，把中英混排的空格补齐（判定在 utils/typeset.ts）。 -->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import TypesetMenu from "./TypesetMenu.vue";
import type { ToolbarAction } from "../composables/useSnippetToolbar";
import type { SnippetToolbarView } from "../utils/markdown-snippets";

/** 整份视图状态（含 visible）由 snippetToolbarState 算好：浏览与作品资料态连容器都不渲染。 */
const props = defineProps<{ state: SnippetToolbarView }>();
const emit = defineEmits<{ pick: [kind: ToolbarAction] }>();

/** 排版与片段同一条可见/可点闸门：文稿态才有正文可排，没有活动文稿时同样 disabled。 */
const typesetDisabled = computed(
  () => props.state.buttons.length > 0 && props.state.buttons[0]!.disabled
);

/**
 * 「排版」拆成主键 + 小三角（2026-12-02）：主键仍是原来那一次中英混排，
 * 小三角只负责把「同族但入口更窄」的动作（数字转中文）收进下拉——工具行不再平铺第 N+1 枚按钮。
 * 下拉的浮层、键位与焦点归还全在 TypesetMenu（与审稿下拉同一族），这里只留开关。
 */
const menuOpen = ref(false);
const caretEl = ref<HTMLButtonElement | null>(null);
const caretAnchor = computed(() => caretEl.value ?? null);

// 没有活动文稿时（例如切到浏览态后按钮变灰）把下拉一起收掉：灰着的入口不该留一张能点的菜单。
watch(typesetDisabled, (disabled) => {
  if (disabled) menuOpen.value = false;
});

function pickTypeset(): void {
  menuOpen.value = false;
  emit("pick", "typeset");
}

function toggleMenu(): void {
  if (typesetDisabled.value) return;
  menuOpen.value = !menuOpen.value;
}

function closeMenu(): void {
  menuOpen.value = false;
}

function pickFromMenu(kind: ToolbarAction): void {
  menuOpen.value = false;
  emit("pick", kind);
}

/** 下拉万一没拿到焦点（浮层还没可见），Esc 仍要在这一层被收住，不能漏给全局的 escape-policy。 */
function onToolbarKeydown(event: KeyboardEvent): void {
  if (!menuOpen.value || event.key !== "Escape") return;
  event.stopPropagation();
  menuOpen.value = false;
}
</script>

<template>
  <div
    v-if="state.visible"
    class="editor-text-tools"
    role="group"
    aria-label="正文格式与排版"
    @keydown="onToolbarKeydown"
  >
    <button
      v-for="btn in state.buttons"
      :key="btn.kind"
      class="format-button"
      type="button"
      :aria-label="btn.label"
      :disabled="btn.disabled"
      :title="btn.title"
      @mousedown.prevent
      @click="emit('pick', btn.kind)"
    >
      <!-- #113a：按钮上画字形，中文标签退居可及名（灰态的 title 是空串，没有 aria-label 就读屏只剩一句「按钮」）。
           @mousedown.prevent 对齐 deepwrite 的 .text-tool-button：按下别抢走 textarea 的焦点与选区。 -->
      <AppIcon :name="btn.icon" :size="16" />
    </button>
    <!-- 分隔线复用 editor-pane.css 的 .toolbar-separator（同一枚 1px 竖线），不另造一条。 -->
    <span class="toolbar-separator" aria-hidden="true" />
    <!-- 排版：中英混排补空格（pangu）。它是「改」不是「插」，所以与片段之间留一道分隔线，
         名字也直接写在可及名里，不混进 SNIPPET_LABELS 那张只描述插入动作的表。
         2026-12-02：主键右侧多一枚小三角，把「数字转中文」收进下拉——工具行不再平铺加按钮。 -->
    <div class="typeset-split">
      <button
        class="format-button typeset-main"
        type="button"
        aria-label="排版：中英文之间补空格"
        :disabled="typesetDisabled"
        :title="typesetDisabled ? '' : '排版：在中英文与数字之间补空格（Ctrl+Z 可撤销）'"
        @mousedown.prevent
        @click="pickTypeset"
      >
        <AppIcon name="wand" :size="16" />
      </button>
      <button
        ref="caretEl"
        class="format-button typeset-caret"
        type="button"
        aria-label="更多排版"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        :disabled="typesetDisabled"
        @mousedown.prevent
        @click="toggleMenu"
      >
        <span class="typeset-caret-glyph" aria-hidden="true">▾</span>
      </button>
      <TypesetMenu
        v-if="menuOpen && caretAnchor"
        :anchor="caretAnchor"
        @close="closeMenu"
        @pick="pickFromMenu"
      />
    </div>
    <!-- 复审 I-1：禁用理由必须是**看得见的**一行——Chromium 不给 disabled 按钮弹 title。
         文案的唯一真身在 utils/markdown-snippets.ts，这里只负责显示（铁律 6）。 -->
    <p v-if="state.hint" class="editor-tools-hint">{{ state.hint }}</p>
  </div>
</template>

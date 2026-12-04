<!-- 导出排版预览：把勾选的正文按卷 / 章摆成纸张分页的样子（判定在 utils/export-layout）。 -->
<script setup lang="ts">
import { ref } from "vue";
import type { ExportLayout, LayoutTocEntry } from "../utils/export-layout";

defineProps<{ layout: ExportLayout; note?: string }>();

const root = ref<HTMLElement>();

/** 目录条目点一下就滚到那一页；滚动发生在对话框自己的滚动容器里。 */
function jumpTo(entry: LayoutTocEntry): void {
  const target = root.value?.querySelector<HTMLElement>(`[data-page="${entry.page}"]`);
  target?.scrollIntoView({ block: "start", behavior: "smooth" });
}
</script>

<template>
  <div ref="root" class="layout-preview">
    <p class="layout-preview-meta">
      {{ layout.chapterCount }} 章 · 约 {{ layout.pages.length }} 页 · 每页约
      {{ layout.charsPerPage }} 字 · 卷标只用于分组，实际导出以所选格式为准
    </p>

    <p v-if="note" class="layout-empty">{{ note }}</p>

    <p v-if="layout.emptyNote" class="layout-empty">{{ layout.emptyNote }}</p>

    <template v-else>
      <nav class="layout-toc" aria-label="排版预览目录">
        <button
          v-for="(entry, index) in layout.toc"
          :key="`${entry.level}-${entry.title}-${index}`"
          class="layout-toc-row"
          type="button"
          :title="`跳到第 ${entry.page} 页`"
          @click="jumpTo(entry)"
        >
          <span class="layout-toc-title" :class="{ 'is-volume': entry.level === 1 }">
            {{ entry.title }}
          </span>
          <span class="layout-toc-page">{{ entry.page }}</span>
        </button>
      </nav>

      <div class="layout-pages">
        <article
          v-for="page in layout.pages"
          :key="page.number"
          class="layout-page"
          :class="{ 'is-cover': page.kind === 'cover' }"
          :data-page="page.number"
        >
          <header class="layout-page-head">
            <span>
              {{ page.kind === "cover" ? "扉页" : page.kind === "toc" ? "目录" : page.volumeTitle }}
            </span>
            <span>第 {{ page.number }} 页</span>
          </header>

          <div v-if="page.kind === 'toc'" class="layout-page-toc">
            <p
              v-for="(entry, index) in page.toc"
              :key="`${entry.level}-${entry.title}-${index}`"
              class="layout-toc-line"
              :class="{ 'is-volume': entry.level === 1 }"
            >
              <span>{{ entry.title }}</span>
              <span>{{ entry.page }}</span>
            </p>
          </div>

          <template v-else>
            <template v-for="(block, index) in page.blocks" :key="index">
              <h3 v-if="block.kind === 'heading' && block.level === 1" class="layout-h1">
                {{ block.text }}
              </h3>
              <h4 v-else-if="block.kind === 'heading' && block.level === 2" class="layout-h2">
                {{ block.text }}
              </h4>
              <h5 v-else-if="block.kind === 'heading'" class="layout-h3">{{ block.text }}</h5>
              <p v-else-if="block.kind === 'paragraph'" class="layout-p">{{ block.text }}</p>
              <blockquote v-else-if="block.kind === 'quote'" class="layout-quote">
                {{ block.text }}
              </blockquote>
              <p v-else-if="block.kind === 'list'" class="layout-li">{{ block.text }}</p>
              <pre v-else-if="block.kind === 'code'" class="layout-code">{{ block.text }}</pre>
              <hr v-else class="layout-divider" />
            </template>
          </template>
        </article>
      </div>
    </template>
  </div>
</template>

<style scoped src="../styles/export-layout-preview.css"></style>

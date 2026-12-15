<script setup lang="ts">
import { storeToRefs } from "pinia";
import { useWallpaperStore } from "../stores/useWallpaperStore";

/**
 * 壁纸层（2026-12-14）：一张用户自己的图，垫在整窗最底下。
 *
 * 【它是真实元素，不是 CSS 伪元素】
 * `.desktop-shell::before` 那种写法 2026-12-02 已经因为"伪元素画在内容盒子之上"被删过一次。
 * 这里要的恰好相反——**必须在内容之下**，而且要有自己的一层 `filter`（模糊只该糊壁纸，
 * 不该糊界面）。一个 `z-index: var(--z-under)` 的真实子元素同时满足这两点：
 * 负 z 的子层在同一层叠上下文里画在容器背景**之上**、in-flow 内容**之下**，
 * 而 `filter` 也只作用在它自己身上。
 *
 * 【为什么还要 `isolation`（写在 wallpaper.css 里）】
 * 负 z-index 只有在 `.desktop-shell` 自己是一个层叠上下文时才被关在壳内；
 * 否则它会跑到根上下文里，落在壳的纯色背景**下面**——壁纸一贴就被盖死。
 *
 * 【为什么不给它任何交互】`pointer-events: none` + `aria-hidden`：
 * 它是一张底图，不是控件。用户点哪儿都该落在界面上。
 */
const wallpaper = useWallpaperStore();
const { visible } = storeToRefs(wallpaper);
</script>

<template>
  <div v-if="visible" class="wallpaper-layer" aria-hidden="true" data-testid="wallpaper-layer">
    <!-- 图与模糊分两层：`inset` 负出去一圈，模糊把边缘糊成半透明时才不会露出底下的缝。
         两层的分工见 wallpaper.css 那几条注释。 -->
    <div class="wallpaper-image" />
  </div>
</template>

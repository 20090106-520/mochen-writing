<!-- DSH 插件那一块（2026-12-14）。

     【为什么单开一个组件】它是另一套插件——装在应用自有的 DSH profile 里，由 DSH 的
     `pluginManager` 用 pnpm 装，装完要重启应用才挂上；与「本仓插件目录 + client.js」那一套
     装的不是同一种东西，所以单开一整段，不混进插件页那张表。`ExtensionsPage.vue` 那边
     只留一行标签（那个文件贴着行数预算）。

     【内嵌 DSH 界面】插件的前端半身（滑条、挂饰那一类）只在 DSH 的 web 界面里画得出来。
     点「打开 DSH 界面」之后主进程开一块 `WebContentsView` 盖在下面那块占位里——不另开窗口。
     位置与大小由这里量（`getBoundingClientRect`）报给主进程，所以这个组件还要盯着尺寸变化重报。 -->
<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, toRef, watch } from "vue";
import type { DshUiRect } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { useDshPluginStore } from "../stores/useDshPluginStore";

const dsh = useDshPluginStore();

/**
 * 那块面板是模态层（`role="dialog"`）：焦点进出、Tab 困层、Esc 收层都交给全仓唯一那份真身，
 * 这里不自己写 keydown。模板根上那格 `tabindex="-1"` 是它的落点（见 useModalFocus 的文件头）。
 */
const panelRoot = ref<HTMLElement>();
useModalFocus({
  root: panelRoot,
  close: () => void dsh.closeUi(),
  isOpen: toRef(() => dsh.uiOpen),
  initialFocus: "root"
});

/**
 * 内嵌 DSH 界面那块占位。
 *
 * 【为什么先出现再量】视图浮在页面之上、不参与 CSS 布局，位置只能按 DOM 排出来的结果给。
 * 面板是 `v-if` 进来的：先把开关打开让它在页面上出现，下一帧量出空出来的那一块，再报过去。
 */
const frame = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

/** 量面板里留给 DSH 的那一块；还没排出来（宽高为 0）时给 null。 */
function rect(): DshUiRect | null {
  const el = frame.value;
  if (el === null) return null;
  const box = el.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  return { x: box.left, y: box.top, width: box.width, height: box.height };
}

/** 尺寸变化后重报位置。失败不值得打扰用户（下一次变化还会再报）。 */
function sync(): void {
  void dsh.moveUi(rect());
}

/** 打开 / 收起。打开时会等主进程把内核 web 界面的地址取回来。 */
async function toggle(): Promise<void> {
  if (dsh.uiOpen) {
    await dsh.closeUi();
    return;
  }
  dsh.uiOpen = true;
  await nextTick();
  await dsh.openUi(rect());
}

watch(frame, (el) => {
  observer?.disconnect();
  observer = null;
  if (el === null || typeof ResizeObserver !== "function") return;
  observer = new ResizeObserver(() => sync());
  observer.observe(el);
});

onMounted(() => {
  // 只有真 profile 起来之后才列得出来，列不出来会在这一块写明原因。
  if (dsh.listed === null) void dsh.refresh();
  window.addEventListener("resize", sync);
});

onUnmounted(() => {
  window.removeEventListener("resize", sync);
  observer?.disconnect();
  observer = null;
  // 面板属于这一页：离开时连同主进程那块视图一起收掉，别让它飘在别的页面上。
  if (dsh.uiOpen) void dsh.closeUi();
});
</script>

<template>
  <section class="dsh-plugins" aria-label="DSH 插件">
    <div class="dsh-plugins-head">
      <strong>DSH 插件</strong>
      <span class="dsh-plugins-hint">
        装在应用的 DSH profile 里，用 pnpm 装；装好要重启应用才挂上。
      </span>
    </div>
    <form class="dsh-plugins-form" @submit.prevent="dsh.install()">
      <input
        v-model="dsh.spec"
        class="dsh-plugins-input"
        type="text"
        placeholder="包名或仓库地址，例如 dsh-feiyu-mood"
        :disabled="dsh.busy"
      />
      <button class="dsh-plugins-submit" type="submit" :disabled="dsh.busy">
        {{ dsh.busy ? "装…" : "安装" }}
      </button>
    </form>
    <!-- 插件的前端半身只在 DSH 的 web 界面里画得出来：这一枚把那个界面开成页面里的一块，
         不另开窗口，也不用切到 DSH。 -->
    <div class="dsh-ui-bar">
      <button class="dsh-ui-open" type="button" @click="toggle">
        {{ dsh.uiOpen ? "收起 DSH 界面" : "打开 DSH 界面" }}
      </button>
      <span class="dsh-ui-hint">插件的界面在这一块里；装完插件要重启应用才会出现。</span>
    </div>
    <p v-if="dsh.notice" class="dsh-plugins-notice" role="status">{{ dsh.notice }}</p>
    <p v-if="dsh.listed === null" class="extensions-empty">正在列 DSH 插件…</p>
    <p v-else-if="dsh.listed === false" class="extensions-empty">
      DSH 插件列不出来，原因在上面那句。这一块要等内核按 profile 起来之后才有内容。
    </p>
    <p v-else-if="dsh.installed.length === 0" class="extensions-empty">
      还没有装 DSH 插件。填一个包名就能装——它和上面的插件互不影响。
    </p>
    <ul v-else class="extensions-grid">
      <li v-for="one in dsh.installed" :key="one.name" class="extension-card">
        <div class="extension-card-head">
          <span class="extension-icon" aria-hidden="true">
            <AppIcon name="bot" :size="16" />
          </span>
          <div class="extension-card-title">
            <strong :title="one.name">{{ one.name }}</strong>
          </div>
          <span v-if="one.problem" class="extension-badge is-broken">用不了</span>
          <span v-else-if="!one.enabled" class="extension-badge is-stopped">没启用</span>
        </div>
        <p class="extension-card-desc">
          {{ one.problem || one.description || "这个 bundle 没有写说明。" }}
        </p>
        <div class="extension-card-foot">
          <span class="extension-card-tags">
            {{ one.official ? "DSH 官方" : "第三方"
            }}{{ one.version === "" ? "" : ` · 第 ${one.version} 版` }}
          </span>
          <span class="extension-card-actions">
            <button
              class="extension-btn is-dsh-uninstall"
              type="button"
              :disabled="dsh.busy || !one.removable"
              @click="dsh.remove(one.name)"
            >
              卸载
            </button>
          </span>
        </div>
      </li>
    </ul>
  </section>

  <!-- 一块浮在页面上的面板，里面那块 `dsh-ui-panel-frame` 由主进程的 `WebContentsView`
       摆上去盖住（原生层永远在 DOM 之上）。面板头必须留在视图**上面**，否则连「收起」都点不到。 -->
  <div
    v-if="dsh.uiOpen"
    ref="panelRoot"
    class="dsh-ui-panel"
    role="dialog"
    aria-label="DSH 界面"
    tabindex="-1"
  >
    <header class="dsh-ui-panel-head">
      <strong>DSH 界面</strong>
      <span class="dsh-ui-panel-hint">
        插件的前端半身在下面这一块里；装完插件要重启应用才会出现。
      </span>
      <button class="dsh-ui-panel-close" type="button" @click="dsh.closeUi()">收起</button>
    </header>
    <div ref="frame" class="dsh-ui-panel-frame"></div>
  </div>
</template>

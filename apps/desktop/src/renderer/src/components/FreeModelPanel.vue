<!-- 免费模型面板（2026-12-16）：外框是墨宸的抽屉，里面直接跑 Our Free Model 插件原版页面。

     【和原版什么关系】v2 起不再手写简化页：插件 `dsh-our-free-model@2.8.5` 的 `client.js`
     收在 `vendor/our-free-model/`，构建期包成虚拟模块，挂载逻辑在 `components/free-model/ofm-host.ts`。
     14 个标签页、图片、图标、弹窗与交互都来自插件自己，数据经主进程白名单代理通道
     `dsh:free-model-api` 往返，渲染层拿不到地址与 cookie。

     【开关管什么】同时管三件事：起停 DSH 内核（本机网关就在它上面）、把写作轮切成免费模型 / 切回
     原来的模型、让下面这页开始读数据。真身全在主进程 `dsh-free-model.ts`。 -->
<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, toRef, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { useFreeModelStore } from "../stores/useFreeModelStore";
import { mountFreeModelSection, type FreeModelMount } from "./free-model/ofm-host";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

const free = useFreeModelStore();

const root = ref<HTMLElement>();
const host = ref<HTMLElement>();
const mountError = ref("");

/** 关着开关时这页不是空白：先说清打开后得到什么，再给一枚直达开关。 */
const features = [
  { icon: "model", title: "模型清单", desc: "可用免费模型与额度一眼看完" },
  { icon: "globe", title: "EAC 与聚合渠道", desc: "渠道来源、优先级与在线状态" },
  { icon: "settings", title: "模型工作台", desc: "路由分配与故障切换" },
  { icon: "chart", title: "数据看板", desc: "分模型用量与省 Token 统计" },
  { icon: "terminal", title: "运行日志与网关", desc: "本机网关起停与请求日志" },
  { icon: "sparkles", title: "推荐项目与反馈", desc: "插件升级、推荐项目与使用须知" }
] as const;

let mounted: FreeModelMount | null = null;

/**
 * 插件自己的弹窗（使用须知 / 扩展详情）盖在面板上时，Esc 归它们：全局 Esc 栈会叫到这一层，
 * 这里看见 `.ofm_scrim` 就不收整扇面板，由插件处理（扩展详情自己监听 Esc，须知走按钮）。
 */
function requestClose(): void {
  if (document.querySelector(".ofm_scrim") !== null) return;
  emit("close");
}

useModalFocus({
  root,
  close: requestClose,
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

function mountPage(): void {
  if (mounted !== null) return;
  const container = host.value;
  if (container == null) return;
  mountError.value = "";
  try {
    mounted = mountFreeModelSection(container);
  } catch (error) {
    mountError.value = error instanceof Error ? error.message : String(error);
  }
}

function unmountPage(): void {
  if (mounted === null) return;
  try {
    mounted.unmount();
  } catch (error) {
    console.warn("[免费模型页] 卸载失败：", error);
  }
  mounted = null;
  // 模板卸载后 ref 先变 null（HMR / 面板关闭时的时序），别在 null 上写 textContent。
  if (host.value != null) host.value.textContent = "";
}

async function toggle(): Promise<void> {
  if (free.busy) return;
  await free.setOn(!free.isOn);
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    void free.refresh();
  },
  { immediate: true }
);

watch(
  [() => props.visible, () => free.isOn],
  async ([visible, on], _previous, onCleanup) => {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    if (!visible || !on) {
      unmountPage();
      return;
    }
    await nextTick();
    if (cancelled) return;
    mountPage();
  },
  { immediate: true, flush: "post" }
);

onBeforeUnmount(() => {
  unmountPage();
});
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="free-model-overlay assist-overlay" @mousedown.self="requestClose">
      <section
        ref="root"
        class="free-model-panel assist-panel"
        :class="{ 'is-on': free.isOn }"
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-model-title"
        tabindex="-1"
      >
        <header class="free-model-header assist-head">
          <div class="assist-head-main">
            <span class="assist-glyph"><AppIcon name="model" :size="18" /></span>
            <div class="assist-titles">
              <h3 id="free-model-title">免费模型</h3>
              <p>打开＝写作轮走本机免费模型网关；下面就是插件原版 Our Free Model 页面。</p>
            </div>
          </div>
          <div class="free-model-actions assist-head-actions">
            <button
              class="free-model-switch"
              :class="{ 'is-on': free.isOn }"
              type="button"
              role="switch"
              :aria-checked="free.isOn"
              :disabled="free.busy"
              @click="toggle"
            >
              <span class="free-model-knob" aria-hidden="true"></span>
              <span class="free-model-switch-label">{{ free.isOn ? "已打开" : "已关闭" }}</span>
            </button>
            <button
              class="free-model-close assist-close"
              type="button"
              aria-label="关闭免费模型面板"
              @click="requestClose"
            >
              <AppIcon name="close" :size="16" />
            </button>
          </div>
        </header>

        <p v-if="free.notice" class="free-model-notice" role="status">{{ free.notice }}</p>

        <div class="free-model-body">
          <div v-if="!free.isOn" class="free-model-off">
            <div class="free-model-hero">
              <span class="free-model-hero-icon"><AppIcon name="model" :size="22" /></span>
              <h4>打开免费模型网关</h4>
              <p>
                开关打开后，写作轮改走本机免费模型网关；这一页同时会变成插件原版的 Our Free Model
                设置页——模型清单、聚合渠道、路由、数据看板与运行日志都在里面。
              </p>
              <button
                class="free-model-cta assist-primary"
                type="button"
                :disabled="free.busy"
                @click="toggle"
              >
                <AppIcon name="sparkles" :size="14" />
                <span>打开免费模型</span>
              </button>
            </div>
            <ul class="free-model-features">
              <li v-for="feature in features" :key="feature.title">
                <span class="free-model-feature-icon">
                  <AppIcon :name="feature.icon" :size="16" />
                </span>
                <div>
                  <strong>{{ feature.title }}</strong>
                  <span>{{ feature.desc }}</span>
                </div>
              </li>
            </ul>
          </div>

          <p v-if="free.isOn && mountError" class="free-model-error" role="alert">
            {{ mountError }}
          </p>
          <div v-show="free.isOn" ref="host" class="ofm-host"></div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

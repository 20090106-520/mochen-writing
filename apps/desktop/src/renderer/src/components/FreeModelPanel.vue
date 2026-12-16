<!-- 免费模型面板（2026-12-16）：原生移植自 DSH 插件 dsh-our-free-model 的 Our Free Model 设置页。

     【开关管什么】同时管三件事：起停 DSH 内核（本机网关就在它上面）、把写作轮切成免费模型 / 切回
     原来的模型、让下面这扇原生页面开始读数据。真身全在主进程 `dsh-free-model.ts`。
     【页面数据从哪来】不嵌 DSH 的 web 页面，也不让渲染层直接连插件接口：每个标签页读
     useFreeModelPageStore，它经主进程一条白名单代理通道去问插件的 `/api/our-free-model/*`。 -->
<script setup lang="ts">
import { computed, onUnmounted, ref, toRef, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import { useModalFocus } from "../composables/useModalFocus";
import { useFreeModelPageStore } from "../stores/useFreeModelPageStore";
import { useFreeModelStore } from "../stores/useFreeModelStore";
import { poolView } from "../utils/ofm-shapes";
import OfmFreeTab from "./free-model/OfmFreeTab.vue";
import OfmGatewayTab from "./free-model/OfmGatewayTab.vue";
import OfmLedgerTab from "./free-model/OfmLedgerTab.vue";
import OfmLogsTab from "./free-model/OfmLogsTab.vue";
import OfmPicksTab from "./free-model/OfmPicksTab.vue";
import OfmPlaceholderTab from "./free-model/OfmPlaceholderTab.vue";
import OfmSaverTab from "./free-model/OfmSaverTab.vue";
import OfmUpgradeTab from "./free-model/OfmUpgradeTab.vue";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

const free = useFreeModelStore();
const page = useFreeModelPageStore();

const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

type TabId =
  | "free"
  | "eac"
  | "channels"
  | "aggregate"
  | "workspace"
  | "extensions"
  | "saver"
  | "routing"
  | "ledger"
  | "logs"
  | "gateway"
  | "upgrade"
  | "picks"
  | "feedback";

interface TabDef {
  id: TabId;
  label: string;
  count: number | null;
}

const active = ref<TabId>("free");

const counts = computed(() => {
  const catalog = page.summary?.catalog ?? [];
  return {
    free: poolView(page.summary).total,
    eac: catalog.filter((m) => m.channel === "eac").length,
    aggregate: catalog.filter((m) => m.channel === "aggregate").length,
    workspace: catalog.filter((m) => m.channel === "subscription").length,
    extensions: page.summary?.extensions?.installed?.length ?? 0,
    routing: catalog.filter((m) => m.channel === "combo").length
  };
});

/** 与插件 `tabs` 同一顺序、同一名字；分区是否原生接入见下方各分支。 */
const tabs = computed<TabDef[]>(() => [
  { id: "free", label: "免费模型", count: counts.value.free },
  { id: "eac", label: "EAC 模型", count: counts.value.eac },
  { id: "channels", label: "EAC router", count: null },
  { id: "aggregate", label: "聚合渠道", count: counts.value.aggregate },
  { id: "workspace", label: "模型工作台（magpie）", count: counts.value.workspace },
  { id: "extensions", label: "OFM 渠道扩展", count: counts.value.extensions },
  { id: "saver", label: "省 Token", count: null },
  { id: "routing", label: "路由", count: counts.value.routing },
  { id: "ledger", label: "数据看板", count: null },
  { id: "logs", label: "运行日志", count: null },
  { id: "gateway", label: "网关设置", count: null },
  { id: "upgrade", label: "插件升级", count: null },
  { id: "picks", label: "推荐项目", count: null },
  { id: "feedback", label: "反馈与许愿", count: null }
]);

const placeholder = computed<{ title: string; sub: string; note: string }>(() => {
  switch (active.value) {
    case "eac":
      return {
        title: "EAC 模型",
        sub: "EAC 协付模型：按 EAC 账号授权与额度计费的另一条车道。",
        note:
          page.summary?.eacAuth?.available === false
            ? "当前运行环境里没有可用的 EAC 车道（eacAuth.available=false），所以这个分区是空的；免费模型不受影响。"
            : "EAC 的登录、授权与额度状态由插件的 EAC 引擎自己管，墨宸这一版没有原生接入它的授权流程；要管理 EAC 请到 DSH 的 Our Free Model 设置页。"
      };
    case "channels":
      return {
        title: "EAC router",
        sub: "把 EAC 渠道包里的多条渠道按统一入口放出来。",
        note: "EAC router 的渠道清单与启停由插件的渠道包引擎管理，墨宸暂未接入。"
      };
    case "aggregate":
      return {
        title: "聚合渠道",
        sub: "把多个外部渠道聚合进同一个模型清单。",
        note: "聚合渠道由插件独立引擎（aggregate）管理，墨宸暂未接入；免费模型清单与网关照常工作。"
      };
    case "workspace":
      return {
        title: "模型工作台（magpie）",
        sub: "订阅型模型的工作台与策略。",
        note: "模型工作台由插件的 magpie 独立引擎提供，墨宸暂未接入。"
      };
    case "extensions":
      return {
        title: "OFM 渠道扩展",
        sub: "给免费池挂额外渠道的扩展。",
        note: "渠道扩展的安装与自检由插件引擎负责，墨宸暂未接入。"
      };
    case "routing":
      return {
        title: "路由",
        sub: "免费模型之外的失败回退组合（combo）。",
        note: `路由（combo 组）由插件独立引擎管理，墨宸暂未接入；当前有 ${counts.value.routing} 个 combo 模型在清单里。`
      };
    case "feedback":
      return {
        title: "反馈与许愿",
        sub: "报告一个问题，或告诉作者你想要什么功能。",
        note: "反馈需要 GitHub 登录并直连作者的反馈服务；墨宸这一版没有接入登录，想反馈请到 DSH 的 Our Free Model 设置页或项目仓库提 issue。"
      };
    default:
      return { title: "", sub: "", note: "" };
  }
});

async function toggle(): Promise<void> {
  if (free.busy) return;
  await free.setOn(!free.isOn);
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    void free.refresh();
    if (free.isOn) void page.loadIfStale();
  },
  { immediate: true }
);

watch(
  () => free.isOn,
  (on) => {
    if (on) void page.load();
    else page.reset();
  }
);

onUnmounted(() => {
  page.reset();
});
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="free-model-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="free-model-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-model-title"
        tabindex="-1"
      >
        <header class="free-model-header">
          <div class="free-model-heading">
            <h3 id="free-model-title">免费模型</h3>
            <p>
              打开＝写作轮走本机免费模型网关；关掉＝网关停下、切回你原来的模型。下面直接是免费模型的原生设置页。
            </p>
          </div>
          <div class="free-model-actions">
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
              class="free-model-close"
              type="button"
              aria-label="关闭免费模型面板"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="14" />
            </button>
          </div>
        </header>

        <div class="free-model-bar">
          <span class="free-model-bar-label">网关地址</span>
          <code class="free-model-url">{{ free.baseUrl }}</code>
          <span class="free-model-bar-hint">不需要密钥；关掉开关这个地址就不再监听。</span>
        </div>

        <p v-if="free.notice" class="free-model-notice" role="status">{{ free.notice }}</p>

        <div v-if="free.isOn && page.error" class="free-model-error" role="alert">
          <span>{{ page.error }}</span>
          <button
            class="ofm-btn is-small"
            type="button"
            :disabled="page.loading"
            @click="page.load()"
          >
            重试
          </button>
        </div>

        <p v-if="free.isOn && page.notice" class="free-model-notice" role="status">
          {{ page.notice }}
        </p>

        <div class="free-model-body">
          <p v-if="!free.isOn" class="free-model-hint">
            开关关着：网关没起，写作轮用的是别的模型。打开开关后，这里直接就是免费模型的原生设置页——模型清单、省
            Token、数据看板、运行日志与网关都在这扇面板里。
          </p>
          <template v-else>
            <nav class="free-model-tabs" role="tablist" aria-label="免费模型页面分区">
              <button
                v-for="tab in tabs"
                :key="tab.id"
                class="free-model-tab"
                :class="{ 'is-active': active === tab.id }"
                type="button"
                role="tab"
                :aria-selected="active === tab.id"
                @click="active = tab.id"
              >
                {{ tab.label }}
                <span v-if="tab.count !== null" class="free-model-tab-count">{{ tab.count }}</span>
              </button>
            </nav>

            <div class="free-model-scroll" role="tabpanel">
              <OfmFreeTab v-if="active === 'free'" />
              <OfmSaverTab v-else-if="active === 'saver'" />
              <OfmLedgerTab v-else-if="active === 'ledger'" />
              <OfmLogsTab v-else-if="active === 'logs'" />
              <OfmGatewayTab v-else-if="active === 'gateway'" />
              <OfmUpgradeTab v-else-if="active === 'upgrade'" />
              <OfmPicksTab v-else-if="active === 'picks'" />
              <OfmPlaceholderTab
                v-else
                :title="placeholder.title"
                :sub="placeholder.sub"
                :note="placeholder.note"
              />
            </div>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

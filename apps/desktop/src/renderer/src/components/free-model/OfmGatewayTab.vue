<!-- 网关设置分区（2026-12-16）：原生移植自插件的「网关设置」标签页。
     上面是中继（/chan-gateway*），中间是自带网关状态，下面是接入客户端的地址与配置片段（/clients）。 -->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import { pillClass } from "../../utils/ofm-shapes";
import OfmSwitch from "./OfmSwitch.vue";
import { useCopy } from "./use-copy";

const page = useFreeModelPageStore();
const { tip, copy } = useCopy();

const busy = computed(() => page.busy !== "");
const summary = computed(() => page.summary);
const gateway = computed(() => page.gateway ?? {});
const relay = computed(() => gateway.value.relay ?? {});
const native = computed(() => gateway.value.gateway ?? {});
const clients = computed(() => page.clients ?? {});

const rPort = ref(18326);
const showKey = ref(false);

watch(
  () => page.gateway?.relay,
  (next) => {
    if (!next) return;
    rPort.value = next.port ?? 0;
  },
  { immediate: true }
);

const relayUrl = computed(() => {
  const raw = relay.value.host ?? "127.0.0.1";
  const host = raw === "0.0.0.0" || raw === "::" ? "<本机局域网 IP>" : raw;
  return `http://${host}:${relay.value.port ?? 0}/v1`;
});

const keyText = computed(() => {
  if (page.gatewayKey === "") return "点「显示」读取";
  return showKey.value ? page.gatewayKey : "••••••••••••••••";
});

async function toggleKey(): Promise<void> {
  if (!showKey.value && page.gatewayKey === "") await page.relayKey(false);
  showKey.value = !showKey.value;
}

function saveHost(event: Event): void {
  const host = (event.target as HTMLSelectElement).value;
  void page.applyRelay({ host });
}

function savePort(): void {
  const port = Number(rPort.value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    page.error = "中继端口要填 0–65535 的整数。";
    return;
  }
  void page.applyRelay({ port }, "中继端口已保存。");
}
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">渠道中继</h4>
        <span class="ofm-section-hint">
          把插件自带网关（OpenAI
          兼容）换个端口、换把钥匙再放出来：中继只放行模型接口（/v1/*），别的路径一律 404。
        </span>
      </div>
      <div class="ofm-card">
        <div class="ofm-pills">
          <span :class="pillClass(relay.running === true)">
            {{ relay.running === true ? "运行中" : "未运行" }}
          </span>
          <span class="ofm-pill is-muted"
            >监听 {{ relay.host ?? "127.0.0.1" }}:{{ relay.port ?? 0 }}</span
          >
          <span class="ofm-pill" :class="{ 'is-warn': relay.hasKey !== true }">
            密钥 {{ relay.hasKey === true ? "已存在" : "尚未生成" }}
          </span>
        </div>
        <div class="ofm-prefs-grid">
          <OfmSwitch
            :checked="relay.enabled === true"
            :disabled="busy"
            @toggle="page.applyRelay({ enabled: relay.enabled !== true })"
          >
            启用中继
          </OfmSwitch>
          <label class="ofm-field">
            监听地址
            <select
              class="ofm-select"
              :value="relay.host ?? '127.0.0.1'"
              :disabled="busy"
              @change="saveHost"
            >
              <option value="127.0.0.1">127.0.0.1（仅本机）</option>
              <option value="0.0.0.0">0.0.0.0（局域网）</option>
            </select>
          </label>
          <label class="ofm-field">
            端口
            <input
              v-model.number="rPort"
              class="ofm-input is-narrow"
              type="number"
              min="0"
              max="65535"
              step="1"
            />
          </label>
          <button class="ofm-btn is-primary" type="button" :disabled="busy" @click="savePort">
            应用端口
          </button>
        </div>
        <p v-if="relay.error" class="ofm-callout is-error">{{ relay.error }}</p>
        <p v-if="relay.running === true" class="ofm-callout">
          中继已监听 <code class="ofm-code">{{ relayUrl }}</code
          >。客户端填这个地址，Key 用下面的中继密钥。
        </p>
        <div class="ofm-code-row">
          <span class="ofm-note">中继密钥</span>
          <code class="ofm-code">{{ keyText }}</code>
          <button class="ofm-btn is-small" type="button" @click="toggleKey">
            {{ showKey ? "隐藏" : "显示" }}
          </button>
          <button
            class="ofm-btn is-small"
            type="button"
            :disabled="page.gatewayKey === ''"
            @click="copy(page.gatewayKey, '中继密钥')"
          >
            复制
          </button>
          <button
            class="ofm-btn is-small"
            type="button"
            :disabled="busy"
            @click="page.relayKey(true)"
          >
            {{ page.busy === "relay-key" ? "生成中…" : "轮换密钥" }}
          </button>
        </div>
        <p class="ofm-note">
          仅本机（127.0.0.1）只有这台机器能连；0.0.0.0 会让同一局域网里的设备也能用这把 Key 调模型。
        </p>
        <p v-if="tip" class="ofm-note" role="status">{{ tip }}</p>
      </div>
    </section>

    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">自带网关</h4>
        <span class="ofm-section-hint">
          中继把请求转给插件自带的本地网关；它的地址与 Key 由环境变量和钥匙文件决定。
        </span>
      </div>
      <div class="ofm-card">
        <div class="ofm-pills">
          <span class="ofm-pill is-muted">端口 {{ native.port ?? "—" }}</span>
          <span class="ofm-pill is-muted">
            Key
            {{
              native.keyFound === true
                ? native.keyFromEnv === true
                  ? "来自环境变量"
                  : "来自钥匙文件"
                : "未找到"
            }}
          </span>
          <span v-if="native.enabledByEnv === false" class="ofm-pill is-strong is-warn">
            已被环境变量停用
          </span>
        </div>
        <p v-if="native.keyPath" class="ofm-note">钥匙文件：{{ native.keyPath }}</p>
        <p v-if="summary?.channels?.state" class="ofm-note">
          渠道包状态：{{ summary.channels.state === "ready" ? "就绪" : summary.channels.state
          }}<template v-if="summary.channels.error"> · {{ summary.channels.error }}</template>
        </p>
      </div>
    </section>

    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">接入客户端</h4>
        <span class="ofm-section-hint">
          本地转发端口开起来之后，这里的地址、Key 与配置片段就能直接抄给别的工具用。
        </span>
      </div>
      <div v-if="clients.running !== true" class="ofm-callout is-error">
        转发端口未启用：先到「免费模型」页的「本地转发」打开端口，这里才会给出真实地址与 Key。
      </div>
      <template v-else>
        <div class="ofm-card">
          <div class="ofm-pills">
            <span class="ofm-pill is-strong is-ok">转发端口运行中</span>
            <span class="ofm-pill is-muted">可转发模型 {{ clients.models?.length ?? 0 }} 个</span>
          </div>
          <div class="ofm-code-row">
            <span class="ofm-note">本机地址</span>
            <code class="ofm-code">{{ clients.baseUrl }}</code>
            <button
              class="ofm-btn is-small"
              type="button"
              @click="copy(clients.baseUrl ?? '', '本机地址')"
            >
              复制
            </button>
          </div>
          <div v-if="clients.lanUrl" class="ofm-code-row">
            <span class="ofm-note">局域网地址</span>
            <code class="ofm-code">{{ clients.lanUrl }}</code>
            <button
              class="ofm-btn is-small"
              type="button"
              @click="copy(clients.lanUrl ?? '', '局域网地址')"
            >
              复制
            </button>
          </div>
          <p v-if="tip" class="ofm-note" role="status">{{ tip }}</p>
        </div>
        <div class="ofm-snippet-grid">
          <div v-for="snippet in clients.snippets ?? []" :key="snippet.id" class="ofm-snippet">
            <div class="ofm-snippet-head">
              <span class="ofm-snippet-name">{{ snippet.name }}</span>
              <button
                class="ofm-btn is-small"
                type="button"
                @click="copy(snippet.body, `${snippet.name} 配置`)"
              >
                复制
              </button>
            </div>
            <pre>{{ snippet.body }}</pre>
          </div>
        </div>
      </template>
    </section>
  </div>
</template>

<!-- 免费模型分区（2026-12-16）：原生移植自插件的「免费模型」标签页。
     水位、模型清单（可选 / 地区受限 / 未公开）、插件设置、本地转发与局域网访问都在这一页；
     数据经 useFreeModelPageStore 走主进程代理读插件后端，改一个开关就是一次 POST /settings。 -->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import {
  badgeClass,
  badgeTextOf,
  formatTime,
  kilo,
  pillClass,
  poolView,
  stateOf,
  tankClass,
  type OfmForward,
  type OfmForwardLan,
  type OfmModel,
  type OfmSettings
} from "../../utils/ofm-shapes";
import OfmSwitch from "./OfmSwitch.vue";
import { useCopy } from "./use-copy";

const page = useFreeModelPageStore();
const { tip, copy } = useCopy();

const summary = computed(() => page.summary);
const settings = computed<OfmSettings>(() => summary.value?.settings ?? {});
const forward = computed<OfmForward>(() => settings.value.forward ?? {});
const lan = computed<OfmForwardLan>(() => forward.value.lan ?? {});
const pool = computed(() => poolView(page.summary));

const busy = computed(() => page.busy !== "");

const egressText = computed(() => {
  const egress = summary.value?.egress;
  if (!egress?.ip) return "未知";
  return egress.country ? `${egress.ip} · ${egress.country}` : egress.ip;
});

const probedText = computed(() =>
  summary.value?.probedAt ? formatTime(summary.value.probedAt) : "尚未探测"
);

const laneNote = computed(() => {
  const lane = summary.value?.lane;
  if (!lane) return "";
  if (lane.state === undefined || lane.state === "" || lane.state === "ok") return "";
  return lane.message || lane.state;
});

const stats = computed(() => {
  const counts = pool.value.counts;
  return [
    { key: "available", label: "可用", value: counts.available, hot: false },
    { key: "region", label: "地区受限", value: counts["region-blocked"], hot: false },
    { key: "unavailable", label: "暂不可用", value: counts.unavailable, hot: false },
    { key: "throttled", label: "限流", value: counts.throttled, hot: counts.throttled > 0 },
    { key: "unknown", label: "未探测", value: counts.unknown, hot: false }
  ];
});

/** 与插件同一分组口径：可选（带 pinned 优先）/ 地区受限 / 未公开。 */
const groups = computed(() => {
  const lead = (list: OfmModel[]) =>
    [...list].sort((a, b) => (b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0));
  const rows = pool.value.rows;
  const out: Array<{ key: string; title: string; hint: string; list: OfmModel[] }> = [];
  const selectable = lead(rows.filter((m) => m.route === "our-free-model"));
  const region = lead(rows.filter((m) => m.route === "our-free-model-region"));
  const unlisted = lead(
    rows.filter((m) => m.route !== "our-free-model" && m.route !== "our-free-model-region")
  );
  if (selectable.length > 0) {
    out.push({ key: "selectable", title: "可选模型", hint: "", list: selectable });
  }
  if (region.length > 0) {
    out.push({
      key: "region",
      title: "地区受限",
      hint: "该模型按出口地区放行。开启网络代理后，插件会在下一次探测自动把它移入可用分组。",
      list: region
    });
  }
  if (unlisted.length > 0) {
    out.push({ key: "unlisted", title: "未公开模型", hint: "", list: unlisted });
  }
  return out;
});

function detailOf(model: OfmModel): string {
  if (model.availabilitySource === "listing") {
    return "来自渠道目录，未做逐模型推理测试；不代表对话或工具调用成功。";
  }
  const state = stateOf(model);
  if (state === "available") return "";
  if (state === "unknown") return "尚未探测，默认保持可达。";
  if (state === "region-blocked") {
    return "该模型按出口地区放行。开启网络代理后，插件会在下一次探测自动把它移入可用分组。";
  }
  if (state === "unavailable") {
    return (
      model.detail ||
      "探测显示网关点名了它却不路由它，因此已从模型选择器中移除；某一次探测重新通过，它会自己回来。"
    );
  }
  return model.detail || "";
}

function apply(patch: Record<string, unknown>, done?: string): Promise<void> {
  return page.applySettings(patch, done);
}

function toggleHidden(model: OfmModel): void {
  const ids = settings.value.hiddenModelIds ?? [];
  const next = ids.includes(model.id) ? ids.filter((id) => id !== model.id) : [...ids, model.id];
  void apply(
    { hiddenModelIds: next },
    model.hiddenByUser === true ? `已恢复显示 ${model.name}。` : `已隐藏 ${model.name}。`
  );
}

/* ── 插件设置与转发里需要落地的输入框 ───────────────────────────────────── */
const interval = ref(15);
const maxTokens = ref(32768);
const fHost = ref("127.0.0.1");
const fPort = ref(18899);
const lanPort = ref(0);

watch(
  () => page.summary?.settings,
  (next) => {
    if (!next) return;
    interval.value = next.probeIntervalMinutes ?? 15;
    maxTokens.value = next.defaultMaxTokens ?? 32768;
    const f = next.forward ?? {};
    fHost.value = f.host ?? "127.0.0.1";
    fPort.value = f.port ?? 18899;
    lanPort.value = f.lan?.port ?? 0;
  },
  { immediate: true }
);

function saveNumbers(): void {
  const minutes = Number(interval.value);
  const tokens = Number(maxTokens.value);
  if (!Number.isFinite(minutes) || minutes < 0) {
    page.error = "自动刷新间隔要填 0 或更大的整数（分钟）。";
    return;
  }
  if (!Number.isFinite(tokens) || tokens < 0) {
    page.error = "单次输出上限要填 0 或更大的整数（token）。";
    return;
  }
  void apply({
    probeIntervalMinutes: Math.round(minutes),
    defaultMaxTokens: Math.round(tokens)
  });
}

/* ── 本地转发 ──────────────────────────────────────────────────────────── */
const showForwardKey = ref(false);
const showLanKey = ref(false);

const forwardUrl = computed(
  () =>
    `http://${forward.value.host ?? "127.0.0.1"}:${forward.value.actualPort || forward.value.port || 0}/v1`
);

const forwardKeyText = computed(() => {
  if (page.forwardKey === "") return "尚未生成：启用转发端口或点「重新生成 Key」";
  return showForwardKey.value ? page.forwardKey : "••••••••••••••••";
});

const lanKeyText = computed(() => {
  if (page.lanKey === "") return "尚未生成：点「重新生成 Key」生成局域网 Key";
  return showLanKey.value ? page.lanKey : "••••••••••••••••";
});

const lanUrl = computed(() => {
  const addresses = lan.value.addresses ?? [];
  if (lan.value.running !== true || addresses.length === 0) return "";
  const port = lan.value.actualPort || lan.value.port || 0;
  return `http://${addresses[0]}:${port}/v1`;
});

const curlExample = computed(() =>
  [
    `curl ${forwardUrl.value}/chat/completions \\`,
    `  -H "authorization: Bearer ${page.forwardKey || "<转发 Key>"}" \\`,
    `  -H "content-type: application/json" \\`,
    `  -d '{"model":"big-pickle","messages":[{"role":"user","content":"hi"}]}'`
  ].join("\n")
);

function applyForward(patch: Record<string, unknown>, done = "转发设置已保存。"): Promise<void> {
  return page.applySettings({ forward: patch }, done);
}

function saveForward(): void {
  const port = Number(fPort.value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    page.error = "转发端口要填 1–65535 的整数。";
    return;
  }
  const host = fHost.value.trim() || "127.0.0.1";
  void applyForward({ host, port });
}

function saveLan(): void {
  const port = Number(lanPort.value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    page.error = "局域网端口要填 0–65535 的整数（0＝让系统挑一个空闲端口）。";
    return;
  }
  void applyForward({ lan: { enabled: lan.value.enabled === true, port } }, "局域网设置已保存。");
}

async function toggleForwardKey(): Promise<void> {
  if (!showForwardKey.value && page.forwardKey === "") await page.forwardKeyAction(false);
  showForwardKey.value = !showForwardKey.value;
}

async function toggleLanKey(): Promise<void> {
  if (!showLanKey.value && page.lanKey === "") await page.lanKeyAction(false);
  showLanKey.value = !showLanKey.value;
}
</script>

<template>
  <div class="ofm-page">
    <p v-if="!summary" class="ofm-loading">
      {{
        page.loading ? "正在读取免费模型数据…" : "还没读到免费模型数据：点上面的「重试」或稍等。"
      }}
    </p>
    <template v-else>
      <section class="ofm-hero">
        <div class="ofm-hero-head">
          <div class="ofm-hero-side">
            <h4 class="ofm-hero-title">免费模型</h4>
            <p class="ofm-hero-sub">
              匿名免费与 Kilo 模型统一展示：水位表示可选比例，实测状态单独显示。
            </p>
          </div>
          <div class="ofm-pills">
            <span :class="pillClass(settings.enabled !== false)">
              {{ settings.enabled !== false ? "已启用" : "已停用" }}
            </span>
            <span v-if="summary.bun === false" class="ofm-pill is-strong is-warn"
              >未检测到 bun</span
            >
            <span class="ofm-pill is-muted">出口 {{ egressText }}</span>
            <span class="ofm-pill is-muted">最近探测 {{ probedText }}</span>
            <span v-if="summary.version" class="ofm-pill is-muted"
              >插件 v{{ summary.version }}</span
            >
          </div>
        </div>

        <div class="ofm-hero-body">
          <div class="ofm-hero-side">
            <div class="ofm-tank" :class="tankClass(pool.level)">
              <div
                class="ofm-tank-fill"
                :style="{ height: `${pool.pct === null ? 0 : pool.pct}%` }"
              ></div>
              <span class="ofm-tank-label">
                免费池可选占比 {{ pool.pct === null ? "—" : `${pool.pct}%` }}
              </span>
            </div>
            <p class="ofm-note">
              水位 = 未受限可选模型 /
              总数（selectable/total）：可用与未探测都算可选，受阻与隐藏不算。
            </p>
          </div>

          <div class="ofm-hero-side">
            <div class="ofm-pool-stats">
              <div
                v-for="item in stats"
                :key="item.key"
                class="ofm-stat"
                :class="{ 'is-hot': item.hot }"
              >
                <b>{{ item.value }}</b>
                <span>{{ item.label }}</span>
              </div>
            </div>
            <p class="ofm-note">
              匿名免费 {{ pool.anonymous }} 个 · Kilo {{ pool.kilo }} 个 · 共
              {{ pool.total }} 个免费池模型，其中当前可选
              {{ pool.selectable }} 个。受阻模型不抬高水位；下一次探测通过后它会自己回来。
            </p>
            <p v-if="laneNote" class="ofm-note">上游车道：{{ laneNote }}</p>
            <div class="ofm-actions-row">
              <button
                class="ofm-btn is-primary"
                type="button"
                :disabled="busy"
                @click="page.runCatalog('/refresh')"
              >
                {{ page.busy === "/refresh" ? "刷新中…" : "刷新清单" }}
              </button>
              <button
                class="ofm-btn"
                type="button"
                :disabled="busy"
                @click="page.runCatalog('/reprobe')"
              >
                {{ page.busy === "/reprobe" ? "探测中…" : "重新探测" }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="ofm-section">
        <div class="ofm-section-head">
          <h4 class="ofm-section-title">模型清单</h4>
          <span class="ofm-section-hint">
            共 {{ pool.total }} 个免费池模型；点「测一次」会真的发一条最短请求，可能要等几十秒。
          </span>
        </div>
        <div v-for="group in groups" :key="group.key" class="ofm-roster-group">
          <div class="ofm-roster-head">
            <span class="ofm-roster-title">{{ group.title }}（{{ group.list.length }}）</span>
            <span v-if="group.hint" class="ofm-roster-hint">{{ group.hint }}</span>
          </div>
          <div class="ofm-model-grid">
            <article
              v-for="model in group.list"
              :key="model.id"
              class="ofm-model-card"
              :class="{ 'is-hidden': model.hiddenByUser === true }"
            >
              <div class="ofm-model-head">
                <div class="ofm-model-titles">
                  <span class="ofm-model-name" :title="model.name">{{ model.name }}</span>
                  <span class="ofm-model-id" :title="model.id">{{ model.id }}</span>
                </div>
                <span :class="badgeClass(stateOf(model))" :title="model.detail || undefined">
                  {{ badgeTextOf(model) }}
                </span>
              </div>
              <div class="ofm-tags">
                <span
                  v-if="model.channel === 'kilo'"
                  class="ofm-tag"
                  title="Kilo 渠道 · 免费池（prompt 可能被上游记录用于改进服务，勿发送敏感内容）"
                  >Kilo</span
                >
                <span v-if="model.pinned === true" class="ofm-tag">推荐</span>
                <span v-if="model.hiddenByUser === true" class="ofm-tag">已隐藏</span>
                <span class="ofm-tag">{{ model.vision ? "视觉" : "纯文本" }}</span>
                <span v-if="model.reasoning" class="ofm-tag">可调思考</span>
                <span class="ofm-tag">上下文 {{ kilo(model.contextWindow) }}</span>
                <span class="ofm-tag">最长输出 {{ kilo(model.maxOutput) }}</span>
              </div>
              <p v-if="detailOf(model)" class="ofm-model-detail" :title="model.detail || undefined">
                {{ detailOf(model) }}
              </p>
              <div class="ofm-model-actions">
                <button
                  class="ofm-btn is-small"
                  type="button"
                  :disabled="busy"
                  @click="page.bench(model.id)"
                >
                  {{ page.busy === `bench:${model.id}` ? "测量中…" : "测一次" }}
                </button>
                <button
                  class="ofm-btn is-small is-ghost"
                  type="button"
                  :disabled="busy"
                  @click="toggleHidden(model)"
                >
                  {{ model.hiddenByUser === true ? "恢复显示" : "隐藏" }}
                </button>
              </div>
            </article>
          </div>
        </div>
        <p v-if="groups.length === 0" class="ofm-empty">
          免费池里还没有模型：点「刷新清单」拉一次。
        </p>
      </section>

      <section class="ofm-section">
        <div class="ofm-section-head">
          <h4 class="ofm-section-title">插件设置</h4>
          <span class="ofm-section-hint">改动随点随存，写进插件自己的设置文件。</span>
        </div>
        <div class="ofm-card">
          <div class="ofm-prefs-grid">
            <OfmSwitch
              :checked="settings.enabled !== false"
              :disabled="busy"
              @toggle="apply({ enabled: settings.enabled === false })"
            >
              启用免费模型
            </OfmSwitch>
            <OfmSwitch
              :checked="settings.exposeRegionModels !== false"
              :disabled="busy"
              @toggle="apply({ exposeRegionModels: settings.exposeRegionModels === false })"
            >
              展示地区受限模型
            </OfmSwitch>
            <OfmSwitch
              :checked="settings.hideFreeModels === true"
              :disabled="busy"
              @toggle="apply({ hideFreeModels: settings.hideFreeModels !== true })"
            >
              隐藏匿名与 Kilo 免费模型
            </OfmSwitch>
            <OfmSwitch
              :checked="settings.hideEacModels === true"
              :disabled="busy"
              @toggle="apply({ hideEacModels: settings.hideEacModels !== true })"
            >
              隐藏 EAC 模型
            </OfmSwitch>
          </div>
          <p class="ofm-note">
            隐藏仅影响模型选择器和网关清单，不影响历史会话；仍可在这里恢复显示。
          </p>
          <div class="ofm-actions-row">
            <label class="ofm-field">
              自动刷新间隔（分钟）
              <input
                v-model.number="interval"
                class="ofm-input is-narrow"
                type="number"
                min="0"
                step="1"
              />
            </label>
            <label class="ofm-field">
              单次输出上限（token）
              <input
                v-model.number="maxTokens"
                class="ofm-input is-narrow"
                type="number"
                min="0"
                step="1024"
              />
            </label>
            <button class="ofm-btn is-primary" type="button" :disabled="busy" @click="saveNumbers">
              应用
            </button>
          </div>
          <div class="ofm-pills">
            <span class="ofm-pill is-muted">当前出口 {{ egressText }}</span>
            <span class="ofm-pill is-muted">最近探测 {{ probedText }}</span>
            <span class="ofm-pill is-muted">插件版本 {{ summary.version ?? "—" }}</span>
          </div>
        </div>
      </section>

      <section class="ofm-section">
        <div class="ofm-section-head">
          <h4 class="ofm-section-title">本地转发</h4>
          <span class="ofm-section-hint">
            把免费模型以 OpenAI / Anthropic 兼容接口开在本机，给别的工具用。
          </span>
        </div>
        <div class="ofm-card">
          <div class="ofm-prefs-grid">
            <OfmSwitch
              :checked="forward.enabled === true"
              :disabled="busy"
              @toggle="applyForward({ enabled: forward.enabled !== true })"
            >
              启用转发端口
            </OfmSwitch>
            <label class="ofm-field">
              监听地址
              <input v-model.trim="fHost" class="ofm-input" type="text" spellcheck="false" />
            </label>
            <label class="ofm-field">
              端口
              <input
                v-model.number="fPort"
                class="ofm-input is-narrow"
                type="number"
                min="1"
                max="65535"
                step="1"
              />
            </label>
            <button class="ofm-btn is-primary" type="button" :disabled="busy" @click="saveForward">
              应用
            </button>
          </div>
          <p class="ofm-note">
            转发端口只允许绑定本机回环地址（127.0.0.1）；要让别的设备连进来用下面的「局域网访问」。
          </p>
          <div class="ofm-pills">
            <span :class="pillClass(forward.running === true)">
              {{ forward.running === true ? "运行中" : "未运行" }}
            </span>
            <code v-if="forward.running === true" class="ofm-code">{{ forwardUrl }}</code>
            <button
              v-if="forward.running === true"
              class="ofm-btn is-small"
              type="button"
              @click="copy(forwardUrl, '转发地址')"
            >
              复制地址
            </button>
          </div>
          <p v-if="forward.error" class="ofm-callout is-error">{{ forward.error }}</p>
          <p v-if="forward.notice" class="ofm-note">{{ forward.notice }}</p>

          <div class="ofm-code-row">
            <span class="ofm-note">转发 Key</span>
            <code class="ofm-code">{{ forwardKeyText }}</code>
            <button class="ofm-btn is-small" type="button" @click="toggleForwardKey">
              {{ showForwardKey ? "隐藏" : "显示" }}
            </button>
            <button
              class="ofm-btn is-small"
              type="button"
              :disabled="page.forwardKey === ''"
              @click="copy(page.forwardKey, '转发 Key')"
            >
              复制
            </button>
            <button
              class="ofm-btn is-small"
              type="button"
              :disabled="busy"
              @click="page.forwardKeyAction(true)"
            >
              {{ page.busy === "forward-key" ? "生成中…" : "重新生成 Key" }}
            </button>
          </div>

          <div class="ofm-snippet">
            <div class="ofm-snippet-head">
              <span class="ofm-snippet-name">curl 调用示例</span>
              <button class="ofm-btn is-small" type="button" @click="copy(curlExample, '调用示例')">
                复制
              </button>
            </div>
            <pre>{{ curlExample }}</pre>
          </div>

          <div class="ofm-roster-head">
            <span class="ofm-roster-title">局域网访问</span>
            <span class="ofm-roster-hint">让同一局域网里的其它设备也能用这个转发端口。</span>
          </div>
          <div class="ofm-prefs-grid">
            <OfmSwitch
              :checked="lan.enabled === true"
              :disabled="busy"
              @toggle="
                applyForward(
                  { lan: { enabled: lan.enabled !== true, port: Number(lanPort) || 0 } },
                  '局域网设置已保存。'
                )
              "
            >
              允许局域网内其它设备连接
            </OfmSwitch>
            <label class="ofm-field">
              局域网端口（0＝自动）
              <input
                v-model.number="lanPort"
                class="ofm-input is-narrow"
                type="number"
                min="0"
                max="65535"
                step="1"
              />
            </label>
            <button class="ofm-btn" type="button" :disabled="busy" @click="saveLan">
              应用局域网设置
            </button>
          </div>
          <p class="ofm-callout">
            开启后，能连到这台机器的任何人都可以用这个 Key
            花掉本机的免费额度；只在自己信得过的网络里打开。
          </p>
          <p v-if="lan.error" class="ofm-callout is-error">{{ lan.error }}</p>
          <div class="ofm-pills">
            <span :class="pillClass(lan.running === true)">
              {{ lan.running === true ? "局域网监听中" : "局域网未监听" }}
            </span>
            <code v-if="lanUrl" class="ofm-code">{{ lanUrl }}</code>
            <button
              v-if="lanUrl"
              class="ofm-btn is-small"
              type="button"
              @click="copy(lanUrl, '局域网地址')"
            >
              复制地址
            </button>
            <span v-else-if="lan.enabled === true && lan.running !== true" class="ofm-note">
              {{
                (lan.addresses ?? []).length === 0
                  ? "没有检测到局域网 IPv4 地址。"
                  : "还没开始监听，点「应用局域网设置」再试。"
              }}
            </span>
          </div>
          <div class="ofm-code-row">
            <span class="ofm-note">局域网 Key</span>
            <code class="ofm-code">{{ lanKeyText }}</code>
            <button class="ofm-btn is-small" type="button" @click="toggleLanKey">
              {{ showLanKey ? "隐藏" : "显示" }}
            </button>
            <button
              class="ofm-btn is-small"
              type="button"
              :disabled="page.lanKey === ''"
              @click="copy(page.lanKey, '局域网 Key')"
            >
              复制
            </button>
            <button
              class="ofm-btn is-small"
              type="button"
              :disabled="busy"
              @click="page.lanKeyAction(true)"
            >
              {{ page.busy === "lan-key" ? "生成中…" : "重新生成 Key" }}
            </button>
          </div>
          <p v-if="tip" class="ofm-note" role="status">{{ tip }}</p>
        </div>
      </section>
    </template>
  </div>
</template>

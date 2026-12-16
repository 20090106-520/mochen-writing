<!-- 数据看板分区（2026-12-16）：原生移植自插件的「数据看板」标签页。
     数据只读 /stats：今日看 days 里当天那行，全部历史看 grand 与 models。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import {
  ORIGIN_LABELS,
  badgeClass,
  fmtInt,
  fmtMs,
  fmtPct,
  fmtTps,
  formatTime,
  type OfmDay,
  type OfmModelStat,
  type OfmSample
} from "../../utils/ofm-shapes";

const page = useFreeModelPageStore();
const stats = computed(() => page.stats ?? {});

type Scope = "today" | "all";
const SCOPES: Array<{ id: Scope; label: string }> = [
  { id: "today", label: "今日" },
  { id: "all", label: "全部历史" }
];
const scope = ref<Scope>("today");

function dayKeyOf(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const todayKey = computed(() => dayKeyOf(Date.now()));

interface Totals {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  calls: number;
  failed: number;
}
const EMPTY: Totals = { input: 0, output: 0, reasoning: 0, cacheRead: 0, calls: 0, failed: 0 };

/** 今日那一行（days 里 day 等于本地日期）；没有就是空的。 */
const todayDay = computed<OfmDay | undefined>(() =>
  (stats.value.days ?? []).find((d) => d.day === todayKey.value)
);

function fromModels(rows: Array<Partial<OfmModelStat>>): Totals {
  const out = { ...EMPTY };
  for (const row of rows) {
    out.input += row.input ?? 0;
    out.output += row.output ?? 0;
    out.reasoning += row.reasoning ?? 0;
    out.cacheRead += row.cacheRead ?? 0;
    out.calls += row.calls ?? 0;
    out.failed += row.failed ?? 0;
  }
  return out;
}

const grandTotals = computed<Totals>(() => {
  const g = stats.value.grand ?? {};
  return {
    input: g.input ?? 0,
    output: g.output ?? 0,
    reasoning: g.reasoning ?? 0,
    cacheRead: 0,
    calls: g.calls ?? 0,
    failed: g.failed ?? 0
  };
});

const scopeTotals = computed<Totals>(() =>
  scope.value === "today" ? fromModels(todayDay.value?.models ?? []) : grandTotals.value
);

function tokensOf(t: Totals): number {
  return t.input + t.output + t.reasoning;
}

const successText = computed(() =>
  fmtPct(scopeTotals.value.calls - scopeTotals.value.failed, scopeTotals.value.calls)
);

interface ModelRow {
  key: string;
  name: string;
  model: string;
  calls: number;
  failed: number;
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  avgTtftMs: number | null;
  tps: number | null;
}

const modelRows = computed<ModelRow[]>(() => {
  if (scope.value === "today") {
    return (todayDay.value?.models ?? []).map((m) => ({
      key: m.model,
      name: m.model,
      model: m.model,
      calls: m.calls,
      failed: m.failed,
      input: m.input,
      output: m.output,
      reasoning: m.reasoning ?? 0,
      cacheRead: m.cacheRead ?? 0,
      avgTtftMs: null,
      tps: null
    }));
  }
  return (stats.value.models ?? []).map((m) => ({
    key: m.model,
    name: m.name || m.model,
    model: m.model,
    calls: m.calls,
    failed: m.failed,
    input: m.input,
    output: m.output,
    reasoning: m.reasoning ?? 0,
    cacheRead: m.cacheRead ?? 0,
    avgTtftMs: m.avgTtftMs ?? null,
    tps: m.tps ?? null
  }));
});

const dayRows = computed(() =>
  [...(stats.value.days ?? [])].reverse().map((d) => {
    const t = fromModels(d.models ?? []);
    return { day: d.day, total: d.total, calls: t.calls, failed: t.failed, tokens: tokensOf(t) };
  })
);

const lastSample = computed<OfmSample | null>(() => {
  const samples = stats.value.samples ?? [];
  return samples.length > 0 ? samples[samples.length - 1] : null;
});
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-hero">
      <div class="ofm-hero-head">
        <div class="ofm-hero-side">
          <h4 class="ofm-hero-title">数据看板</h4>
          <p class="ofm-hero-sub">
            按本机统计记录汇总：今日与全部历史的消耗、请求成功率，以及每个模型的表现。
          </p>
        </div>
        <div class="ofm-pills">
          <span class="ofm-pill is-muted">请求 {{ fmtInt(scopeTotals.calls) }} 次</span>
          <span class="ofm-pill is-muted">失败 {{ fmtInt(scopeTotals.failed) }} 次</span>
          <span class="ofm-pill is-muted">成功率 {{ successText }}</span>
        </div>
      </div>
      <div class="ofm-toolbar">
        <div class="ofm-seg" role="tablist" aria-label="统计范围">
          <button
            v-for="opt in SCOPES"
            :key="opt.id"
            type="button"
            :class="{ 'is-on': scope === opt.id }"
            @click="scope = opt.id"
          >
            {{ opt.label }}
          </button>
        </div>
        <span class="ofm-logs-meta">
          {{ scope === "today" ? `今日 = ${todayKey}` : "全部历史 = 统计文件里保留的所有天" }}
        </span>
      </div>
    </section>

    <div class="ofm-kpis">
      <div class="ofm-kpi">
        <span class="ofm-kpi-label">范围内消耗 Token</span>
        <span class="ofm-kpi-value">{{ fmtInt(tokensOf(scopeTotals)) }}</span>
        <span class="ofm-kpi-sub">
          输入 {{ fmtInt(scopeTotals.input) }} · 输出 {{ fmtInt(scopeTotals.output) }} · 思考
          {{ fmtInt(scopeTotals.reasoning) }}
        </span>
      </div>
      <div class="ofm-kpi">
        <span class="ofm-kpi-label">累计消耗 Token（全部历史）</span>
        <span class="ofm-kpi-value">{{ fmtInt(tokensOf(grandTotals)) }}</span>
        <span class="ofm-kpi-sub">统计文件里保留的全部记录</span>
      </div>
      <div class="ofm-kpi">
        <span class="ofm-kpi-label">请求数与成功率</span>
        <span class="ofm-kpi-value">{{ successText }}</span>
        <span class="ofm-kpi-sub">
          请求 {{ fmtInt(scopeTotals.calls) }} 次 · 失败 {{ fmtInt(scopeTotals.failed) }} 次
        </span>
      </div>
      <div class="ofm-kpi">
        <span class="ofm-kpi-label">上下文缓存读取</span>
        <span class="ofm-kpi-value">{{ fmtInt(scopeTotals.cacheRead) }}</span>
        <span class="ofm-kpi-sub">全部历史合计 {{ fmtInt(grandTotals.cacheRead) }}</span>
      </div>
    </div>

    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">模型表现</h4>
        <span class="ofm-section-hint">
          {{
            scope === "today" ? "今日各模型的请求与消耗" : "全部历史：请求、失败、消耗与平均速度"
          }}
        </span>
      </div>
      <div v-if="modelRows.length > 0" class="ofm-table-wrap">
        <table class="ofm-table">
          <thead>
            <tr>
              <th>模型</th>
              <th class="ofm-num">请求</th>
              <th class="ofm-num">失败</th>
              <th class="ofm-num">输入</th>
              <th class="ofm-num">输出</th>
              <th class="ofm-num">思考</th>
              <th class="ofm-num">缓存读</th>
              <th class="ofm-num">平均首帧</th>
              <th class="ofm-num">生成速度</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in modelRows" :key="row.key">
              <td>
                <div class="ofm-model-titles">
                  <span class="ofm-model-name">{{ row.name }}</span>
                  <span v-if="row.name !== row.model" class="ofm-model-id">{{ row.model }}</span>
                </div>
              </td>
              <td class="ofm-num">{{ fmtInt(row.calls) }}</td>
              <td class="ofm-num">{{ fmtInt(row.failed) }}</td>
              <td class="ofm-num">{{ fmtInt(row.input) }}</td>
              <td class="ofm-num">{{ fmtInt(row.output) }}</td>
              <td class="ofm-num">{{ fmtInt(row.reasoning) }}</td>
              <td class="ofm-num">{{ fmtInt(row.cacheRead) }}</td>
              <td class="ofm-num">{{ fmtMs(row.avgTtftMs) }}</td>
              <td class="ofm-num">{{ fmtTps(row.tps) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="ofm-empty">这个范围内还没有模型请求记录。</p>
    </section>

    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">按日汇总</h4>
        <span class="ofm-section-hint">最新一天排在最上面；统计只留最近窗口，旧日子会被滚掉。</span>
      </div>
      <div v-if="dayRows.length > 0" class="ofm-table-wrap">
        <table class="ofm-table">
          <thead>
            <tr>
              <th>日期</th>
              <th class="ofm-num">Token</th>
              <th class="ofm-num">请求</th>
              <th class="ofm-num">失败</th>
              <th class="ofm-num">总数</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in dayRows" :key="row.day">
              <td>{{ row.day }}</td>
              <td class="ofm-num">{{ fmtInt(row.tokens) }}</td>
              <td class="ofm-num">{{ fmtInt(row.calls) }}</td>
              <td class="ofm-num">{{ fmtInt(row.failed) }}</td>
              <td class="ofm-num">{{ fmtInt(row.total) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="ofm-empty">还没有按日统计。</p>
    </section>

    <section v-if="lastSample" class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">最近一回合</h4>
        <span class="ofm-section-hint">{{ formatTime(lastSample.at) }}</span>
      </div>
      <div class="ofm-last-strip">
        <span>{{ lastSample.model }}</span>
        <span v-if="lastSample.origin" class="ofm-pill is-muted">
          {{ ORIGIN_LABELS[lastSample.origin] ?? lastSample.origin }}
        </span>
        <span>输入 {{ fmtInt(lastSample.input) }} · 输出 {{ fmtInt(lastSample.output) }}</span>
        <span>首帧 {{ fmtMs(lastSample.ttftMs) }}</span>
        <span>速度 {{ fmtTps(lastSample.tps) }}</span>
        <span :class="badgeClass(lastSample.ok ? 'available' : 'unavailable')">
          {{ lastSample.ok ? "成功" : "失败" }}
        </span>
        <span v-if="!lastSample.ok && lastSample.detail" class="ofm-note">
          {{ lastSample.code ? `${lastSample.code} · ` : "" }}{{ lastSample.detail }}
        </span>
      </div>
    </section>
  </div>
</template>

<!-- 运行日志分区（2026-12-16）：原生移植自插件的「运行日志」标签页。
     逐条展示 /stats 的 samples（插件给的是升序，这里倒过来最新在前）；分页与自动刷新都在本页。 -->
<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import {
  ORIGIN_LABELS,
  badgeClass,
  fmtInt,
  fmtMs,
  fmtTps,
  formatTime,
  type OfmSample
} from "../../utils/ofm-shapes";
import OfmSwitch from "./OfmSwitch.vue";

const page = useFreeModelPageStore();

const PAGE_SIZES = [10, 20, 50, 100] as const;
const AUTO_REFRESH_MS = 10_000;

const pageSize = ref<number>(20);
const pageNo = ref(1);
const autoRefresh = ref(false);

const samples = computed<OfmSample[]>(() => [...(page.stats?.samples ?? [])].reverse());
const pageCount = computed(() => Math.max(1, Math.ceil(samples.value.length / pageSize.value)));
const pageRows = computed(() =>
  samples.value.slice((pageNo.value - 1) * pageSize.value, pageNo.value * pageSize.value)
);

watch([pageSize, () => samples.value.length], () => {
  if (pageNo.value > pageCount.value) pageNo.value = pageCount.value;
  if (pageNo.value < 1) pageNo.value = 1;
});

let timer: ReturnType<typeof setInterval> | null = null;

function stopTimer(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

watch(autoRefresh, (on) => {
  stopTimer();
  if (!on) return;
  timer = setInterval(() => void page.reloadStats(), AUTO_REFRESH_MS);
});

onUnmounted(stopTimer);

function detailText(row: OfmSample): string {
  const head = [row.code, row.status === undefined ? "" : String(row.status)]
    .filter(Boolean)
    .join(" · ");
  const detail = row.detail ?? "";
  if (head && detail) return `${head} · ${detail}`;
  return head || detail || "—";
}

function prevPage(): void {
  if (pageNo.value > 1) pageNo.value -= 1;
}

function nextPage(): void {
  if (pageNo.value < pageCount.value) pageNo.value += 1;
}
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">运行日志</h4>
        <span class="ofm-section-hint">
          逐条请求记录：哪条成功、失败在哪个状态码、花了多久。逐条日志保留最近窗口，旧记录会被滚掉。
        </span>
      </div>

      <div class="ofm-toolbar">
        <div class="ofm-seg" role="tablist" aria-label="每页条数">
          <button
            v-for="size in PAGE_SIZES"
            :key="size"
            type="button"
            :class="{ 'is-on': pageSize === size }"
            @click="
              pageSize = size;
              pageNo = 1;
            "
          >
            {{ size }} 条
          </button>
        </div>
        <OfmSwitch :checked="autoRefresh" @toggle="autoRefresh = !autoRefresh">
          每 10 秒自动刷新
        </OfmSwitch>
        <button
          class="ofm-btn is-small"
          type="button"
          :disabled="page.loading"
          @click="page.reloadStats()"
        >
          刷新
        </button>
        <span class="ofm-logs-meta">
          共 {{ samples.length }} 条 · 本页 {{ pageRows.length }} 条 · 第 {{ pageNo }} /
          {{ pageCount }} 页
        </span>
      </div>

      <div class="ofm-table-wrap">
        <table v-if="pageRows.length > 0" class="ofm-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>来源</th>
              <th>模型</th>
              <th>结果</th>
              <th class="ofm-num">耗时</th>
              <th class="ofm-num">首字</th>
              <th class="ofm-num">速度</th>
              <th class="ofm-num">输入</th>
              <th class="ofm-num">输出</th>
              <th>细节</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, idx) in pageRows" :key="`${row.at}-${idx}`">
              <td>{{ formatTime(row.at) }}</td>
              <td>{{ ORIGIN_LABELS[row.origin ?? ""] ?? row.origin ?? "—" }}</td>
              <td>{{ row.model }}</td>
              <td>
                <span :class="badgeClass(row.ok ? 'available' : 'unavailable')">
                  {{ row.ok ? "成功" : "失败" }}
                </span>
              </td>
              <td class="ofm-num">{{ fmtMs(row.elapsedMs) }}</td>
              <td class="ofm-num">{{ fmtMs(row.ttftMs) }}</td>
              <td class="ofm-num">{{ fmtTps(row.tps) }}</td>
              <td class="ofm-num">{{ fmtInt(row.input) }}</td>
              <td class="ofm-num">{{ fmtInt(row.output) }}</td>
              <td class="ofm-wrap">{{ detailText(row) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="ofm-empty">还没有请求记录。</p>
      </div>

      <div class="ofm-toolbar">
        <button class="ofm-btn is-small" type="button" :disabled="pageNo <= 1" @click="prevPage">
          上一页
        </button>
        <button
          class="ofm-btn is-small"
          type="button"
          :disabled="pageNo >= pageCount"
          @click="nextPage"
        >
          下一页
        </button>
      </div>
    </section>
  </div>
</template>

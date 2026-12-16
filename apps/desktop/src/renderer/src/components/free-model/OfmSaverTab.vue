<!-- 省 Token 分区（2026-12-16）：原生移植自插件的「省 Token」标签页。
     三类压缩（提示词 / RTK / 本地应答）各走各的接口：/token-saver 与 /local-optimize。 -->
<script setup lang="ts">
import { computed } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import { LEVEL_LABELS, fmtBytes, fmtInt, type OfmSavings } from "../../utils/ofm-shapes";
import OfmSwitch from "./OfmSwitch.vue";

const page = useFreeModelPageStore();
const busy = computed(() => page.busy !== "");
const saver = computed(() => page.saver ?? {});
const local = computed(() => page.local ?? {});
const savings = computed<OfmSavings | null>(
  () => page.saver?.savings ?? page.stats?.savings ?? null
);

const CAVEMAN_FALLBACK = ["off", "lite", "full", "ultra", "wenyan-lite", "wenyan", "wenyan-ultra"];
const PONYTAIL_FALLBACK = ["off", "lite", "full", "ultra"];

const cavemanLevels = computed(() => saver.value.cavemanLevels ?? CAVEMAN_FALLBACK);
const ponytailLevels = computed(() => saver.value.ponytailLevels ?? PONYTAIL_FALLBACK);
const caveman = computed(() => saver.value.prompts?.caveman ?? "off");
const ponytail = computed(() => saver.value.prompts?.ponytail ?? "off");

function levelLabel(level: string): string {
  return LEVEL_LABELS[level] ?? level;
}

function setPrompt(family: "caveman" | "ponytail", event: Event): void {
  const level = (event.target as HTMLSelectElement).value;
  void page.saveSaver({ prompts: { [family]: level } });
}

const STAT_ITEMS = [
  { key: "bytesBefore", label: "压缩前", text: (s: OfmSavings) => fmtBytes(s.bytesBefore) },
  { key: "bytesAfter", label: "压缩后", text: (s: OfmSavings) => fmtBytes(s.bytesAfter) },
  { key: "saved", label: "节省字节", text: (s: OfmSavings) => fmtBytes(s.saved) },
  {
    key: "percent",
    label: "节省比例",
    text: (s: OfmSavings) => (typeof s.percent === "number" ? `${Math.round(s.percent)}%` : "—")
  },
  { key: "blocks", label: "压缩块数", text: (s: OfmSavings) => fmtInt(s.blocks) },
  { key: "calls", label: "统计调用", text: (s: OfmSavings) => fmtInt(s.calls) },
  { key: "promptCalls", label: "提示词注入", text: (s: OfmSavings) => fmtInt(s.promptCalls) }
] as const;

const meterPct = computed(() => {
  const raw = savings.value?.percent;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(100, Math.round(raw)));
});

const LOCAL_ITEMS = [
  { key: "quota", label: "额度探测", hint: "回答「额度检查」这类探针，返回一句固定答复。" },
  { key: "prefix", label: "命令前缀", hint: "回答权限提示要的命令前缀，从 shell 命令里解析。" },
  { key: "title", label: "会话标题", hint: "回答标题生成请求，返回固定标题。" },
  { key: "suggestion", label: "建议模式", hint: "回答建议模式的空转回合，不产生上游请求。" },
  { key: "filepath", label: "文件路径提取", hint: "从命令与输出里解析出文件路径，返回结构化结果。" }
] as const;

function localOn(key: (typeof LOCAL_ITEMS)[number]["key"]): boolean {
  return local.value[key] !== false;
}

function toggleLocal(key: (typeof LOCAL_ITEMS)[number]["key"]): void {
  void page.saveLocal({ [key]: !localOn(key) });
}
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-hero">
      <div class="ofm-hero-side">
        <h4 class="ofm-hero-title">省 Token</h4>
        <p class="ofm-hero-sub">
          在请求离开本机之前压缩它：工具输出重编码、提示词瘦身，以及五个不占用上游请求的本地应答。
        </p>
      </div>
    </section>

    <div class="ofm-saver-grid">
      <div class="ofm-card">
        <div class="ofm-section-head">
          <h4 class="ofm-section-title">Token 压缩</h4>
        </div>
        <OfmSwitch
          :checked="saver.enabled !== false"
          :disabled="busy"
          @toggle="page.saveSaver({ enabled: saver.enabled === false })"
        >
          启用 Token 压缩
        </OfmSwitch>
        <p class="ofm-note">关掉后所有压缩立即停止，请求按原样发出；下面的设置保留。</p>
        <OfmSwitch
          :checked="saver.rtk !== false"
          :disabled="busy"
          @toggle="page.saveSaver({ rtk: saver.rtk === false })"
        >
          RTK 工具输出压缩
        </OfmSwitch>
        <p class="ofm-note">
          压缩的是工具结果：git diff / status /
          log、grep、find、ls、tree、构建日志、带行号的文件转储，以及重复的日志行。
        </p>
        <p class="ofm-note">
          安全边界：报错的工具结果原样保留，小体积内容不碰，替换只在新文本更小且非空时发生——压缩结果永远不会比原文更大。
        </p>
      </div>

      <div class="ofm-card">
        <div class="ofm-section-head">
          <h4 class="ofm-section-title">提示词压缩</h4>
          <span class="ofm-section-hint">
            在系统提示里追加一条写作指令。这是唯一能减少输出 Token
            的压缩，因为它改变的是模型怎么写。
          </span>
        </div>
        <div class="ofm-prefs-grid">
          <label class="ofm-field">
            Caveman
            <select
              class="ofm-select"
              :value="caveman"
              :disabled="busy"
              @change="setPrompt('caveman', $event)"
            >
              <option v-for="level in cavemanLevels" :key="level" :value="level">
                {{ levelLabel(level) }}
              </option>
            </select>
          </label>
          <label class="ofm-field">
            Ponytail
            <select
              class="ofm-select"
              :value="ponytail"
              :disabled="busy"
              @change="setPrompt('ponytail', $event)"
            >
              <option v-for="level in ponytailLevels" :key="level" :value="level">
                {{ levelLabel(level) }}
              </option>
            </select>
          </label>
        </div>
        <p class="ofm-note">Caveman：电报体回复——去掉客套与重复解释，只留结论与代码。</p>
        <p class="ofm-note">
          Ponytail：YAGNI 最小实现——只写被要求的那一件事，不主动加抽象、配置与兜底。
        </p>
        <p class="ofm-note">
          注意：这两族会改变助手的说话方式，并且会留在你的对话记录里。默认关闭。
        </p>
      </div>
    </div>

    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">本地应答</h4>
        <span class="ofm-section-hint">
          这五类请求的答案就在请求体里，转发出去只是白花一次上游额度与一个来回。
        </span>
      </div>
      <div class="ofm-card">
        <OfmSwitch
          :checked="local.enabled !== false"
          :disabled="busy"
          @toggle="page.saveLocal({ enabled: local.enabled === false })"
        >
          启用本地应答
        </OfmSwitch>
        <div class="ofm-prefs-grid">
          <div v-for="item in LOCAL_ITEMS" :key="item.key" class="ofm-section">
            <OfmSwitch
              :checked="localOn(item.key)"
              :disabled="busy"
              @toggle="toggleLocal(item.key)"
            >
              {{ item.label }}
            </OfmSwitch>
            <span class="ofm-section-hint">{{ item.hint }}</span>
          </div>
        </div>
      </div>
    </section>

    <section class="ofm-section">
      <div class="ofm-section-head">
        <h4 class="ofm-section-title">节省统计</h4>
        <span class="ofm-section-hint">按字节统计本机实际发生的压缩，只写入本机。</span>
      </div>
      <template v-if="savings && (savings.calls > 0 || savings.bytesBefore > 0)">
        <div class="ofm-kpis">
          <div v-for="item in STAT_ITEMS" :key="item.key" class="ofm-kpi">
            <span class="ofm-kpi-label">{{ item.label }}</span>
            <span class="ofm-kpi-value">{{ item.text(savings) }}</span>
          </div>
        </div>
        <div class="ofm-meter" role="img" :aria-label="`节省比例 ${meterPct}%`">
          <div class="ofm-meter-fill" :style="{ width: `${meterPct}%` }"></div>
        </div>
        <p v-if="savings.summary" class="ofm-note">{{ savings.summary }}</p>
      </template>
      <p v-else class="ofm-empty">
        还没有可统计的请求。发起一次对话后，这里显示的是真实压缩字节数，不是估算。
      </p>
    </section>
  </div>
</template>

<!-- 插件升级分区（2026-12-16）：原生移植自插件的「插件升级」标签页（只读查询）。
     升级安装与热重载由插件包管理器负责；这里给出当前版本、最新版本与检查更新。 -->
<script setup lang="ts">
import { computed } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import { formatTime } from "../../utils/ofm-shapes";

const page = useFreeModelPageStore();
const busy = computed(() => page.busy !== "");
const update = computed(() => page.summary?.update ?? {});
const current = computed(() => update.value.current ?? page.summary?.version ?? "—");
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-hero">
      <div class="ofm-hero-head">
        <div class="ofm-hero-side">
          <h4 class="ofm-hero-title">插件升级</h4>
          <p class="ofm-hero-sub">
            这里查本机 profile 里的 dsh-our-free-model
            有没有新版本；真正的下载、安装与热重载由插件包管理器负责。
          </p>
        </div>
        <div class="ofm-pills">
          <span class="ofm-pill is-strong is-ok">当前版本 v{{ current }}</span>
          <span
            :class="update.available === true ? 'ofm-pill is-strong is-warn' : 'ofm-pill is-muted'"
          >
            {{ update.available === true ? `可升级到 v${update.latest ?? ""}` : "已是最新版本" }}
          </span>
        </div>
      </div>
    </section>

    <div class="ofm-card">
      <div class="ofm-pills">
        <span class="ofm-pill is-muted">
          上次检查 {{ update.checkedAt ? formatTime(update.checkedAt) : "从未检查" }}
        </span>
        <span class="ofm-pill is-muted">{{
          update.managed === true ? "托管安装" : "自管安装"
        }}</span>
        <span v-if="update.applying === true" class="ofm-pill is-strong is-warn">正在升级…</span>
      </div>
      <div class="ofm-actions-row">
        <button
          class="ofm-btn is-primary"
          type="button"
          :disabled="busy"
          @click="page.checkUpdate()"
        >
          {{ page.busy === "update" ? "检查中…" : "检查更新" }}
        </button>
      </div>
      <p class="ofm-note">
        {{
          update.managed === true
            ? "托管安装的字节由安装它的插件包管理：要升级或回滚，请到 DSH 的插件管理里更新 dsh-our-free-model，再回这里看版本号。"
            : "自管安装也建议经插件包管理器更新，避免运行版本与磁盘版本不一致。"
        }}
      </p>
    </div>
  </div>
</template>

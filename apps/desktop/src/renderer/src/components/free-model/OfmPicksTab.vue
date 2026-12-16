<!-- 推荐项目分区（2026-12-16）：原生移植自插件的「推荐项目」标签页。
     数据来自 /picks；点「去 GitHub 点 Star」走主进程的 app:open-web-source（http/https 白名单）。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import { useFreeModelPageStore } from "../../stores/useFreeModelPageStore";
import { ago, fmtInt } from "../../utils/ofm-shapes";

const page = useFreeModelPageStore();
const picks = computed(() => page.picks ?? {});
const repos = computed(() => picks.value.repos ?? []);
const openTip = ref("");

async function openRepo(repo: string): Promise<void> {
  const url = `https://github.com/${repo}`;
  try {
    const ok = await window.mochen.openWebSource(url);
    openTip.value = ok ? "" : `没打开浏览器：检查系统默认浏览器设置，或手动访问 ${url}`;
  } catch (err) {
    openTip.value = `没打开浏览器：${err instanceof Error ? err.message : String(err)}。手动访问 ${url}`;
  }
}
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-hero">
      <div class="ofm-hero-head">
        <div class="ofm-hero-side">
          <h4 class="ofm-hero-title">推荐项目</h4>
          <p class="ofm-hero-sub">
            同一作者的一组开源项目：把 Agent
            装进原生桌面、让上百个插件和谐共存、把视频和设计留在这台机器上。用得上，就顺手点个
            Star。
          </p>
        </div>
        <div class="ofm-pills">
          <span class="ofm-pill is-muted">
            上次抓取 {{ picks.fetchedAt ? ago(picks.fetchedAt) : "—" }}
          </span>
        </div>
      </div>
    </section>

    <p v-if="picks.ok === false" class="ofm-callout is-error">
      推荐列表没抓到：插件连不上列表源；这不影响模型清单与网关。
    </p>

    <div v-if="repos.length > 0" class="ofm-picks-list">
      <div v-for="repo in repos" :key="repo.id" class="ofm-pick">
        <div class="ofm-pick-main">
          <span class="ofm-pick-name">{{ repo.repo }}</span>
          <span class="ofm-pick-meta">
            ★ {{ fmtInt(repo.stars) }} · Fork {{ fmtInt(repo.forks) }}
            <template v-if="repo.pushedAt"> · 最近推送 {{ ago(repo.pushedAt) }}</template>
          </span>
        </div>
        <button class="ofm-btn is-primary is-small" type="button" @click="openRepo(repo.repo)">
          去 GitHub 点 Star
        </button>
      </div>
    </div>
    <p v-else class="ofm-empty">
      还没有推荐列表：插件刚启动或列表源暂时连不上，过一会儿再打开这页。
    </p>

    <p v-if="openTip" class="ofm-callout is-error">{{ openTip }}</p>
    <p class="ofm-note">
      Star
      是开源项目唯一的「工资条」——它决定作者还能投入多少时间。这里的项目都免费、开源、无广告，点一下就是最实在的支持。
    </p>
  </div>
</template>

<!-- 关于面板（设置中心「关于」分类）。
     版本号真身是 apps/desktop/package.json，经 electron.vite.config 的 renderer.define
     注入 import.meta.env.APP_VERSION——这里不许写死第二份。
     第三方归属与许可信息住在仓库 docs/ATTRIBUTION.md 与 LICENSE-DEEPWRITE.txt，不进 UI 文案。
     「检查更新」与「下载并安装」（2026-10-10 / 2026-12-12）：真身是主进程 auto-update.ts。
     检查只「说」不下载（拿到哪一档就原样展示哪一档）；查到新版本后同一颗按钮变成「下载并安装」，
     按下去由主进程拉包 → 退出 → 换新版。渲染层递不进 URL、也决定不了装到哪儿。
     卡片外壳是 settings-page.css 的 settings-card。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import type { UpdateCheckResult, UpdateInstallResult } from "@mochen/contracts";

const FACTS: ReadonlyArray<{ term: string; detail: string }> = [
  {
    term: "版本",
    detail: `墨宸 AI ${import.meta.env.APP_VERSION}，运行在你自己的机器上。`
  },
  {
    term: "文稿",
    detail: "书籍文稿保存在你选定的文件夹，可在作品页随时更换目录（快捷键可在设置里改）。"
  },
  {
    term: "配置",
    detail:
      "外观设置与模型配置保存在本机 appData/mochen-ai；开发版另存一份在 appData/mochen-ai-dev，两份互不覆盖。外观数据损坏时自动退回默认值，不挡启动。"
  },
  {
    term: "密钥",
    detail: "密钥明文只进主进程落盘，渲染层永远读不回已存的明文，也不会随文稿写进任何文件。"
  },
  {
    term: "字体",
    detail:
      "界面使用内置的 Inter 字体（OFL 1.1 许可），中文回退到系统字体；包内同时保留 MiSans 字体资源（© 小米科技有限责任公司，按《MiSans 字体知识产权许可协议》免费商用）。正文字体与归属说明见仓库 docs/ATTRIBUTION.md。"
  }
];

const busy = ref(false);
const result = ref<UpdateCheckResult | UpdateInstallResult | null>(null);
/** 有一条「发现新版本」摆在面前时，同一颗按钮改口叫「下载并安装」。 */
const canInstall = computed(() => result.value?.status === "available");

/** 检查只「说」不下载：拿到哪一档就原样展示哪一档，文案在主进程那份里。 */
async function checkNow(): Promise<void> {
  busy.value = true;
  try {
    result.value = await window.mochen.updateCheck();
  } finally {
    busy.value = false;
  }
}

/** 下载并安装：下完主进程自己退出换版本，这次调用能不能回得来取决于退出时机。 */
async function installNow(): Promise<void> {
  busy.value = true;
  try {
    result.value = await window.mochen.updateInstall();
  } finally {
    busy.value = false;
  }
}

const buttonLabel = computed(() => {
  if (canInstall.value) {
    return busy.value ? "下载中…" : `下载并安装 ${result.value?.latestVersion ?? ""}`.trim();
  }
  return busy.value ? "检查中…" : "检查更新";
});
</script>

<template>
  <section class="settings-group">
    <dl class="about-facts settings-card">
      <div v-for="fact in FACTS" :key="fact.term" class="about-fact">
        <dt class="about-term">
          <strong>{{ fact.term }}</strong>
        </dt>
        <dd class="about-detail">{{ fact.detail }}</dd>
      </div>
    </dl>
    <div class="settings-card about-update">
      <div class="settings-item">
        <div class="settings-item-text">
          <strong>更新</strong>
          <p v-if="result !== null" class="about-detail">{{ result.note }}</p>
        </div>
        <button
          class="dialog-secondary-button"
          type="button"
          :disabled="busy"
          @click="canInstall ? installNow() : checkNow()"
        >
          {{ buttonLabel }}
        </button>
      </div>
    </div>
  </section>
</template>

<!-- 导入结果的「下文」那一块（2026-12-13 拆出来）。

     【为什么单独一个组件】`ExtensionsPage.vue` 已经顶到 800 行的仓内预算上限
     （`tools/check-source-line-budget.mjs` 会红），上一轮为了塞进「丢掉的名单 + 打开留档 + 覆盖重导」
     只能一路压注释。这块东西与「搜索、筛选、卡片网格」没有关系——它只回答一个问题：
     **刚才那次导入，究竟发生了什么**。拆出来之后两边都能往下长。

     三样东西各按各的条件出现，不要合并：
     ① 详情（有丢弃 / 有失败 / 覆盖过才给）：逐份一行「写进去 N 个 / 丢了 M 个」，下一行是被丢的文件名；
     ② 打开留档目录（只有真的覆盖过才给）：`.backup` 里那时才有东西可看；
     ③ 覆盖同名（只有同名被拒才给）：重试主进程记着的那个源，旧目录先留档。

     样式仍在 styles/extensions.css（`.extensions-import-report` 那一族），
     因为这三块与页面上其它提示共用同一套间距，搬走反而要多一份样式文件。 -->
<script setup lang="ts">
import { useSkillMarketStore } from "../stores/useSkillMarketStore";
import { detailsToggleLabel, droppedParts, missingParts, reportHead } from "../utils/import-report";

const market = useSkillMarketStore();

/**
 * 覆盖成功后通知页面把视角带到那张卡上（2026-12-13）。
 *
 * 【为什么用 emit 而不是在这里直接调 browse】切档是「页面」的判断（它还知道当前是哪一页），
 * 回执区只该管回执。页面收下这件事再决定要不要带用户过去，两边各自只管一件事。
 */
const emit = defineEmits<{ overwritten: [] }>();

async function overwrite(): Promise<void> {
  if (await market.overwriteLast()) emit("overwritten");
}
</script>

<template>
  <!-- 导入详情（2026-12-12）：只要这一批里有**丢弃或失败**，主进程就会带上 `details`
       （单份也算，真机上单份丢了 20 个脚本却无处可查就是这一条漏的）。
       回执那块按 4 行封顶（见 extensions.css 的 .extensions-notice），所以「哪几个被丢了」
       只能活在这里；默认收起，有同名失败时 store 自动展开（`runImport`）。 -->
  <div v-if="market.details.length > 0" class="extensions-import-report">
    <button
      class="extensions-report-toggle"
      type="button"
      :aria-expanded="market.detailsOpen"
      @click="market.toggleDetails()"
    >
      {{ detailsToggleLabel(market.details.length, market.detailsOpen) }}
    </button>
    <ul v-if="market.detailsOpen" class="extensions-report-list">
      <li
        v-for="one in market.details"
        :key="one.label"
        class="extensions-report-row"
        :class="{ 'is-bad': !one.ok }"
      >
        <span class="extensions-report-name">{{ reportHead(one) }}</span>
        <!-- 被丢的文件名跟在下一行（2026-12-12）：首行说「丢了 M 个」，这一行说「是哪 M 个」。
             每个名字都是一颗可点的钮：点一下复制它（用户拿到名字的第一件事，
             通常是去盘上找那份文件，或者贴进搜索框）。截断（8 个 + 「等 N 个」）在
             `utils/import-report` 的纯函数里做，这里只 v-for。 -->
        <span v-if="one.droppedNames.length > 0" class="extensions-report-dropped">
          丢掉的：
          <template v-for="(name, index) in droppedParts(one).names" :key="name">
            <span v-if="index > 0">、</span>
            <button
              class="extensions-report-copy"
              type="button"
              :title="`复制 ${name}`"
              @click="void market.copyDropped(name)"
            >
              {{ market.copiedName === name ? "已复制" : name }}
            </button>
          </template>
          <span v-if="droppedParts(one).rest > 0"> 等 {{ droppedParts(one).rest }} 个</span>
        </span>
        <!-- 「说明里点到、但没写进来」单独一行（2026-12-13）：回执里那句只有「（等 N 个）」，
             而那 N 个在上一版的界面上永远查不到（`droppedNames` 是全部被丢的，不是「点到的」）。
             名字同样可点复制：用户拿到名字的第一件事就是去盘上找它、或贴进搜索框。
             样式复用 `.extensions-report-dropped`，两行并排读起来是同一档信息。 -->
        <span v-if="one.missingNames.length > 0" class="extensions-report-dropped">
          说明里点到但没写进来：
          <template v-for="(name, index) in missingParts(one).names" :key="name">
            <span v-if="index > 0">、</span>
            <button
              class="extensions-report-copy"
              type="button"
              :title="`复制 ${name}`"
              @click="void market.copyDropped(name)"
            >
              {{ market.copiedName === name ? "已复制" : name }}
            </button>
          </template>
          <span v-if="missingParts(one).rest > 0"> 等 {{ missingParts(one).rest }} 个</span>
        </span>
      </li>
    </ul>
    <!-- 复制失败的那一句（2026-12-12）：复制没有任何可见的副作用，失败若不出声，
         用户会去别处粘贴，粘出来的是上一条剪贴板内容。 -->
    <p v-if="market.copyNote" class="extensions-report-copynote" role="status">
      {{ market.copyNote }}
    </p>
  </div>
  <!-- 打开留档目录（2026-12-12）：**只**在这一批真的覆盖过时出现（那时 `.backup` 里才有东西）。
       点它不递任何路径——目录由主进程拼（`skills:open-backup`）。 -->
  <button
    v-if="market.backedUp"
    class="extensions-report-open"
    type="button"
    @click="void market.openBackup()"
  >
    打开留档目录
  </button>
  <!-- 恢复上一版（2026-12-13）：覆盖成功那一刻主进程才记着「上一版在哪」，
       所以条件不是 `backedUp`——恢复成功后 `.backup` 里还有东西可看（「打开留档目录」照常），
       但已经没有可恢复的对象，那颗钮必须收起（真机上它曾留在屏上，点了才被拒）。 -->
  <button
    v-if="market.canRestore"
    class="extensions-report-open"
    type="button"
    :disabled="market.importing"
    @click="void market.restoreBackup()"
  >
    恢复上一版（回到覆盖前）
  </button>
  <!-- 查看留档版本（2026-12-13）：与「打开留档目录」同一档——这次会话覆盖过才给（那时
       `.backup` 里才有东西）。它列的是**全部**留档，不只是刚才那一份：用户想回到更早的一版时，
       「恢复上一版」只认本次会话最近一次覆盖，这条路才通得到更早的那几份。 -->
  <button
    v-if="market.backedUp"
    class="extensions-report-open"
    type="button"
    :aria-expanded="market.backupsOpen"
    @click="void market.toggleBackups()"
  >
    {{ market.backupsOpen ? "收起留档版本" : "查看留档版本" }}
  </button>
  <!-- 留档清单（2026-12-13）：一行一份，按技能分组、组内新→旧（排序在主进程做，这里只 v-for）。
       空表那句与「列不出来」的原因都在 `backupNote`：清单是旁支，不该占用回执那一格。 -->
  <ul v-if="market.backupsOpen" class="extensions-report-list">
    <li v-for="one in market.backups" :key="one.backupName" class="extensions-report-row">
      <span class="extensions-report-name">
        {{ one.dirName }} · {{ one.stamp }} · {{ one.files }} 个文件
      </span>
      <button
        class="extensions-report-copy"
        type="button"
        :disabled="market.importing"
        @click="void market.restoreBackupAt(one)"
      >
        恢复这一版
      </button>
    </li>
  </ul>
  <p
    v-if="market.backupsOpen && market.backupNote"
    class="extensions-report-copynote"
    role="status"
  >
    {{ market.backupNote }}
  </p>
  <!-- 覆盖同名（2026-12-12）：**只**在上一批里有一份因为同名被拒时出现。
       它重试的是主进程记着的那个源（渲染层递不进路径），且旧目录会先留档。 -->
  <button
    v-if="market.canOverwrite"
    class="extensions-overwrite"
    type="button"
    :disabled="market.importing"
    @click="void overwrite()"
  >
    覆盖同名技能再导一次（旧的那份先留档）
  </button>
</template>

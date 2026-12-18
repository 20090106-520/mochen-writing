<!-- 左栏书务入口（2026-10-10 三枚 + 2026-10-11 导入）。回收站与整书备份是「这本书的保险」：
     一个管删掉的文稿（还原回原位），一个管整本书的快照（恢复到书旁新目录）；
     书稿体检是「这本书的质检」——一次扫描出术语疑似 / 标点硬伤 / 重复句 / 角色出场；
     导入 TXT 是「这本书的进货口」——存量稿按章切好落进章节分组。
     按钮本体在这里；点击后的响应住在 LeftSidebar（导入走 ImportTxtDialog，其余走 notice 对话框）。

     【2026-10-11 整组收进「更多」】连同「数据统计」一起，被 LeftSidebar 包进一个默认收起的
     「更多」分组。分组的壳与那枚开合 ref 一并搬到这里，而不是留在 LeftSidebar：
     **这一组入口的归属地本来就是这个文件**，把壳也放进来，它就是一个自洽的组件，
     LeftSidebar 那头只剩一行调用，不必知道里面有几枚、怎么折叠。
     为什么收：左栏十几行全是同样重量的 14px 一行，「导入 TXT」与「写作」看起来一样重，
     而后者每天用、前者一年未必用一次——视觉权重不反映使用频率。

     【2026-12-18 组内再分类（用户：「更多，可以把里面东西放在一块…还有扩展」）】15 枚平铺成一条长列
     仍然读不出哪几枚是一类；按用途拆成三组、各配一行小标题（`.nav-subhead`）：
     创作辅助（写作前中后会用到的辅助工具）/ 书稿工具（看整本状态与体检）/ 书务与导入（备份、回收与进货）。
     按钮本体与点击响应一处不动，只加分组壳；整组仍在左栏底部（ExtensionsNavRow 之后、footer 之前）。 -->
<script setup lang="ts">
import { ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { STATS_HINT } from "../utils/side-nav";
import { useLayoutStore } from "../stores/layoutStore";

/** `requireBook` 由 LeftSidebar 递进来：没开整本书时统一弹「未打开作品」，不另写一套。 */
defineProps<{ requireBook: (label: string) => boolean }>();
const layout = useLayoutStore();

const emit = defineEmits<{
  open: [kind: "trash" | "backup" | "terms" | "import"];
  stats: [];
}>();

function openSceneCards(): void {
  window.dispatchEvent(new Event("mochen:open-scene-cards"));
}

/** 灵感卡（2026-12-15）：同一条事件通路，App.vue 那头听 `mochen:open-inspiration-cards`。 */
function openInspirationCards(): void {
  window.dispatchEvent(new Event("mochen:open-inspiration-cards"));
}

/** 免费模型（2026-12-16）：开关 + Our Free Model 页面，App.vue 那头听 `mochen:open-free-model`。 */
function openFreeModel(): void {
  window.dispatchEvent(new Event("mochen:open-free-model"));
}

/** 2026-12-15：开写前取齐 / 九阶段流程 / 审校考据，同一条事件通路。 */
function openPrewrite(): void {
  window.dispatchEvent(new Event("mochen:open-prewrite"));
}

function openWorkflow(): void {
  window.dispatchEvent(new Event("mochen:open-workflow"));
}

function openCritique(): void {
  window.dispatchEvent(new Event("mochen:open-critique"));
}

/** 导入聊天记录（2026-12-15）：同样是事件通路，App.vue 那头挂 ChatImportDialog。 */
function openChatImport(): void {
  window.dispatchEvent(new Event("mochen:open-chat-import"));
}

/** 设定记忆复核（2026-12-15）：同样是事件通路，App.vue 那头挂 SettingMemoryPanel。 */
function openSettingMemory(): void {
  window.dispatchEvent(new Event("mochen:open-setting-memory"));
}

/** 参考图 OCR 转设定（2026-12-15）：同样是事件通路，App.vue 那头挂 OcrImportDialog。 */
function openOcrImport(): void {
  window.dispatchEvent(new Event("mochen:open-ocr-import"));
}

/**
 * 「更多」分组的开合态：默认**收起**。默认收起而不是展开，是因为低频项对每个用户都低频，
 * 先把常用的（我的作品 / 写作 / 审核检查）露出来。
 * 判据只有这一枚 ref——箭头旋转与展开收起都由它驱动，不另立第二处。
 */
const moreOpen = ref(false);
</script>

<template>
  <section class="nav-group" :class="{ 'is-collapsed': !moreOpen }">
    <button
      class="section-toggle"
      type="button"
      :aria-expanded="moreOpen"
      @click="moreOpen = !moreOpen"
    >
      <AppIcon name="list" :size="17" />
      <span>更多</span>
      <AppIcon class="section-toggle-chevron" name="chevron" :size="13" />
    </button>

    <div v-show="moreOpen" class="nav-group-children">
      <div class="nav-subgroup">
        <span class="nav-subhead">创作辅助</span>
        <button
          class="nav-row"
          type="button"
          data-nav-id="scene-cards"
          title="记录当前章节的场景目标、阻力与后果"
          @click="openSceneCards"
        >
          <AppIcon name="book" :size="17" />
          <span>场景卡片</span>
        </button>
        <!-- 灵感卡（2026-12-15）：与场景卡片并排——一张管这一场怎么走，一类管这一段怎么落笔。 -->
        <button
          class="nav-row"
          type="button"
          data-nav-id="inspiration-cards"
          title="描写卡与桥段卡：挑一张，把写法方向填进输入框"
          @click="openInspirationCards"
        >
          <AppIcon name="sparkles" :size="17" />
          <span>灵感卡</span>
        </button>
        <!-- 免费模型（2026-12-16）：一枚开关管起停网关与切模型，顺手把 Our Free Model 页面嵌进来。 -->
        <button
          class="nav-row"
          type="button"
          data-nav-id="free-model"
          title="免费模型：打开就切到本机免费网关，关掉就切回别的模型"
          @click="openFreeModel"
        >
          <AppIcon name="bot" :size="17" />
          <span>免费模型</span>
        </button>
        <!-- 开写前取齐 / 九阶段流程 / 审校考据（2026-12-15）：落笔前、动笔中、交稿前三道岗。 -->
        <button
          class="nav-row"
          type="button"
          data-nav-id="prewrite"
          title="落笔前取齐：上一章承接口 / 待回收伏笔 / 人物卡 / 用语规范"
          @click="openPrewrite"
        >
          <AppIcon name="pen" :size="17" />
          <span>开写前取齐</span>
        </button>
        <button
          class="nav-row"
          type="button"
          data-nav-id="workflow"
          title="九阶段门禁式创作流程：立意到大纲、初稿到定稿"
          @click="openWorkflow"
        >
          <AppIcon name="map" :size="17" />
          <span>创作流程</span>
        </button>
        <button
          class="nav-row"
          type="button"
          data-nav-id="critique"
          title="审校 + 考据：本地读数、去 AI 味命中与待考线索"
          @click="openCritique"
        >
          <AppIcon name="shield" :size="17" />
          <span>审校考据</span>
        </button>
        <button
          class="nav-row"
          type="button"
          data-nav-id="setting-memory"
          title="扫全书章节：哪些设定从未出现或很久没露面"
          @click="openSettingMemory"
        >
          <AppIcon name="brain" :size="17" />
          <span>设定记忆</span>
        </button>
      </div>

      <div class="nav-subgroup">
        <span class="nav-subhead">书稿工具</span>
        <!-- 存稿仪表（W-05）：整本书的章节状态 / 字数 / 最近改动。开合直接走既有 layout 开关；
             没开书时先过 LeftSidebar 递进来的 requireBook（与上面几枚同一道闸）。 -->
        <button
          class="nav-row"
          type="button"
          data-nav-id="inventory"
          title="按既有章节次序看每章状态、字数与最近改动"
          @click="requireBook('存稿仪表') || layout.openChapterStatus()"
        >
          <AppIcon name="ledger" :size="17" />
          <span>存稿仪表</span>
        </button>

        <!-- 数据统计（2026-10-11 随本组一起收进来）：数字全来自 book.docs 的扫描元数据，
           聚合真身在 utils/stats-rows；点它的响应仍住在 LeftSidebar 的 openStats。
           提示文案读 side-nav 的 STATS_HINT 那一份真身，不在此处另写一句。 -->
        <button
          class="nav-row"
          type="button"
          data-nav-id="stats"
          :title="STATS_HINT"
          @click="emit('stats')"
        >
          <AppIcon name="chart" :size="17" />
          <span>数据统计</span>
        </button>

        <button
          class="nav-row"
          type="button"
          data-nav-id="terms"
          title="一次扫描全书：术语疑似 / 标点硬伤 / 重复句 / 角色出场"
          @click="emit('open', 'terms')"
        >
          <AppIcon name="shield" :size="17" />
          <span>书稿体检</span>
        </button>
      </div>

      <div class="nav-subgroup">
        <span class="nav-subhead">书务与导入</span>
        <button
          class="nav-row"
          type="button"
          data-nav-id="trash"
          title="删过的文稿在这里——还原一回，就回原位"
          @click="emit('open', 'trash')"
        >
          <AppIcon name="trash" :size="17" />
          <span>回收站</span>
        </button>

        <button
          class="nav-row"
          type="button"
          data-nav-id="backup"
          title="整本书的快照——恢复时书旁多一个目录、原书一个字不动"
          @click="emit('open', 'backup')"
        >
          <AppIcon name="save" :size="17" />
          <span>整书备份</span>
        </button>

        <button
          class="nav-row"
          type="button"
          data-nav-id="import-txt"
          title="把存量的 txt 按章切好，导进这本书的章节分组"
          @click="emit('open', 'import')"
        >
          <AppIcon name="download" :size="17" />
          <span>导入 TXT</span>
        </button>

        <button
          class="nav-row"
          type="button"
          data-nav-id="import-chat"
          title="把微信 / QQ / Markdown / JSON 的旧对话导成素材文稿"
          @click="openChatImport"
        >
          <AppIcon name="message" :size="17" />
          <span>导入聊天记录</span>
        </button>

        <button
          class="nav-row"
          type="button"
          data-nav-id="ocr-import"
          title="选一张参考图，认图里的字并整理成设定描述"
          @click="openOcrImport"
        >
          <AppIcon name="image" :size="17" />
          <span>参考图转设定</span>
        </button>
      </div>
    </div>
  </section>
</template>

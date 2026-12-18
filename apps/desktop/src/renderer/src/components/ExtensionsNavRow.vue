<!-- 技能库 / 插件 / 皮肤广场：左栏「扩展」这一组（2026-11-27 整体壳层收口）。
     三个入口原先各占一条一级行，左栏九条一级入口把章节树压得很低；
     收进一条可折叠的「扩展」组后，一级行回到六条，文稿树多出两行的位置。
     展开态跟着 centerView 走：从斜杠命令或别处进到这三页时，组内仍要能看见当前在哪一页。

     为什么住在这个组件里（而不是几行写在 LeftSidebar 里）：
     ① 左栏贴着 800 行预算；② 更要紧的是**它们与「工作台」那一枚争同一格高亮**——
     左栏哪一枚亮着，就是在说「你在这儿」。四个入口的 active 判定因此必须一起改，
     分成两处的话，改一处忘一处就会出现两枚同时亮（用户批注里的那个坑）。
     于是「工作台 / 技能库 / 插件」这三枚的同一条绑定链全在这一块里。

     【开合态搬去 store 了（2026-12-13），为什么】原来这里是 `const open = ref(false)`：
     用户展开、点一下别处、再回来，这一组又收着——真机上读起来就是「点『扩展』没反应」。
     根因是**展开态是「用户停在哪儿」，不是这个组件的临时 UI 细节**：左栏是恒定导航，
     本组件却会在切页/重渲染时被重建，局部 ref 跟着归零。现在读 `layout.extensionsOpen`
     （与左栏同寿，`showCenter(...)` 回来仍展开），开合动作只剩 `layout.toggleExtensions()`。
     **仍然不默认展开**：收起它是 2026-11-27 为了给章节树腾那两行，改成默认展开就打回原形。
     子项贴着滚动区底边被裁掉那半截，归 `left-nav.css` 里 `.sidebar-scroll` 的底部余量管。 -->
<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "./AppIcon.vue";
import { useLayoutStore } from "../stores/layoutStore";
import { PLUGINS_HINT, SKILLS_HINT, SKINS_HINT } from "../utils/side-nav";

/**
 * 真身是 `layout.showCenter` —— 与 `/skills` `/plugins` 两个斜杠命令同一条通路，
 * 所以三处不许各派发一次动作（那会多出一条不在命令表里的隐通路）。
 */
const layout = useLayoutStore();

const isActive = computed(
  () =>
    layout.centerView === "skills" ||
    layout.centerView === "plugins" ||
    layout.centerView === "skins"
);

/** 当前页在组里时强制展开：否则顶栏写着「插件」，左栏却只剩一条灰着的「扩展」。 */
const expanded = computed(() => layout.extensionsOpen || isActive.value);

/**
 * 朱雀 AI 文本检测（2026-12-13 独立窗；2026-12-16 用户要求不单开窗口 → 嵌在主窗口的面板里）。
 *
 * 【为什么不改 centerView】它不是本应用的一页，而是浮在页面上的整屏面板：
 * 把它算成一页，左栏会亮起「扩展」、中栏却还是工作台，两个高亮各说各话。
 * 所以这一枚只派发开面板的事件（App.vue 听 `mochen:open-zhuque` 并登记进整屏互斥表），
 * active 状态一概不碰（点了之后仍然停在原来那一页）。
 */
function openZhuquePanel(): void {
  window.dispatchEvent(new Event("mochen:open-zhuque"));
}
</script>

<template>
  <section class="nav-group extensions-nav" :class="{ 'is-collapsed': !expanded }">
    <div class="nav-group-head">
      <button
        class="nav-row"
        type="button"
        data-nav-id="extensions"
        :class="{ 'is-active': isActive }"
        :aria-expanded="expanded"
        @click="layout.toggleExtensions()"
      >
        <AppIcon name="sparkles" :size="17" />
        <span>扩展</span>
        <AppIcon class="nav-group-chevron" name="chevron" :size="12" />
      </button>
    </div>

    <div v-if="expanded" class="nav-group-body">
      <!-- 组内再分类（2026-12-18，用户裁定「各自组内分类、留在左栏底部」）：
           技能库 / 插件都是往应用里装能力，皮肤广场 / AI 味检测是外观与检查——
           两两一组的标题与「更多」里那三条同一套 `.nav-subhead`，不再四枚平铺。 -->
      <div class="nav-subgroup">
        <span class="nav-subhead">技能与插件</span>
        <button
          class="nav-subrow"
          type="button"
          data-nav-id="skills"
          :title="SKILLS_HINT"
          :class="{ 'is-active': layout.centerView === 'skills' }"
          :aria-current="layout.centerView === 'skills' ? 'page' : undefined"
          @click="layout.showCenter('skills')"
        >
          <AppIcon name="library" :size="15" />
          <span>技能库</span>
          <AppIcon class="nav-subrow-chevron" name="chevron" :size="11" />
        </button>

        <button
          class="nav-subrow"
          type="button"
          data-nav-id="plugins"
          :title="PLUGINS_HINT"
          :class="{ 'is-active': layout.centerView === 'plugins' }"
          :aria-current="layout.centerView === 'plugins' ? 'page' : undefined"
          @click="layout.showCenter('plugins')"
        >
          <AppIcon name="plus" :size="15" />
          <span>插件</span>
          <AppIcon class="nav-subrow-chevron" name="chevron" :size="11" />
        </button>
      </div>

      <div class="nav-subgroup">
        <span class="nav-subhead">外观与检测</span>
        <!-- 皮肤广场（批次 5-㊴）。第四枚入口，于是它与上面三枚争的是**同一格高亮**——
             「工作台」的 active 判定在 LeftSidebar 里读 centerView === 'chat'，
             这一枚读 'skins'，两者互斥这件事只在这一条绑定链上判一次。 -->
        <button
          class="nav-subrow"
          type="button"
          data-nav-id="skins"
          :title="SKINS_HINT"
          :class="{ 'is-active': layout.centerView === 'skins' }"
          :aria-current="layout.centerView === 'skins' ? 'page' : undefined"
          @click="layout.showCenter('skins')"
        >
          <AppIcon name="wand" :size="15" />
          <span>皮肤广场</span>
          <AppIcon class="nav-subrow-chevron" name="chevron" :size="11" />
        </button>
        <!-- AI 味检测（2026-12-13；2026-12-16 改为内嵌面板）：唯一一枚**不切页**的子入口——
             开的是整屏面板，所以没有 is-active / aria-current，也不写 chevron（那两样都在说「会换页」）。 -->
        <button
          class="nav-subrow"
          type="button"
          data-nav-id="zhuque"
          title="在软件内打开腾讯朱雀，测正文的 AI 味"
          @click="openZhuquePanel()"
        >
          <AppIcon name="globe" :size="15" />
          <span>AI 味检测</span>
        </button>
      </div>
    </div>
  </section>
</template>

<!-- 技能库 / 插件 / 皮肤广场：左栏「扩展」这一组（2026-11-27 整体壳层收口）。
     三个入口原先各占一条一级行，左栏九条一级入口把章节树压得很低；
     收进一条可折叠的「扩展」组后，一级行回到六条，文稿树多出两行的位置。
     展开态跟着 centerView 走：从斜杠命令或别处进到这三页时，组内仍要能看见当前在哪一页。

     为什么住在这个组件里（而不是几行写在 LeftSidebar 里）：
     ① 左栏贴着 800 行预算；② 更要紧的是**它们与「工作台」那一枚争同一格高亮**——
     左栏哪一枚亮着，就是在说「你在这儿」。四个入口的 active 判定因此必须一起改，
     分成两处的话，改一处忘一处就会出现两枚同时亮（用户批注里的那个坑）。
     于是「工作台 / 技能库 / 插件」这三枚的同一条绑定链全在这一块里。 -->
<script setup lang="ts">
import { computed, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { useLayoutStore } from "../stores/layoutStore";
import { PLUGINS_HINT, SKILLS_HINT, SKINS_HINT } from "../utils/side-nav";

/**
 * 真身是 `layout.showCenter` —— 与 `/skills` `/plugins` 两个斜杠命令同一条通路，
 * 所以三处不许各派发一次动作（那会多出一条不在命令表里的隐通路）。
 */
const layout = useLayoutStore();

const open = ref(false);

const isActive = computed(
  () =>
    layout.centerView === "skills" ||
    layout.centerView === "plugins" ||
    layout.centerView === "skins"
);

/** 当前页在组里时强制展开：否则顶栏写着「插件」，左栏却只剩一条灰着的「扩展」。 */
const expanded = computed(() => open.value || isActive.value);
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
        @click="open = !open"
      >
        <AppIcon name="sparkles" :size="17" />
        <span>扩展</span>
        <AppIcon class="nav-group-chevron" name="chevron" :size="12" />
      </button>
    </div>

    <div v-if="expanded" class="nav-group-body">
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
    </div>
  </section>
</template>

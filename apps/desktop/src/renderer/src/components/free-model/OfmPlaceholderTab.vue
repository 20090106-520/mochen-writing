<!-- 尚未接入的标签页占位（2026-12-16）：页签与插件一致，下面如实说明这一分区由谁提供。 -->
<script setup lang="ts">
defineProps<{ title: string; sub: string; note: string }>();
</script>

<template>
  <div class="ofm-page">
    <section class="ofm-hero">
      <div class="ofm-hero-head">
        <div class="ofm-hero-side">
          <h4 class="ofm-hero-title">{{ title }}</h4>
          <p class="ofm-hero-sub">{{ sub }}</p>
        </div>
      </div>
    </section>
    <div class="ofm-card">
      <p class="ofm-note">{{ note }}</p>
    </div>
  </div>
</template>

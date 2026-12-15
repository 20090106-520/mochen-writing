<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useWallpaperStore } from "../stores/useWallpaperStore";

/**
 * 外观页的「壁纸」一格（2026-12-14）。
 *
 * 【为什么不是一根连续滑杆】
 * 压暗与模糊各给三档离散值，理由与「界面密度」「玻璃浓度」那两条完全一样：
 * 外观页的每一格都用同一族分段按钮，用户在一个页面上认识一次控件形状就够了。
 * 而且这两个参数**不需要精确值**——压 32% 与压 34% 肉眼分不出来，滑杆只是让人反复拖。
 *
 * 【为什么选图/移除的按钮与「恢复默认」那一族同款】
 * `.settings-action-button` 是设置页里"真会动手"的那一档按钮。壁纸这三枚同样会动磁盘
 * （写一份 JPEG / 删一份 JPEG），不该长得像装饰性字钮。
 *
 * 【状态行说三件事里的一件】没图 / 有图但关着 / 有图且开着。
 * 「关掉」不等于「删掉」是这一格的关键区分（见 utils/wallpaper 的 wallpaperVisible），
 * 说不清就会出现"我明明选了图，怎么什么都没有"。
 */
const wallpaper = useWallpaperStore();
const { prefs, hasImage, visible, picking, error, loaded } = storeToRefs(wallpaper);

/** 三档压暗。中间那档是出厂值（contracts 的 DEFAULT_WALLPAPER_DIM）。 */
const DIM_OPTIONS = [
  { value: 12, label: "轻" },
  { value: 32, label: "中" },
  { value: 55, label: "深" }
] as const;

/** 三档模糊。0 就是原图（模糊关掉），16px 只剩色块。 */
const BLUR_OPTIONS = [
  { value: 0, label: "清晰" },
  { value: 6, label: "柔和" },
  { value: 16, label: "朦胧" }
] as const;

/** 缩略图直接用那张 data URL 当背景：不额外解码一次，也不生成第二份字节。 */
const thumbStyle = computed(() => {
  const url = wallpaper.dataUrl;
  return url === null ? {} : { backgroundImage: `url("${url}")` };
});

const stateText = computed(() => {
  if (!loaded.value && !hasImage.value) return "正在读…";
  if (!hasImage.value) return "还没有选图。选一张本机图片，它会垫在整窗最底下。";
  if (!visible.value) return "已选一张，但暂时没显示（下面那枚开关是关的）。";
  return "正在用它。三栏会放出一层让图透出来，正文阅读区不放。";
});

/** 开关：真身是 store 的 prefs.enabled，这次改完立刻落 localStorage。 */
function toggleEnabled(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  wallpaper.setPrefs({ enabled: input?.checked ?? true });
}
</script>

<template>
  <div class="appearance-field">
    <span class="appearance-field-label">壁纸</span>
    <div class="wallpaper-bar">
      <span
        v-if="hasImage"
        class="wallpaper-thumb"
        :style="thumbStyle"
        aria-hidden="true"
        data-testid="wallpaper-thumb"
      />
      <p class="wallpaper-state">{{ stateText }}</p>
      <button
        class="settings-action-button"
        type="button"
        :disabled="picking"
        @click="wallpaper.pick()"
      >
        {{ picking ? "选图中…" : hasImage ? "换一张" : "选一张图" }}
      </button>
      <button
        v-if="hasImage"
        class="settings-action-button"
        type="button"
        @click="wallpaper.clear()"
      >
        移除
      </button>
    </div>
  </div>

  <template v-if="hasImage">
    <div class="appearance-field">
      <span class="appearance-field-label">压暗</span>
      <div class="appearance-segment" role="radiogroup" aria-label="壁纸压暗">
        <button
          v-for="option in DIM_OPTIONS"
          :key="option.value"
          class="appearance-segment-button"
          :class="{ 'is-active': prefs.dim === option.value }"
          type="button"
          role="radio"
          :aria-checked="prefs.dim === option.value"
          @click="wallpaper.setPrefs({ dim: option.value })"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <div class="appearance-field">
      <span class="appearance-field-label">模糊</span>
      <div class="appearance-segment" role="radiogroup" aria-label="壁纸模糊">
        <button
          v-for="option in BLUR_OPTIONS"
          :key="option.value"
          class="appearance-segment-button"
          :class="{ 'is-active': prefs.blur === option.value }"
          type="button"
          role="radio"
          :aria-checked="prefs.blur === option.value"
          @click="wallpaper.setPrefs({ blur: option.value })"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <label class="appearance-field appearance-toggle-row">
      <span class="appearance-field-label">显示壁纸</span>
      <input
        class="appearance-toggle"
        type="checkbox"
        role="switch"
        :checked="prefs.enabled"
        @change="toggleEnabled"
      />
    </label>

    <!-- 边界写在屏上（与玻璃那两条同一条规矩）：这张图不跟着皮肤走，也不进备份。 -->
    <p class="settings-group-note">
      壁纸只垫在整窗最底下：左栏、中栏与右栏壳放出一层让它透出来，正文阅读区保持实底，长文不掉对比度。它不随皮肤更换，也不进设置备份；「移除」会真的删掉盘上那一份。
    </p>
  </template>

  <p v-if="error" class="appearance-error">{{ error }}</p>
</template>

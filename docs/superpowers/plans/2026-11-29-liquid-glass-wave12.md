# 液态玻璃第十二刀 · 浮层菜单：90% 纸色玻璃与两头都够的键位灰（2026-11-29）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `b68b1c4`）
> 起点：第十一刀报告「留给下一刀」第 1 项——历史对话 / 模型下拉 / 权限菜单未量。
> 范围：16 套皮肤 × 明暗两档，共 32 个状态；3 个面板，共 448 个样本。

---

## 一、结论

三个浮层共用族里 64% 的 `--lg-fill` + 整幅 sheen。大块卡片还能靠面积摊开，
但菜单是 12.86px 行名、9.64px 键位提示，字号一小，白光就把字压没了：

- 改前 **137 / 448** 个样本低于 4.5:1；
- 最差「绯青 · 夜色 / 浅色」模型菜单行名 **2.28:1**；
- 模型菜单在深色档普遍 **2.81–3.06**，深色皮肤切浅色模式也在 **2.3–2.8**；
- 权限菜单键位提示在深色档 **3.35–3.93**；
- 历史对话面板靠主文字色的标题撑着，最低 5.15，本身没有大面积失败。

改后 **0 / 448** 低于 4.5，最低 **4.88:1**（「萤川 · 昼草 / 浅色」模型菜单行名）。

---

## 二、修法

### 2.1 菜单类浮层统一到 90% 纸玻璃

```css
html[data-liquid-glass="on"] .conversation-history-panel,
html[data-liquid-glass="on"] .model-select-menu,
html[data-liquid-glass="on"] .permission-menu {
  background-color: color-mix(in srgb, var(--sidebar) 90%, transparent);
  background-image: linear-gradient(
    180deg,
    color-mix(in srgb, var(--lg-fill) 24%, transparent) 0,
    transparent 40px
  );
  background-position: 0 0;
  background-size: 100% 100%;
}
```

- 10% 透光 + 22px 模糊 + 1px 顶沿高光仍在；
- 菜单是「停下来读一眼再点」的浮层，透明度让位于可读性，比输入卡的 86% 再压 4 个点；
- 不改尺寸、圆角、阴影与 z 轴，只换材质。

### 2.2 9.64px 键位提示：二级灰向主文字偏 28%

权限菜单的键位提示原本吃 `--text-faint`。只改二级灰时：

- 深色档从 3.35 抬到 4.28–4.99，但「青瓷 · 昼镜 / 深色」仍 4.28；
- 浅色档反而只有 4.16–4.49，因为浅底上的二级灰不够深。

最终取 `color-mix(in srgb, var(--text-secondary) 72%, var(--text-primary))`：
深色下更亮、浅色下更深，两个方向一起抬，且仍比选项文字轻一档。

```css
html[data-liquid-glass="on"] .permission-menu .permission-keys {
  color: color-mix(in srgb, var(--text-secondary) 72%, var(--text-primary));
}
```

不动全局 `.list-keys`，其它浮层的键位提示保持原样。

---

## 三、改后实测

| 面板 | 改前最低 | 改后最低 |
| --- | --- | --- |
| 模型菜单（12.86px 行名/值） | 2.28:1 | **4.88:1** |
| 权限菜单（9.64px 键位提示） | 3.35:1 | **5.09:1** |
| 历史对话（10.71px 条数/摘要） | 5.15:1 | **5.90:1** |
| 全部 448 个样本 | 137 个 < 4.5 | **0 个 < 4.5** |

最低的 4.88 出现在「萤川 · 昼草 / 浅色」的模型菜单行名；权限菜单最低 5.09
（「青瓷 · 昼镜 / 深色」键位提示）。

真机截图：

- `.screenshots/wave12-model-dark.png`（绯青澄光 / 深色，模型菜单 2.81 → 6.38）
- `.screenshots/wave12-model-firefly-light.png`（萤川昼草 / 浅色，最低 4.88）
- `.screenshots/wave12-perm-sakura-dark.png`（樱站昼樱 / 深色，键位提示可读）

> 量法备注：`color-mix()` 在 Chromium 的计算值是 `color(srgb 0.30 0.32 0.34)`，
> 解析器要按 0–1 小数乘 255；按旧的 `rgb()` 正则读会把颜色读成近黑，
> 得到 1.6–2.3 的假低值。本刀已修正 `scratch/audit-panels.mjs` 的解析。

---

## 四、门禁

- `liquid-glass-material.test.ts` 新增一条：菜单浮层必须含 `--sidebar 90%`、
  `transparent 40px`、`background-size: 100% 100%`，且不含 `--lg-sheen`；
  权限键位提示必须是「二级灰 72% + 主文字 28%」的混合；9 条通过。
- 全量 `pnpm test`：**542 文件 / 6790 通过 / 2 跳过（6792）**。
- `pnpm typecheck`：6 个 tsconfig 通过。
- `pnpm lint:budget`：1048 份文件通过。
- 构建 `pnpm --filter @mochen/desktop build` 5.08s；JS 1,796.46 kB，>500kB 警告仍在。

---

## 五、留给下一刀

1. **浮层不止这三个**：`.list-popover`、`.command-palette`、引用菜单、阶段浮层
   仍在 64% 档，需按同一量法继续抽查。
2. 菜单到 90% 后视觉上已接近「烟色玻璃板」；若要保留更强透光，需要先造一档
   **低强度 sheen**（现在 0.58 的整幅白光不能直接用在 12px 字上）。
3. 指针跟随高光（`::after` 的径向白光）没有从菜单上撤；指针压到行名附近时
   仍可能局部抬亮，需真机带指针复量。
4. 渲染层仍是单 chunk 1.80MB、主进程启动瓶颈仍未测。

# 液态玻璃第九刀 · 16 套皮肤 × 明暗抽查：左栏那层白光（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `679da06`）
> 本轮性质：前八刀都在默认皮肤（绯青·澄光/夜色）上验。第九刀把**16 套皮肤 × 明暗两档**
> （32 个状态）真正跑一遍，找「token 算得出、屏幕上却读不出」的组合。

---

## 一、结论

32 个状态里，唯一被抓到的硬缺陷在**左栏导轨**：

- 旧规则 `background-color: color-mix(in srgb, var(--lg-fill) 50%, transparent)`。
  `--lg-fill` 自身带 0.72–0.81 的 alpha，对半稀释后只剩 **0.36–0.41**；
- 再叠一层 `--lg-sheen`：斜向白光在 285×902 的整条导轨上铺开，
  左上角 0.58 的白把深玻璃整块提亮。

压在深色插画上还能糊弄；换到亮底插画（樱站昼樱、暖砂昼颜、绯青夜色在浅色模式）
开深色档时，左栏变成一块浅粉/浅蓝磨砂板：

| 状态（真机） | 主文字 | 分组标题 |
| --- | --- | --- |
| 樱站 · 昼樱 / 深色 | 4.17:1 | 2.3:1 |
| 绯青 · 夜色 / 浅色 | 4.17:1 | 2.3:1 |
| 最差组合 | 2.0:1 | 1.0:1（字与底几乎同色） |

改法只动 `liquid-glass.css` 一条规则：

1. 导轨底色改吃皮肤自己的 `--sidebar` 纸色，**86% 不透明**：仍留 14% 透光与 22px 模糊；
2. 撤掉整幅 `--lg-sheen`，换**顶沿 180px 内收干**的 24% `--lg-fill` 薄光：
   导轨仍属玻璃族（同一枚填充 token），但不再把顶半段提成一整片白雾；
3. 补一道 `inset 0 1px 0 var(--lg-specular)` 顶沿高光，玻璃的上表面不丢；
   外投影仍然不给（贴窗缘会被裁掉，白付 GPU）。

改后 32 个状态逐状态量（把文字填成透明后截导轨、取文字正下方真实玻璃像素，
再按 WCAG 算对比度）：

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| 主文字最低对比度 | 2.0:1 | **8.25:1** |
| 主文字低于 4.5:1 的状态 | 大量 | **0 / 32** |
| 分组标题（三级灰） | 最低 1.0:1 | 恢复为纸面原本的 3–4:1 层级（装饰性灰字，非正文） |

截图（1440×902、DPR 1.5、紧凑密度）：

- `.screenshots/wave9-fix-sakura-dark.png`——樱站·昼樱 / 深色，修后左栏回到深梅色，字读得出；
- `.screenshots/wave9-fix-torii-light.png`——朱径·昼鸟 / 浅色；
- `.screenshots/wave9-fix-xi-night-light.png`——绯青·夜色 / 浅色，深蓝导轨；
- `.screenshots/wave9-fix-lamp-light.png`——暖砂·昼颜 / 浅色；
- 修前对照：`.screenshots/wave9-skin-1-light.png` ～ `wave9-skin-8-dark.png`（8 张，
  4 套皮肤 × 明暗；其中樱站深色那张就是「浅字压浅玻璃」的原样）。

---

## 二、怎么量的（不是看图猜）

在真机 CDP 会话里循环 16 套皮肤 × 2 档，每档：

1. 皮肤广场点「换上」，`appearance.update({ mode })` 切档，`layout.showWorkspace()` 回工作台；
2. 取左栏里 10 个固定文字位的 rect 与 `getComputedStyle().color`；
3. 给左栏内所有文字注入 `color: transparent` + `-webkit-text-fill-color: transparent`
   （布局不变），只截左栏 285×902 区域——此时文字正下方的像素就是**真实玻璃底**；
4. 用 canvas 解 PNG，按元素中心取像素，按 WCAG 公式算 `(L1+0.05)/(L2+0.05)`。

之前一版拿「插画像素 + `--lg-fill` 手算合成」量，漏掉了 sheen 与 `backdrop-filter`
的 `brightness(1.04)/saturate(1.35)`，把樱站深色量成 3.7；换成「把字挖掉再截」之后
才和肉眼一致。**结论：玻璃上的对比度不能靠 token 推算，必须量渲染色。**

循环结束后整份 `settings` 原样写回：模式 light、light/dark skin 都是 `xi-day`、
紧凑密度、玻璃 on、浓郁档，与抽查前一致。

---

## 三、为什么不是把 alpha 抬到 0.94

也试过：`--sidebar` 94% + 无 sheen，主文字能过 4.5，但 14% 透光只剩 6%，
左栏读成一块实心纸板，与中栏的玻璃不再是同一套材质。

86% 是这轮量的折中：

- 主文字最低 8.25:1，远离阈值；
- 仍能透过 14% 看到插画色相（樱站深色顶部还有一点梅粉，不是死黑）；
- sheen 只留顶部 180px、24% 填充色，不再是整幅 0.58 的白。

---

## 四、验证与门禁

| 项 | 结果 |
| --- | --- |
| `pnpm typecheck`（6 个 tsconfig） | 通过 |
| `pnpm test` | **542 文件 / 6788 通过 / 2 跳过（6790）** |
| `pnpm lint:budget` | 1048 份文件通过（单文件 ≤800 行） |
| `pnpm --filter @mochen/desktop build` | 2.4s；`index-B2B-oMLf.js` 1,796.46 kB、`index-B-zzWcdV.css` 368.34 kB |
| `liquid-glass-material.test.ts` | 7 条通过（左栏仍含 `var(--lg-fill)` 与 `blur(var(--lg-blur))`） |

只改了一个文件：`apps/desktop/src/renderer/src/styles/liquid-glass.css`（+23 / −8）。
没有新增 DOM、没有新增运行时计算、没有改任何皮肤 token；侧栏的 `backdrop-filter`
仍是原来那一条，性能账不变（反而少了一整幅 sheen 渐变要合成）。

---

## 五、留给下一刀

1. 三级灰（分组标题、计数、细则）在导轨上仍是 3–4:1，属于装饰性灰字。
   若要按正文 AA 统一，得单独抬 `--text-tertiary` 在侧栏的消费，不要动全局 token。
2. 其余玻璃面（对话栏头 76% fill、编辑器栏头 76% fill）这轮**没有**做 32 状态量；
   它们面积小、文字以主色为主，先用同一套「挖字截图」法抽查，再决定要不要跟。
3. 渲染层仍是单 chunk 1.80MB，Vite >500kB 警告未拆包；主进程启动瓶颈仍未测。

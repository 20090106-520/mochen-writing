# 液态玻璃第十三刀：章节操作菜单 / 上下文面板 / 审稿菜单

日期：2026-11-29
分支：`feat/liquid-glass-wave2`

## 结论

三个浮层 16 套皮肤 × 明暗共 32 状态、384 个文字样本全部达到 4.5:1，最低 4.62（章节操作菜单，改前即如此）。上下文面板从大面积 2.49–3.84 抬到 4.85 起，审稿键位从 4.49 抬到 6.22 起。改动只涉及材质底色与键位提示字色，没有动结构、尺寸和交互。

## 基线

同一套量法在 32 状态下逐面板采样：

- **上下文面板**：深色档普遍 2.49–3.84。装配说明最低 2.49–2.52，压力副行 2.54–2.78，压力主行 3.34–3.84；浅色模式配深色皮肤的 8 个状态落在 2.7–3.8。24/32 状态出现低于 4.5 的样本。
- **章节操作菜单**：深色档 5.35–6.90，浅色档 5.39 起，本身通过；最低是 `晴窗 · 夜颜 / 浅色` 的 4.62。
- **审稿菜单**：选项主文字通过；键位提示 5.19–5.81，但 `晴窗 · 夜颜 / 浅色` 只有 4.49，卡在门槛下。

共同原因仍是同一族：`.context-meter-panel` 与 `.review-menu` 用 64% `--lg-fill` 加整幅 sheen，小字直接压在透光最强的位置。

## 修法

1. 把 `.context-meter-panel`、`.review-menu` 并入第十二刀建立的 90% 纸色玻璃组：`--sidebar` 90% 纸色、撤整幅 sheen、只留 40px 内收的 24% 顶光、`background-size: 100% 100%`。
2. 键位提示从 `--text-faint` 抬到 `color-mix(in srgb, var(--text-secondary) 72%, var(--text-primary))`，权限菜单与审稿菜单共用这一行。
3. 章节操作菜单未改：它已经过线，最低值来自皮肤自身的纸色，不是玻璃稀释。

## 实测

`scratch/audit-panels2.mjs`，32 状态 × 3 面板 × 4 个量点：

| 面板 | 样本 | 最低 | 最高 | 低于 4.5 |
| --- | --- | --- | --- | --- |
| 章节操作菜单 | 96 | 4.62 | 15.16 | 0 |
| 上下文面板 | 192 | 4.85 | 14.32 | 0 |
| 审稿菜单 | 96 | 6.22 | 14.31 | 0 |
| 合计 | 384 | 4.62 | 15.16 | 0 |

分项最低：上下文装配说明 4.85、压力主行/副行 4.88、类别 5.93、字数 5.98；审稿选项 7.74、键位提示 6.22。

截图：

- `wave13-context-dark.png`：绯青·澄光 / 深色，上下文面板仍是半透明深玻璃，正文可读。
- `wave13-review-night-light.png`：晴窗·夜颜 / 浅色，审稿菜单键位不再挤成浅灰。

## 门禁

- `pnpm test`：542 文件 / 6790 通过 / 2 跳过（6792）。
- `pnpm typecheck`：6 个 tsconfig 全过。
- `pnpm lint:budget`：1048 份文件通过。
- `pnpm --filter @mochen/desktop build`：5.06s，产物照旧只有 >500 kB 体积警告。
- `liquid-glass-material.test.ts` 9 条通过，断言已覆盖 `.context-meter-panel`、`.review-menu` 的 90% 纸色组与两处键位混色。

## 遗留

- `.list-popover`、`.command-palette`、行内引用菜单、阶段浮层、`.model-select-main` / submenu、`.tool-roster`、`.composer-context-menu`、`.review-score`、`.ai-slop`、`.cast-check`、`.timeline-check`、`.foreshadow-ledger`、`.volume-outline`、`.change-history`、`.toast`、`.material-panel`、`.scroll-to-bottom`、`.redeem-sheet`、`.notification-center` 仍未逐面量对比度。
- 菜单上的指针跟随高光（`::after` 径向白光）仍在；本轮不带指针采样，极端贴边位置未复量。
- 章节操作菜单最低 4.62 是当前最薄的一处，后续若该皮肤纸色再调深，需要重新量。

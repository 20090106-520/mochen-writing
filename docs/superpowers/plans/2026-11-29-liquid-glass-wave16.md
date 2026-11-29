# 液态玻璃第十六刀：人物核对 / 时间线核对 / 伏笔台账

日期：2026-11-29
分支：`feat/liquid-glass-wave2`

## 结论

三块审稿核对浮层 16 套皮肤 × 明暗共 32 状态、320 个文字样本全部达到 4.5:1，最低 4.87。三块都从 2.63–3.75 的说明文字抬到 4.87 起，空态与标题本来就在 5.2 以上。

## 基线

- **人物核对**：说明 2.78–3.75，空态 5.01–6.95，标题通过。
- **时间线核对**：说明 2.78–3.69，空态 5.01–6.89。
- **伏笔台账**：说明 2.63–3.52，计数 3.17（樱站夜樱浅色），空态 5.01–6.94。
- 共同点仍是 64% `--lg-fill` 加整幅 sheen：标题字号大能撑住，12px 说明一压就掉到 3 左右。

三块当前都是空态：这本书没有人物卡、没有时间线、没有伏笔文稿。量和修的都是标题、说明、空态、计数这四类。

## 修法

`.cast-check`、`.timeline-check`、`.foreshadow-ledger` 并入 90% 纸色玻璃组：`--sidebar` 90% 纸色、撤整幅 sheen、40px 内收顶光、`background-size: 100% 100%`。三块与通知中心、审稿打分、素材库、改稿历史同一族，不改结构。

## 实测

`scratch/audit-panels5.mjs`，32 状态 × 3 面板：

| 面板 | 样本 | 最低 | 最高 | 低于 4.5 |
| --- | --- | --- | --- | --- |
| 人物核对 | 96 | 4.87 | 14.32 | 0 |
| 时间线核对 | 96 | 4.87 | 14.32 | 0 |
| 伏笔台账 | 128 | 4.87 | 14.20 | 0 |
| 合计 | 320 | 4.87 | 14.32 | 0 |

最低状态集中在 `青瓷 · 昼镜 / 深色` 与 `萤川 · 昼草 / 浅色` 的空态 4.87；说明文字最低 4.87–5.0。

截图：

- `wave16-cast-dark.png`：青瓷·昼镜 / 深色，人物核对。
- `wave16-timeline-light.png`：萤川·昼草 / 浅色，时间线核对。
- `wave16-foreshadow-light.png`：樱站·夜樱 / 浅色，伏笔台账。

## 门禁

- `pnpm test`：542 文件 / 6791 通过 / 2 跳过（6793）。
- `pnpm typecheck`：6 个 tsconfig 全过。
- `pnpm lint:budget`：1048 份文件通过。
- `pnpm --filter @mochen/desktop build`：成功，本轮首次 5.28s；收尾复核时本机 CPU 94%，同一产物 19.33s，非代码回归。仍有 >500 kB 体积警告。
- `liquid-glass-material.test.ts` 10 条通过，纸色组断言已覆盖三块新浮层。

## 遗留

- 三块目前只有空态。有真实人物卡 / 时间线条目 / 伏笔条目后，行标题、证据引文、跳转链接、分组标题还没量。
- `.composer-context-menu`、`.tool-roster`、`.model-select-main` / submenu、`.toast`、`.scroll-to-bottom`、`.redeem-sheet`、`.volume-outline` 仍未逐面量。
- 指针跟随高光仍在，本轮仍不带指针采样。
- 截图时 Electron 窗口被系统挡到后台（`document.visibilityState=hidden`），`Page.captureScreenshot` 会挂住；真机复现方法：用 `ShowWindow(SW_RESTORE)` 抬回前台再截。

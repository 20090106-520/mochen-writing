# 液态玻璃第十四刀：通知中心 / 审稿打分 / 去 AI 味

日期：2026-11-29
分支：`feat/liquid-glass-wave2`

## 结论

三块大浮层 16 套皮肤 × 明暗共 32 状态、704 个文字样本全部达到 4.5:1，最低 4.84。除了材质，本刀还揪出一个**层叠 bug**：通知中心整块沉在消息流下面，肉眼只看到一层淡影、鼠标也点不到。栏头抬一档后，面板才真正浮起来。

## 基线

- **审稿打分 / 去 AI 味**：64% `--lg-fill` 加整幅 sheen，说明、档位、读数普遍 2.28–3.5；浅色模式配深色皮肤尤其差。
- **通知中心**：第一次量到的 5.15 是假读数——面板实际被 `.conversation-scroll-shell` 盖住，采样采到的是下面的消息流。把栏头层叠修好后复量，真实值只有 2.66–3.68。
- 三块合计 704 个样本，修前 256 个低于 4.5。

## 根因

栏头 `.conversation-header` 一上 `backdrop-filter` 就自成一个层叠上下文；通知中心挂在栏头里，`z-index: 62` 也出不了这一层。后面的 `.conversation-scroll-shell` 是 `position: relative`，按绘制顺序把整条消息流盖在栏头上。真机上：

- `document.elementFromPoint(面板中心)` 命中的是 `.user-line`，不是面板；
- 面板背景只剩 59% 的 `--lg-fill`，文字被消息流压成淡影；
- 第十二刀“历史对话截图未拍到面板”也是同一个根因，当时误判成截图脚本问题。

## 修法

1. `html[data-liquid-glass="on"] .conversation-header { position: relative; z-index: var(--z-raise-1); }`，栏头抬一档，栏头里的浮层才能浮在消息流上。只改层叠，不动布局。
2. `.notification-center`、`.review-score`、`.ai-slop` 并入 90% 纸色玻璃组：`--sidebar` 90% 纸色、撤整幅 sheen、40px 内收顶光、`background-size: 100% 100%`。
3. 审稿打分 / 去 AI 味的主操作是「纸底 + 强调色字」，浅色艺术皮肤上只有 3.34–4.46。把强调色向主文字收 28%，暗色皮肤变亮、亮色皮肤变深，仍保留强调色的相。
4. `liquid-glass-material.test.ts` 增至 10 条：覆盖三块新浮层、主操作混色、栏头层叠。

## 实测

`scratch/audit-panels3.mjs`，32 状态 × 3 面板：

| 面板 | 样本 | 最低 | 最高 | 低于 4.5 |
| --- | --- | --- | --- | --- |
| 通知中心 | 160 | 4.84 | 14.20 | 0 |
| 审稿打分 | 256 | 4.87 | 14.32 | 0 |
| 去 AI 味 | 288 | 4.87 | 14.32 | 0 |
| 合计 | 704 | 4.84 | 14.32 | 0 |

最低状态是 `萤川 · 昼草 / 浅色` 的通知时间和详情 4.84；去 AI 味主操作最低 5.05（`樱站 · 夜樱 / 浅色`）。

截图：

- `wave14-notify-dark.png`：绯青·澄光 / 深色，通知中心完整浮在消息流之上，可点、可读。
- `wave14-review-dark.png`：绯青·澄光 / 深色，审稿打分。
- `wave14-slop-sakura-light.png`：樱站·夜樱 / 浅色，去 AI 味，主操作不再发虚。

## 门禁

- `pnpm test`：542 文件 / 6791 通过 / 2 跳过（6793）。
- `pnpm typecheck`：6 个 tsconfig 全过。
- `pnpm lint:budget`：1048 份文件通过。
- `pnpm --filter @mochen/desktop build`：5.34s，仍有 >500 kB 体积警告。
- `liquid-glass-material.test.ts` 10 条 + `z-ladder.test.ts` 9 条通过。

## 遗留

- `.list-popover`、`.command-palette`、行内引用菜单、阶段浮层、`.material-panel`、`.change-history`、`.model-select-main` / submenu、`.tool-roster`、`.composer-context-menu`、`.toast`、`.scroll-to-bottom`、`.redeem-sheet` 仍未逐面量对比度。
- 栏头层叠修复会让历史对话面板也真正浮起来；第十二刀那批历史面板数据需要在后续刀次重测，不能继续引用。
- 菜单/面板上的指针跟随高光仍在，本轮仍不带指针采样。

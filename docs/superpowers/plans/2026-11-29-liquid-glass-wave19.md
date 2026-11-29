# 液态玻璃第十九刀：空字段的 0.7 透明度 / 保存失败反馈

日期：2026-11-29
分支：`feat/liquid-glass-wave2`

## 结论

这一刀抓到一个比色值更隐蔽的问题：`.outline-field.is-blank` 整格写了 `opacity: .7`，字、虚线边、背景一起被淡化。之前的采点脚本只读 `getComputedStyle().color`，把 0.7 漏掉了，所以第十八刀报的 4.75 只对填了值的格子成立；空字段实拍只有 2.78–4.21。

把玻璃模式下的空字段恢复 `opacity: 1`（虚线边和透明底已经足够区分「没写」），再给保存 / 生成失败反馈的红字收进主文字，32 状态 160 个样本全部过线，最低 4.88。

## 基线

`scratch/audit-feedback7.mjs`：每状态先在第一格里输入一个字符，再点「按纲起草」触发「还有没保存的改动」的失败提示。

- **空字段名 / 空字段值**：2 项 × 32 状态 = 64 样本，全部低于 4.5，浅色 2.78–2.95，深色 3.17–4.21。最低 2.78（萤川·昼草浅色空字段值）。
- **失败提示**：22 个可见状态全部低于 4.5，最低 2.46（青瓷·昼镜深色、暖砂·昼颜深色），最高 3.22。
- **章数 / 还缺项**：本身通过，最低 4.88。

合计 160 样本，86 个失败。

## 根因

1. `.outline-field.is-blank { opacity: 0.7 }` 是整格透明，不是只淡背景。文字的前景 alpha 实际变成 0.7，压在纸色玻璃上就掉到 3 以下；`getComputedStyle().color` 仍返回不透明的 `rgb`，旧采点看不见这一层。
2. `.volume-outline-last.is-failed`（以及顶部 `.volume-outline-error`）用裸 `--danger` 压 `--danger-soft`，12px 小字在深浅两种皮肤里都只有 2.5–3.2。

## 修法

1. `html[data-liquid-glass="on"] .outline-field.is-blank { opacity: 1; }`。虚线边、透明底、斜体占位仍在，空与不空不靠透明度区分。
2. `.volume-outline-last.is-failed` 与 `.volume-outline-error` 共用 `color-mix(in srgb, var(--danger) 55%, var(--text-primary))`。危险色向主文字收 45%，色相还偏红。
3. 采点脚本改为沿祖先链累乘 `opacity`，并把 `fg.a` 乘上有效透明度；以后不会再被整格透明骗过去。
4. 材质测试补 `.outline-field.is-blank` 的 `opacity: 1` 与失败反馈的 55% 混色断言。

## 实测

| 区域 | 样本 | 最低 | 最高 | 低于 4.5 |
| --- | --- | --- | --- | --- |
| 失败提示 / 空字段 / 章数 / 还缺项 | 160 | 4.88 | 8.29 | 0 |

最低 4.88（萤川·昼草浅色章数、青瓷·昼镜深色空字段），失败提示修复后 5.08–8.29。

截图：

- `wave19-feedback-light.png`：绯青·澄光 / 浅色，第一格改成「林夜x」后点按纲起草，底部红色提示完整可见，相邻空字段的「没写」不再发虚。
- `wave19-feedback-dark.png`：樱站·夜樱 / 深色，同一状态。

## 门禁

- `pnpm test`：542 文件 / 6791 通过 / 2 跳过（6793）。
- `pnpm typecheck`：6 个 tsconfig 全过。
- `pnpm lint:budget`：1048 份文件通过。
- `pnpm --filter @mochen/desktop build`：成功，5.37s；>500 kB 警告仍在。
- `liquid-glass-material.test.ts`：10 条通过。

## 遗留

- 「保存本章」真正写盘成功 / 冲突失败的反馈态没有量；本轮只触发了「未保存就按纲起草」这条本地失败。
- 「生成章纲」的成功结果、同名大纲禁用态、生成中状态没有量。
- 顶部 `.volume-outline-error`（读盘失败）与底部失败提示共用同一条色规则，但没造出真实的读盘失败。
- `.outline-voices` 仍无数据：当前三本测试书的设定条目没有 `voice` 字段，无法真实渲染。
- 禁用按钮的 `opacity: .5` 仍存在；WCAG 对禁用控件豁免，但视觉上偏淡，是否抬到 .7 待定。

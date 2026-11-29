# 液态玻璃第二十一刀：交稿体检浮层

日期：2026-11-29
分支：`feat/liquid-glass-wave2`

## 结论

这一刀把右栏最后一个还压在不透明白底上的浮层——**交稿体检**——收进了纸色玻璃族，并补上了它真正缺的那层模糊：

1. `.submission-check` 并入 90% 纸色玻璃组，底色与卷纲、历史对话、通知中心读同一张纸。
2. 第一次截图发现面板只有「90% 纸色 + 10% 透光」，正文压在下面照样读得出来——原因是它只进了 90% 组，**没进族里那条 `backdrop-filter` 总规则**。补进族之后才有 `blur + saturate`，面板从半透明纸变成磨砂玻璃。
3. 条目态的两枚状态胶囊原本是裸色：盲定位 / 待修浅色只有 **2.91**，已修深色 **3.94**。待修与盲定位改成 `--warning 55% + 主文字`，已修改成 `--success 60% + 主文字`，错误行改成 `--danger 55% + 主文字`。
4. 空态与条目态各 32 状态 × 6 项，合计 **384 样本，0 个低于 4.5，最低 4.88**。

## 基线

- **材质**：改前 `.submission-check` 在 `submission-checklist.css` 里是不透明白底，没有 `backdrop-filter`；它是右栏浮层里唯一没进玻璃族的例外。截图 `wave21-submission-before.png` 留了原样。
- **空态**：32 状态 × 6 项 = 192 样本。只进 90% 组时全过，最低 4.83（萤川·昼草浅色计数）。
- **条目态**：临时书 `scratch/demo-book-check`（demo-book 副本）向 `submissionChecklist.items` 注入两条示例条目——一条带行号可跳（`slop|demo`），一条盲定位（`foreshadow|demo`），再点「已修」形成 1 待修 / 1 已修。默认皮肤浅色量到 `.submission-check-where.is-blind` 与 `.is-todo.is-active` **2.91**，`.is-fixed.is-active` 深色 **3.94**。

## 根因

1. **材质缺层**：90% 组规则只写 `background-color`、顶光、`background-size`，没有 `backdrop-filter`。组里的其它面板（卷纲、历史对话、通知中心）同时还在族的基础选择器里，模糊由那条总规则给；`.submission-check` 只进了组、没进基础选择器，于是只得到「90% 纸 + 10% 透光」。10% 的透光没有模糊兜底，底下正文会直接透上来。
2. **状态色裸奔**：`submission-checklist.css` 里盲定位、待修、已修直接吃 `--warning` / `--success`，这两个语义色是为「浅底上的色块」调的，压在 90% 纸色玻璃上、尤其浅色皮肤里，饱和度与明度都不够。
3. **错误行同病**：`.submission-check-error` 裸 `--danger`，与第十九刀卷纲失败提示同一类问题，一并收掉。

## 修法

1. `.submission-check` 加入族的基础选择器（与 `.volume-outline` 同处），获得 `border-color: var(--lg-ring)`、`--lg-fill` 底、sheen、`--lg-shadow` 与 `backdrop-filter: blur(var(--lg-blur)) saturate(var(--lg-saturate)) brightness(1.04)`。
2. 90% 组继续覆盖底色为 `color-mix(in srgb, var(--sidebar) 90%, transparent)`，40px 内收 24% 顶光、`background-size: 100% 100%`、不铺整幅 sheen；族提供模糊，组只负责纸色与光形，不重复叠第二层模糊。
3. 同步补进 hover 抬档、`prefers-reduced-transparency / contrast` 退回实底、`prefers-reduced-motion` 去过渡三处名单。
4. 待修 / 盲定位：`color: color-mix(in srgb, var(--warning) 55%, var(--text-primary))`；已修：`var(--success) 60%, var(--text-primary)`；错误：`var(--danger) 55%, var(--text-primary)`。色相保留，明度向主文字收。
5. 材质测试补 `.submission-check` 的 90% 组、`backdrop-filter` 与三条状态色断言（11 条）；`liquid-glass-guard` 仍 19 条通过。

## 实测

| 状态 | 样本 | 最低 | 低于 4.5 |
| --- | --- | --- | --- |
| 空态（章名 / 计数 / 覆盖说明 / 空态结论 / 页脚 / 标记提示） | 192 | 4.88 | 0 |
| 条目态（含分组标题、条目说明、已修状态） | 192 | 4.88 | 0 |
| 合计 | 384 | 4.88 | 0 |

最低出现在青瓷·昼镜深色与萤川·昼草浅色的说明文字；补模糊后面板背景从「纸色常量」变成随背后内容微调，数值整体下移约 0.05，仍全部过线。补模糊前空态最低 4.83。

截图：

- `wave21-submission-light.png`：绯青·澄光 / 浅色，纸色玻璃体检面板，1 待修 · 1 已修，含盲定位胶囊与已修胶囊。
- `wave21-submission-dark.png`：樱站·夜樱 / 深色，同一状态。

## 门禁

- `pnpm test`：542 文件 / 6792 通过 / 2 跳过（6794）。
- `pnpm typecheck`：6 个 tsconfig 全过。
- `pnpm lint:budget`：1048 份文件通过。
- `pnpm --filter @mochen/desktop build`：成功，5.14s；JS 1,796.57 kB、CSS 372.03 kB，>500 kB 警告仍在。
- `liquid-glass-material.test.ts`：11 条通过；`liquid-glass-guard.test.ts`：19 条通过。

## 遗留

- 面板高度到 620px 时页脚说明会滚出视野，标记提示需滚动才看得到；是否要压缩文案待定。
- 交稿体检的刷新中 / 刷新失败态、关闭后焦点回归未逐面走查。
- `.model-select-main`、`.model-select-submenu`、`.toast`、`.scroll-to-bottom`、`.redeem-sheet` 仍未逐面量；`.list-popover` / `.command-palette` 经确认不存在。
- 菜单/面板指针跟随高光从未带指针采样；小字附近局部抬亮是否处理用户未表态。

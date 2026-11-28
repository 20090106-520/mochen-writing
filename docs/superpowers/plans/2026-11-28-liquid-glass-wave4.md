# 液态玻璃第四刀 · 深色逐页走查与视图切换条收口（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `62c9744`）
> 本轮性质：把上一轮欠的**深色逐页走查**补上，只修走查中真正看出来的那一处几何缺陷。

---

## 一、先说结论

1. 深色下逐页走查了 6 个面：工作台（对话+编辑器）、设置·外观、设置·模型配置、技能库、皮肤广场、存稿仪表。
   **没有发现掉对比度、看不清字、卡片翻色这类硬伤**；玻璃的深底不透明度仍在 0.78 以上，白字没有糊在浅玻璃上。
2. 走查逮到一处**几何缺陷**：编辑器里的「编辑 / 分栏 / 预览」分段控件被 grid 的默认 `stretch` 拉成了
   **整行 485px 的灰色横条**（控件本身只有 176px）。浅色下 muted 只比纸面深 6/255，几乎看不出来；
   深色下它比编辑器底亮 7/255，整行读成一条横搁在正文上方的灰架子——上一轮说的「五条横带」，有一条是它。
3. 修法一行：`.editor-view-switch { justify-self: start; }`。控件回到 176px，行背景透出 `--editor`；
   槽底仍是 `--surface-muted`，三枚钮的字色对比度 **4.71 / 4.73 不变**（不动那组已验过的数）。

---

## 二、深色逐页走查（当前皮肤：维青·澄光，紧凑密度）

| 面 | 截图 | 结论 |
| --- | --- | --- |
| 对话 + 编辑器 | `.screenshots/dark-audit-home.png`（修前）/ `wave4-dark-home.png`（修后） | 编辑器横带问题见 §三；其余正常 |
| 设置 · 外观 | `.screenshots/dark-audit-appearance.png` | 卡片比页面亮一档，方向正确；分段钮选中态清楚 |
| 设置 · 模型配置 | `.screenshots/dark-audit-settings.png` | 供应商卡、状态条、开关都清楚；密钥与地址走三级字，仍可读 |
| 技能库 | `.screenshots/dark-audit-skills.png` | 页名 22px 档、搜索钮 accent 柔面、筛选胶囊一致；卡面高程正常 |
| 皮肤广场 | `.screenshots/dark-audit-skins.png` | 预览图黑边不抢；「在用」标签与按钮层级正常 |
| 存稿仪表（浮层） | 同轮走查，未单独留图 | 面板是实底（不是玻璃），见 §四 |

**范围说明**：这一轮只走了默认皮肤（维青·澄光）的明暗两态，没有把 16 套皮肤 × 2 色调逐套截图。
`liquid-glass-guard` 已经把 16 套 × 2 的玻璃文字对比度算过一遍（≥4.5），走查补的是「几何与层级」，
不是重算色值。

---

## 三、修掉的那一处：分段控件被拉成整行横条

文件：`apps/desktop/src/renderer/src/styles/editor-pane.css`（`.editor-view-switch`）

| 量 | 修前 | 修后 |
| --- | --- | --- |
| 控件宽度（1440×902，右栏 490） | **485px**（整行减 margin） | **176px** |
| 控件高度 | 27px | 27px（行高不变，正文高度不变） |
| 行背景（浅色） | `--surface-muted` 铺满 = `rgb(241 242 245)` | 透出 `--editor` = `rgb(247 248 250)` |
| 行背景（深色） | `rgb(34 44 52)` 铺满 | `rgb(27 36 45)`（与正文同底） |
| 槽内字色对比度 | 4.71 / 4.73 | 4.71 / 4.73（未动） |

原因不是「颜色选错」，是 **grid 子项的默认 `justify-self: stretch`**：`.editor-view-switch` 本来是一枚
`display:flex; padding:2px; border-radius:8px` 的分段胶囊，落进 auto 轨道后被横向拉满。
它此前一直这样，只是浅色下 muted 与纸面只差 6/255，肉眼当成「一条浅灰分隔带」；深色把差值翻到 7/255
且底色更暗，横条就显出来了。

修法只加 `justify-self: start`，不改模板、不改行号、不改行高，也不动那组为对比度调过的 muted 槽底。
浅色与深色的前后对照都在截图里：`wave4-light-home.png` / `wave4-dark-home.png`。

---

## 四、看了但**不改**的三处

1. **深色输入卡近乎不透明**：深底玻璃 alpha 被守卫钉在 ≥0.78（16 套皮肤最坏背板下仍要 4.5:1）。
   它读起来像「黑玻璃」而不是「透白塑料」，方向是对的；再透就会掉白字对比度，不动。
2. **浮层面板是实底**：`liquid-glass.css` 顶部写明了取舍——`.dialog-backdrop` 已经把整窗糊过一次，
   再给面板自己加 `backdrop-filter` 是把同一件事做两遍。所以存稿仪表、导出、搜索这些面板保持实底，
   不是漏进玻璃族。
3. **深色卡面比页面亮**：与上一轮结论一致（`--surface-card: rgb(31 41 49)` 对 page `rgb(16 25 34)`），
   是正常的高程方向，不改成「更暗的凹槽」。

---

## 五、门禁

| 项 | 结果 |
| --- | --- |
| 定点测试（chapter-brief / document-pane-readout / density / dead-css / z-ladder） | **5 文件 / 57 通过** |
| `vitest run`（全量） | **541 文件 / 6781 通过 / 2 跳过，0 失败** |
| `pnpm typecheck` | 通过 |
| `pnpm build` | 通过；产物仍是压缩版（1,753 kB JS / 359 kB CSS） |
| `pnpm lint:budget` | 通过（1046 份） |
| 真机 | 明暗各一轮截图；**已切回浅色**，未换皮肤、未改模型配置 |

---

## 六、回滚

```powershell
git checkout HEAD -- apps/desktop/src/renderer/src/styles/editor-pane.css
pnpm build
```

只回滚 `justify-self: start` 一行；控件会回到「整行灰条」的旧观感，不影响功能与行高。

---

## 七、验证原始输出

```
定点：5 files / 57 passed

pnpm typecheck
（exit 0，无输出）

vitest run
 Test Files  541 passed (541)
      Tests  6781 passed | 2 skipped (6783)
   Duration  163.34s
```

---

## 八、下一轮

1. **编辑器栏头结构**仍是最大一块：五条带 192px，页签条在 490px 下只显示 3 个字；
   要动就连 `DocumentPane.vue`、`chapter-brief-wiring` 的行号契约与固定轨道一起改。
2. **微字族**：14 处 10.71px 的 em/rem 双来源先清查，再决定抬到 11/12 档（底栏已证明 490px 没余量）。
3. **16 套皮肤 × 明暗的几何抽查**：本轮只走默认皮肤，其他皮肤的卡片高程/横带对比可能还有同类问题。
4. **主进程启动测量**与**拆包**：渲染层字节已压完，启动瓶颈不在它。

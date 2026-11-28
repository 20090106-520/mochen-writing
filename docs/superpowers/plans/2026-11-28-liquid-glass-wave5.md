# 液态玻璃第五刀 · 编辑器栏头收口（页签与视图切换并轨）（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `1fa1975`）
> 本轮性质：上一轮说的「栏头结构」正面开刀。**不推倒**，只把多出来的一根空轨道收掉。

---

## 一、先说结论

编辑器栏头从 **5 条带 / 192px** 收成 **4 条带 / 165px**，正文多出 **27px**：

| 量（1440×902，右栏 490，紧凑密度） | 修前 | 修后 |
| --- | --- | --- |
| 页头 | 50px | 50px |
| 页签条 | 42px | **42px（页签 + 编辑/分栏/预览 同住）** |
| 工具条 | 40px | 40px |
| 视图切换条 | **27px（独占一行，490px 里只有 176px 有内容）** | **0（并进页签行）** |
| 本章参考 | 33px | 33px |
| 栏头合计 | **192px** | **165px** |
| `.editor-document` 起点 / 高度 | y=192 / 674px | **y=165 / 701px** |

关键是那根 27px 轨道：里面只有一枚 176px 的分段控件，**其余 309px 是空带**。
把它并进页签行（页签条本来就有 42px 高），轨道整根删掉，正文直接多 27px。

---

## 二、结构：只包了一层，不改控件

文件：`apps/desktop/src/renderer/src/components/DocumentPane.vue`

```
<div v-if="mode !== 'dossier'" class="editor-tab-row">
  <DocumentTabBar v-if="mode !== 'dossier'" … />
  <div v-if="mode === 'manuscript'" class="editor-view-switch" …>…</div>
</div>
```

- 页签与视图切换都是「当前这份文稿怎么摆」的控制，并排是同一语义；
- `class="editor-view-switch"` 仍排在 `<ChapterReference />` 之前，模板顺序契约不变；
- dossier 闸门仍在父侧（`DocumentTabBar` 自己的 `v-if` 保留，包装层也有）——`document-pane-wiring` 的
  「闸门留在父侧、带名与关闭 aria 由父侧传」原样通过；
- 作品资料态整行不渲染，四行模板不受影响（真机量到 document y=90、h=776、footer y=866）。

CSS：`apps/desktop/src/renderer/src/styles/editor-pane.css`

```css
grid-template-rows: 50px 42px 40px auto auto minmax(0, 1fr) 36px;  /* 8 行 → 7 行 */
.editor-pane > .chapter-brief { grid-row: 5; }   /* 6 → 5 */
.editor-pane > .editor-document { grid-row: 6; } /* 7 → 6 */
.editor-pane > .editor-footer { grid-row: 7; }   /* 8 → 7 */
```

- 新增 `.editor-tab-row`：`grid-row: 2`、flex、`gap: 6px`、右侧 10px、整行底边线；
- 页签条在行里 `flex: 1 1 0; min-width: 0`，底边线交给行（避免只在页签下方有线、切换钮下方断掉）；
- 视图切换从 grid 子项变 flex 子项：`flex: 0 0 auto; align-self: center`，宽度仍是 **176px**；
- macOS 的 `has-section-tabs` 模板同步 7 行；dossier 四行模板不动。

---

## 三、真机验证

| 场景 | 结果 |
| --- | --- |
| 文稿态（1 个页签） | 行高 42；页签区 297px、切换条 176px、gap 6；正文 y=165、h=701 |
| 深色 | 页签与切换钮同排、无灰条（`.screenshots/wave5-dark-tabrow.png`） |
| 作品资料态 | 无页签行/切换条/本章参考；正文 y=90、h=776、页脚 y=866（`.screenshots/wave5-dossier.png`） |
| 查找替换条打开 | 自动落到第 4 行：本章参考 y=219、正文 y=252，不重叠（`.screenshots/wave5-find.png`） |
| 浏览态无页签 | 行仍是 42px 空带——**这是既有行为**（原来也占），本轮未动；要收得把行改成 `auto` 并加条件渲染，留给下一轮 |

截图：`.screenshots/wave5-light-home.png`、`wave5-tabrow.png`、`wave5-dark-tabrow.png`、`wave5-dossier.png`、`wave5-find.png`。

---

## 四、守卫：改了两处行号契约，理由写在测试里

| 测试 | 改动 | 为什么这是「更新契约」而不是「放宽守卫」 |
| --- | --- | --- |
| `chapter-brief-wiring.test.ts` | 本章参考 6→5、正文 7→6、页脚 8→7 | 契约本是「行号与模板子元素对位」；子元素从 8 个变 7 个，行号必须跟着变，否则才是真错位 |
| `document-pane-readout-wiring.test.ts` | 7 根行、2 根 auto、1fr 在第 5 根；行号同上 | 同上；dossier 的 4 根行与 3/4 行号断言原样保留 |

`document-pane-wiring.test.ts`（dossier 闸门、带名、关闭 aria）**一条没改**，原样通过——这是本轮最想保住的契约。

---

## 五、门禁

| 项 | 结果 |
| --- | --- |
| 定点（chapter-brief / readout / document-pane / density / dead-css） | **5 文件 / 83 通过** |
| `vitest run`（全量） | **541 文件 / 6781 通过 / 2 跳过（6783）**，154.97s |
| `pnpm typecheck` | 通过（6 个 tsconfig） |
| `pnpm build` | 通过（2.11s）；压缩版 1,753 kB JS / 359 kB CSS |
| `pnpm lint:budget` | **通过**（1046 份，含 `.mjs/.cjs`） |
| 真机 | 明暗、文稿/资料、查找条各一轮；**已切回浅色**，未换皮肤、未改模型配置 |

---

## 六、验证原始输出

```
定点：5 files / 83 passed

pnpm typecheck   （exit 0，无输出）
pnpm build       ✓ built in 2.11s（仅 Vite >500kB 单 chunk 警告，与上一轮相同）
pnpm lint:budget 行数预算通过（1046 份，含 .mjs/.cjs）

vitest run
 Test Files  541 passed (541)
      Tests  6781 passed | 2 skipped (6783)
   Duration  154.97s
```

### 行数预算：这轮先被自己拦了一次

`.editor-tab-row` 包装 + 注释让 `DocumentPane.vue` 从 799 涨到 **805 行**，第一次全量因此
`check-source-line-budget` 报 `805 > 800`（1 文件 / 1 测试失败）。收法是**只删注释与模板空行**，
不动语义：3 行注释压成 1 行、删掉包装层前后 3 个空行，压回 **800 行**（预算脚本按行尾换行计，
`Get-Content` 数到 799）。现在这个文件是**顶格状态**——下次再往里加模板，先准备腾行。

---

## 七、回滚

本轮改 4 个文件（模板、样式、2 份测试），回滚：

```powershell
git checkout HEAD -- `
  apps/desktop/src/renderer/src/components/DocumentPane.vue `
  apps/desktop/src/renderer/src/styles/editor-pane.css `
  apps/desktop/src/renderer/src/components/chapter-brief-wiring.test.ts `
  apps/desktop/src/renderer/src/components/document-pane-readout-wiring.test.ts
pnpm build
```

回滚后视图切换条回到独占 27px 行，正文少 27px；功能与交互不变。

---

## 八、下一轮

1. **页签条空态**：浏览态没有页签时仍占 42px；把行轨改 `auto` + 条件渲染可再省 42px（要再动一次行号契约）。
2. **页签多开时的可读性**：490px 下 4 个页签开始压缩，5 个进入横滚；目前能滚，但没有渐隐提示。
3. **微字族**：底栏与状态栏的 10.71px 仍未统一（上一轮已证明 490px 底栏没余量）。
4. **16 套皮肤 × 明暗的几何抽查**：本轮只走默认皮肤。
5. **主进程启动测量 / 拆包**：渲染层字节已压完，启动瓶颈不在它。

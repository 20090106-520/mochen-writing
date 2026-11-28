# 液态玻璃第六刀 · 浏览态空页签带收口（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `1fe2c2e`）
> 本轮性质：把上一轮报告里排的「浏览态无页签仍占 42px 空带」做掉。**这一刀只动 CSS，不动模板、不动行号契约。**

---

## 一、结论

在「浏览」页签下、一个浏览标签都没打开时，原来第 2 根 42px 轨道是一条纯空带（`.screenshots/wave5-browse-empty.png`）。现在这根轨道的行高收成 **0**：

| 场景（1440×902，右栏 490，紧凑） | 修前 | 修后 |
| --- | --- | --- |
| 浏览 · 无页签 · 正文起点 / 高度 | y=132 / 734px | **y=90 / 776px（+42px）** |
| 浏览 · 有 1 个页签 | y=132 / 734px | y=132 / 734px（不变） |
| 文稿 · 1 个页签 + 编辑/分栏/预览 | y=165 / 701px | y=165 / 701px（不变） |
| 作品资料 | y=90 / 776px | y=90 / 776px（不变） |

当有页签时，页签条回到 42px 正常显示；关掉最后一个浏览标签，行又归零、正文再上移 42px。

---

## 二、做法：让轨道归零，而不是删子元素

文件：`apps/desktop/src/renderer/src/styles/editor-pane.css`

```css
.editor-pane:not(:has(.section-tab)):not(:has(.editor-view-switch)) {
  grid-template-rows: 50px 0 40px auto auto minmax(0, 1fr) 36px;
}

.editor-pane:not(:has(.section-tab)):not(:has(.editor-view-switch)) > .editor-tab-row {
  min-height: 0;
  overflow: hidden;
  border-bottom: 0;
}
```

macOS 另有一条 `52px 0 40px …` 的同构规则。

为什么不按上一轮预想「把第 2 根改 `auto` + 条件渲染行」：那样删掉一个子元素，后面所有自动落格和写死行号（本章参考 5 / 正文 6 / 页脚 7）都要再改一遍契约。
现在的做法**行还在、位置还在，只是高度 0**，自动落格顺序不变，2 份行号契约一个字没动，只有一份测试新增。

命中条件刻意写成「面板里没有 `.section-tab`，也没有 `.editor-view-switch`」：
- 浏览无页签 → 命中，归零；
- 文稿哪怕页签为空，也有视图切换条 → 不命中；
- 作品资料没有 `.editor-tab-row`，且 `:has(.editor-document.is-dossier)`（(0,4,0)）压过本条 → 四行模板照旧。

---

## 三、真机撞出来的坑：嵌套 `:has()` 被整条丢弃

第一版写的是「`:has()` 里再套 `:not(:has(...))`」：

```css
.editor-pane:has(> .editor-tab-row:not(:has(.section-tab)):not(:has(.editor-view-switch)))
```

构建通过、单测也能过（单测只读文本），但真机切到浏览态后 **轨道仍是 42px**。
在页面里查证：`document.querySelector` 直接报 `not a valid selector`，翻 `document.styleSheets` 也**找不到这条规则**——Chromium 解析阶段把整条选择器丢了，不是选择器优先级问题。

摊平成挂在 `.editor-pane` 上的两个并列 `:not(:has(...))` 后即命中（实测 `querySelector` 返回面板元素，轨道变 0）。这条坑写进 CSS 注释，避免下一个人再写回去。

顺带记一个量：空页签时 `.section-tabs-bar` 自身量到 8px，但行高 0 + `overflow: hidden`，屏幕上看不见；正文位置以面板 grid 行为准。

---

## 四、验证

| 场景 | 量 |
| --- | --- |
| 浏览无页签 | `gridTemplateRows = 50px 0 40px 0 0 776px 36px`；行 0；正文 y=90 / h=776 |
| 浏览 1 个页签（`book.browse()` 打开「潮声」） | 行 42；页签 44×27；正文 y=132 / h=734；关闭钮 27×27 在右端 |
| 关掉最后一个浏览页签 | 行回到 0；正文回 y=90 / h=776 |
| 文稿态 | 行 42；正文 y=165 / h=701（与上一轮一致） |
| 作品资料态 | 4 行模板 `50 / 40 / 776 / 36`，正文 y=90 / h=776 |

截图：`.screenshots/wave6-browse-empty.png`、`wave6-browse-with-tab.png`、`wave6-tabrow-clip.png`（页签 3× 放大）、`wave6-manuscript.png`、`wave6-dossier.png`。

---

## 五、门禁

| 项 | 结果 |
| --- | --- |
| 定点（readout / chapter-brief / document-pane） | **3 文件 / 66 通过** |
| `vitest run`（全量） | **541 文件 / 6782 通过 / 2 跳过（6784）**，153.03s |
| `pnpm typecheck` | 通过（6 个 tsconfig） |
| `pnpm build` | 通过（仅既有 >500kB 单 chunk 警告） |
| `pnpm lint:budget` | 通过（1046 份；`DocumentPane.vue` 仍 800 行顶格，未再涨） |

新增一条断言在 `document-pane-readout-wiring.test.ts`：浏览无页签时第 2 根必须为 `0`、行模板仍是 7 根、行必须有 `min-height: 0 + overflow: hidden`（防止 29px 页签从 0 高行里露出来）。全量测试数由 6781 变为 6782，正是这一条。

---

## 六、验证原始输出

```
定点：3 files / 66 passed

pnpm typecheck   （exit 0，无输出）
pnpm lint:budget 行数预算通过（1046 份，含 .mjs/.cjs）
pnpm build       ✓ built（仅 Vite >500kB 单 chunk 警告，与上一轮相同）

vitest run
 Test Files  541 passed (541)
      Tests  6782 passed | 2 skipped (6784)
   Duration  153.03s
```

真机探针（关键几行）：

```
浏览无页签   rows=50px 0px 40px 0px 0px 776px 36px   rowH=0   docY=90  docH=776
浏览有页签   rows=50px 42px 40px 0px 0px 734px 36px  rowH=42  docY=132 docH=734
文稿态       rows=50px 42px 40px 0px 33.3px 700.7px 36px rowH=42 docY=165 docH=701
作品资料     rows=50px 40px 776px 36px               rowH=null docY=90 docH=776
```

---

## 七、回滚

```powershell
git checkout HEAD -- `
  apps/desktop/src/renderer/src/styles/editor-pane.css `
  apps/desktop/src/renderer/src/components/document-pane-readout-wiring.test.ts
pnpm build
```

回滚后浏览无页签恢复 42px 空带，其余场景不变。

---

## 八、下一轮

1. **页签多开**：490px 下 4 个页签开始压缩、5 个横滚，现在能滚但没有渐隐提示。
2. **微字族**：底栏 / 状态栏 10.71px 仍有 14 处；490px 底栏没余量，先要有空间才动字号。
3. **16 套皮肤 × 明暗几何抽查**：目前只走默认皮肤（维青·澄光）。
4. **主进程启动测量 / 拆包**：渲染层已压到 1.75MB 单 chunk，启动瓶颈不在它。

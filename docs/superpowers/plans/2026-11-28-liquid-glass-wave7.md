# 液态玻璃第七刀 · 页签横滚的渐隐提示（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `d40f4bb`）
> 本轮性质：490px 右栏里 5 个页签开始横滚，但滚动条是藏起来的（`scrollbar-width: none`），
> 用户看不出右边还有页签。给两端加渐隐。

---

## 一、结论

只有一个页签、没有溢出时：**不加任何渐隐**（`scrollWidth 426 = clientWidth 426`，无 `is-fade-*` 类）。

合成 8 个长标题页签（`scrollWidth 1080 / clientWidth 426`）后：

| 滚动位置 | 类 | mask |
| --- | --- | --- |
| 起点（0） | `is-fade-end` | 右端 18px 渐隐 |
| 滚到底（653） | `is-fade-start` | 左端 18px 渐隐 |
| 中间（40） | `is-fade-start is-fade-end` | 两端各 18px 渐隐 |

截图：`.screenshots/wave7-tabs-one.png`（1 个页签、无渐隐）、`wave7-tabs-fade-mid.png`（合成 8 个、两端渐隐）、`wave7-tabs-fade-mid-full.png`。

---

## 二、做法

### 状态在子组件本地算，不回头读 store

`apps/desktop/src/renderer/src/components/DocumentTabBar.vue`

```ts
function syncFades(): void {
  const el = scrollEl.value;
  if (el === null) return;
  const max = el.scrollWidth - el.clientWidth;
  fadeStart.value = el.scrollLeft > 2;
  fadeEnd.value = max > 2 && el.scrollLeft < max - 2;
}
```

- `scroll` 事件（`@scroll.passive`）+ `ResizeObserver`（面板拖宽 / 窗口缩放）+ `watch(tabs.length)`（增删页签后 `nextTick` 再量）；
- 模板把 `is-fade-start / is-fade-end` 挂到 `.section-tabs-scroll`；
- 仍是纯展示组件：不读 store、不外传事件，带名与关闭文案照旧由父侧传。

### CSS：只按类名切 mask

`apps/desktop/src/renderer/src/styles/editor-pane.css`

```css
.section-tabs-scroll.is-fade-start {
  mask-image: linear-gradient(to right, transparent 0, #000 18px);
}
.section-tabs-scroll.is-fade-end {
  mask-image: linear-gradient(to left, transparent 0, #000 18px);
}
.section-tabs-scroll.is-fade-start.is-fade-end {
  mask-image: linear-gradient(to right, transparent 0, #000 18px,
    #000 calc(100% - 18px), transparent 100%);
}
```

mask 只裁滚动内容，右端关闭钮（`.section-tabs-remove`）在滚动容器之外，不受影响；底色露出的正是 `.editor-tab-row` 的 `--editor`，明暗与 16 套皮肤自动跟。

---

## 三、真机撞出来的一个容差问题

第一版容差是 1px：

```ts
fadeStart.value = el.scrollLeft > 1;
fadeEnd.value = max > 1 && el.scrollLeft < max - 1;
```

真机 1440×902、右栏 490 下，滚到整 653（`scrollLeft` 取整、`max` 算出来是 653.x）时，右端渐隐**仍然亮着**——滚动位置和 `scrollWidth - clientWidth` 的亚像素换算差不到 1px，判定成「没到底」。
容差抬到 2px 后：起点只亮右端、底端只亮左端、中间两端都亮。2px 相对 18px 的渐隐宽度不可见，但足以吞掉取整误差。

---

## 四、验证

| 场景 | 量 |
| --- | --- |
| 1 个页签（真实书只有 1 篇） | `scrollWidth 426 / clientWidth 426`；类为空；页签 44×27 正常 |
| 8 个合成长标题页签 · 起点 | `is-fade-end`；mask = `linear-gradient(270deg, transparent 0, #000 18px)` |
| 同 · 滚到底 653 | `is-fade-start`；左端单边渐隐 |
| 同 · 中间 40 | 两端类都在；三段 mask 生效 |

合成页签只为逼出横滚：当前书只有 1 篇，正常操作滚不起来；状态机与 mask 已按真实 DOM 验过，合成节点刷新即消失。

---

## 五、门禁

| 项 | 结果 |
| --- | --- |
| 定点（document-pane-wiring / readout） | **2 文件 / 56 通过** |
| `vitest run`（全量） | **541 文件 / 6783 通过 / 2 跳过（6785）**，152.33s |
| `pnpm typecheck` | 通过（6 个 tsconfig） |
| `pnpm build` | 通过（仅既有 >500kB 单 chunk 警告） |
| `pnpm lint:budget` | 通过（1046 份） |

新增断言在 `document-pane-wiring.test.ts`：状态必须读 `scrollWidth - clientWidth`、模板必须挂两个类、CSS 必须有「两端同时渐隐」那一档。全量测试数 6782 → 6783，正是这一条。

---

## 六、验证原始输出

```
定点：2 files / 56 passed

pnpm typecheck   （exit 0，无输出）
pnpm lint:budget 行数预算通过（1046 份，含 .mjs/.cjs）
pnpm build       ✓ built（仅 Vite >500kB 单 chunk 警告）

vitest run
 Test Files  541 passed (541)
      Tests  6783 passed | 2 skipped (6785)
   Duration  152.33s
```

真机探针：

```
1 个页签   scrollW=426 clientW=426 cls="section-tabs-scroll"
8 个页签   scrollW=1080 clientW=426
  起点 0    cls="... is-fade-end"    mask=270deg 单边
  底端 653  cls="... is-fade-start"  mask=90deg 单边
  中间 40   cls="... is-fade-start is-fade-end"  mask=三段
```

---

## 七、回滚

```powershell
git checkout HEAD -- `
  apps/desktop/src/renderer/src/components/DocumentTabBar.vue `
  apps/desktop/src/renderer/src/styles/editor-pane.css `
  apps/desktop/src/renderer/src/components/document-pane-wiring.test.ts
pnpm build
```

回滚后横滚仍在（能滚），只是不再提示两端还有内容。

---

## 八、下一轮

1. **微字族**：底栏 / 状态栏 10.71px 仍有 14 处；490px 底栏没余量，得先腾空间。
2. **16 套皮肤 × 明暗几何抽查**：目前只走默认皮肤（维青·澄光）。
3. **主进程启动测量 / 拆包**：渲染层 1.75MB 单 chunk，启动瓶颈不在它。

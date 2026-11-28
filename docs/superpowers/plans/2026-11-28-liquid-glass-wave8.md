# 液态玻璃第八刀 · 活动页签回到视野（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `219e7da`）
> 本轮性质：第七刀给了横滚渐隐，但渐隐只说明「那边还有」，不保证**当前页签看得见**。
> 第 5 枚以后新开的页签、或关掉当前页签后接任的那一枚，可能整枚在视野外，用户只看到一片渐隐。

---

## 一、结论

活动页签变化时，把它推进「两端各留 18px（与渐隐同宽）的视野」，已经完整可见就一动不动。

真机（1440×902、右栏 490，临时塞 7 篇假文稿撑出横滚）：

| 动作 | 结果 |
| --- | --- |
| 依次打开到第 7 枚（活动在最后） | `scrollLeft = 604 / max 605`；活动页签在视野 283–427；只亮左端渐隐 |
| 点第 1 枚 | `scrollLeft = 0`；活动页签 0–143；只亮右端渐隐 |
| 关掉第 7 枚（接任第 6 枚） | `scrollLeft = 456 / max 457`；活动页签 283–427；只亮左端渐隐 |
| 只有 1 枚、装得下时 | 不滚动、不加渐隐（上一刀已验） |

截图：`.screenshots/wave8-tabs-reveal.png`（活动在第 7 枚、左端渐隐）、`wave8-tabs-reveal-full.png`、`wave8-tabs-after-close.png`（关掉最后枚后接任的第 6 枚仍在视野）。

临时假文稿只推进内存里的 `book.docs` 与 `browseTabs`，刷新即消失，没有写盘、没有改用户书稿。

---

## 二、做法：判定进 utils，组件只量矩形

新增 `apps/desktop/src/renderer/src/utils/tab-scroll.ts`：

```ts
export function nextTabScrollLeft(input: {
  current: number; tabLeft: number; tabWidth: number; viewWidth: number; pad?: number;
}): number
```

- 完整落在 `[current + pad, current + viewWidth - pad]`：返回 `current`（不拽列表）；
- 左边被盖住：推到 `tabLeft - pad`，不低过 0；
- 右边超出：推到 `tabRight + pad - viewWidth`，不低过 0；
- 页签比视野还宽：靠左停 0。

`TAB_SCROLL_PAD = 18` 与渐隐同宽，不另起一份数字。

组件 `DocumentTabBar.vue` 在 `activeId` 或 `tabs.length` 变化后 `nextTick` 调 `revealActive()`：量活动页签与滚动容器的 rect，算目标位置，瞬时落 `scrollLeft`（不做平滑滚动——切页签要立刻看到），最后 `syncFades()`。

单测 `utils/tab-scroll.test.ts` 5 条：可见不动、左盖、右超、超宽、留白与渐隐同值。

---

## 三、真机撞出来的坐标坑

第一版这样量：

```ts
tabLeft: tabRect.left - box.left,
```

`getBoundingClientRect()` 是**视口坐标**，已经含滚动位移。滚到 315 时，最后那枚页签的 `tabLeft` 量出来是 572，判定以为「572 落在 315–723 里，完整可见」，于是永远返回原地。
真机表现：7 枚页签、活动在最后，`scrollLeft` 卡在 315，活动页签整枚在视野外（`left 572 / view 426`）。

改成内容坐标：

```ts
tabLeft: tabRect.left - box.left + el.scrollLeft,
```

同一场景立刻滚到 `604/605`，活动页签 283–427 进入视野。

---

## 四、验证

```
7 枚（活动最后）  scrollLeft 604 / max 605
                  active 283–427 / view 426
                  cls = is-fade-start
点第 1 枚          scrollLeft 0
                  active 0–143
                  cls = is-fade-end
```

活动页签在最后时右缘与容器齐平（`427 vs 426`，1px 来自 `scrollLeft` 取整）：容器没有尾部留白，右留白在最大滚动位是不可满足的，浏览器把它夹到端点；不额外加 `padding-right`，否则平时每开一枚都白占 18px。

---

## 五、门禁

| 项 | 结果 |
| --- | --- |
| 定点（tab-scroll / document-pane-wiring） | **2 文件 / 41 通过** |
| `vitest run`（全量） | **542 文件 / 6788 通过 / 2 跳过（6790）**，150.07s |
| `pnpm typecheck` | 通过（6 个 tsconfig） |
| `pnpm build` | 通过（仅既有 >500kB 单 chunk 警告） |
| `pnpm lint:budget` | 通过（1048 份，含新增 2 个 `.ts`） |

---

## 六、验证原始输出

```
定点：2 files / 41 passed（tab-scroll 5 条 + document-pane-wiring 36 条）

pnpm typecheck   （exit 0，无输出）
pnpm lint:budget 行数预算通过（1048 份，含 .mjs/.cjs）
pnpm build       ✓ built（仅 Vite >500kB 单 chunk 警告）

vitest run
 Test Files  542 passed (542)
      Tests  6788 passed | 2 skipped (6790)
   Duration  150.07s
```

真机探针：

```
打开到第 7 枚  scrollLeft 604 / max 605
              activeLeftInView 283 / activeRightInView 427 / view 426
              cls = section-tabs-scroll is-fade-start
点第 1 枚      scrollLeft 0
              activeLeftInView 0 / activeRightInView 143
              cls = section-tabs-scroll is-fade-end
关掉第 7 枚    scrollLeft 456 / max 457
              activeLeftInView 283 / activeRightInView 427
              cls = section-tabs-scroll is-fade-start
```

---

## 七、回滚

```powershell
git checkout HEAD -- `
  apps/desktop/src/renderer/src/components/DocumentTabBar.vue
Remove-Item apps/desktop/src/renderer/src/utils/tab-scroll.ts
Remove-Item apps/desktop/src/renderer/src/utils/tab-scroll.test.ts
pnpm build
```

回滚后横滚与渐隐仍在，只是活动页签可能停在视野外。

---

## 八、下一轮

1. **微字族**：底栏 / 状态栏 10.71px 仍有 14 处；490px 底栏没余量，先要有空间才动字号。
2. **16 套皮肤 × 明暗几何抽查**：目前只走默认皮肤（维青·澄光）。
3. **主进程启动测量 / 拆包**：渲染层 1.75MB 单 chunk，启动瓶颈不在它。

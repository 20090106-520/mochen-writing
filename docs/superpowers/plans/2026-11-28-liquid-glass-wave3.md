# 液态玻璃第三刀 · 产物瘦身与页脚微字（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `7ffa83b`）
> 本轮性质：**先量后改**。砍包体是真收益；页脚微字量完发现掉字，已退回；两件「看着像 bug」的事查完不是 bug，没改。

---

## 一、先说结论

1. **渲染层产物第一次压缩**：`index.js` 4,236.12 kB → **1,753.27 kB**（-58.6%），
   `index.css` 747.64 kB → **358.71 kB**（-52.0%）。
2. **启动没有因此变快**：同机冷进程实测 DCL 429ms（压缩）vs 427ms（未压缩）、
   load 486ms vs 485ms，差异在噪声里。**瓶颈不在这 5MB 的读取与解析**。
   所以这条改动按「体积收益」记账，不按「启动优化」记账。
3. **编辑器页脚微字试过又退回**：抬到 11.79px 后，1440×902 的默认窗口里右栏只有 490px，
   「腔调 样本不足 500 字」被按钮前的渐隐吃掉「0 字」，只剩「5(」——**掉了信息，不能算升级**。
   所以页脚留在 10.71px（原值），等结构轮把底栏分组收窄再抬。
4. 顺手查掉两条「疑似缺陷」：深色卡面比页面亮是**真的**（正常），左栏「4 件」是**分组头单位**（正常）。

---

## 二、性能：只改了构建配置，没改一行运行时代码

文件：`apps/desktop/electron.vite.config.ts` → `renderer.build`

```ts
build: {
  minify: "esbuild",
  cssMinify: true
}
```

改前渲染层产物是**完全未压缩**的：`index.js` 开头就是带注释的 Vue 源码，`index.css` 保留中文注释与缩进。
electron-vite 对 main/preload 默认不压（那两个产物要看栈），但 renderer 跟着不压没有理由。

| 产物 | 改前 | 改后 | 变化 |
| --- | --- | --- | --- |
| `index.js` | 4,236.12 kB | **1,753.27 kB**（`index-dEheoteQ.js`） | -58.6% |
| `index.css` | 747.64 kB | **358.71 kB**（`index-blmSRAhn.css`） | -52.0% |

### 启动实测（同机、冷进程、1440×902）

| 版本 | DOMContentLoaded | load |
| --- | --- | --- |
| 未压缩 | 427ms | 485ms |
| 压缩后 | 429ms | 486ms |

这不是「压缩没用」，而是**这个应用的启动瓶颈不在渲染层字节数**：本地磁盘读 5MB 是毫秒级，
V8 解析几 MB 也就几十毫秒，而 DCL 的 400 多毫秒主要花在主进程建窗、IPC 与首屏数据装配上。
要继续压启动，得去量主进程与首帧数据，而不是继续在 CSS/JS 上抠。

### 代价与边界

- 打包态栈里的函数名不可读；开发态（`electron-vite dev`）不压缩，调 bug 走开发态。
  这个权衡写进了配置注释，后来者能一眼看到「为什么压、为什么不指望它提速」。
- 没有加 `eval`、没有内联脚本，CSP 不受影响；真机启动后 `window.mochen` 为 object、
  `.desktop-shell` 在、10 个 `.nav-row`、`document.styleSheets.length === 1`、标题为「墨宸 AI」，
  截图与压缩前像素级一致（`.screenshots/wave3-minified-home.png`）。
- 构建仍报 `chunks larger than 500 kB after minification`（单 chunk 1.75MB）。
  **本轮没有拆包**：拆包会改 `out/renderer/assets` 的 chunk 结构，需要先确认打包冒烟与发布脚本
  不按固定文件名断言（已查：仓库内没有代码按 `index-*.js` 名字读产物），但拆包本身要重排
  `App.vue` 的静态依赖（编辑器、导出、设置），是结构活，不能顺手做。

---

## 三、页脚微字：试过，退了

文件：`apps/desktop/src/renderer/src/styles/editor-pane.css`（`.editor-footer`）

- 旧值 `0.714286rem` 在 15px 根字号上正好是 **10.71px**——就是状态栏、左栏树、`≈1.1k tokens` 那批微字。
  底栏承载「正文 87 字 / 目标 / 保存态 / 腔调样本」四组状态，试过抬到 `0.785714rem`（11.79px）。
- 几何上没溢出：490px 窄右栏下 `.editor-footer` client/scroll 都是 489/489、高度仍 36px。
  **但视觉上掉了字**：底栏末组「腔调 样本不足 500 字」在 11.79px 下被按钮前的渐隐截到「5(」，
  而 10.71px 时整句「样本不足 500 字」完整可读（对照 `.screenshots/wave2-footer-old.png` 与 `wave3-footer.png`）。
  尺寸没溢出、信息却少了，这不是升级。
- 结论：**回退到 10.71px**。要抬这一档，得先把底栏四组状态收成三组（或让「腔调」读数单独成行/进浮层），
  属于结构活，留给下一轮，不按「改个 rem 就行」处理。

> 其余 16 处 10.71px 微字也**未动**。字号来源有 em 链与 rem 两套，逐个改会连带行高与图标基线；
> 需要先做全站字号来源清查，再统一到 11/12 档。这一轮用一次「量过不行就退」的试刀，换回一条明确约束：
> **490px 右栏的底栏宽度已经到顶，任何字号上调都必须先腾空间。**

---

## 四、查了但没改的两件事

1. **深色设置页：卡面比页面亮，是不是反了？**
   不是。实测 page `color(srgb 0.0627 0.098 0.1333 / 0.82)`、body `rgb(16,25,34)`、
   sidebar `rgb(32,42,50)`、`--surface-card: rgb(31 41 49)`。卡面比页面**略亮**，
   符合「深底上抬高一层」的高程方向；先前判断来自截图观感误差。已切回浅色，未留改动。
2. **左栏「工作项 4 件」与「对话 1」单位不一？**
   `4 件` 来自 `header.work-items-head`（工作项分组头），不是 nav-row 的计数；
   分组头带单位是语义，nav-row 只报数。两者不是同一类元素，不改。

---

## 五、为什么这轮没动编辑器栏头

真机上编辑器顶部仍是五条横带：header 50 + section-tabs 42 + toolbar 40 + view-switch 27 + chapter-brief 33 ≈ 192px。

试过两个方向，都被结构钉死：

1. **把 `.editor-view-switch` 并进 toolbar**：`chapter-brief-wiring.test.ts` 要求模板里
   `class="editor-view-switch"` 必须早于 `<ChapterReference />`、再早于 `.editor-document`；
   CSS 又钉死 `.chapter-brief { grid-row: 6 }`、`.editor-document { grid-row: 7 }`、`.editor-footer { grid-row: 8 }`。
   更关键的是 `editor-pane` 的 `grid-template-rows` 是固定轨道——把元素挪进 toolbar 后，
   第 5 行轨道仍在，**27px 一分都省不掉**，还要改多平台轨道与密度变体。
2. **纯 CSS 压高度**：五条带各自有独立语义（页签/章节/工具/视图/参考），压哪一条都要动触控目标与密度守卫，
   收益是 4~6px 级，不如留给「结构轮」一次做对。

结论：这一刀收益为负，**不做**；理由与约束记在这里，下一轮要动就连 `DocumentPane.vue`、
`document-pane-wiring`、`chapter-brief-wiring` 与固定轨道一起改。

---

## 六、门禁

| 项 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（6 个 tsconfig，零报错） |
| `vitest run`（全量） | **541 个文件 / 6781 通过 / 2 跳过，0 失败** |
| `pnpm build` | 通过；产物 1,753.27 kB JS / 358.71 kB CSS |
| `pnpm lint:budget` | 通过（1046 份，含本轮报告与配置注释） |
| `font-scale-ladder` | 通过（页脚试刀值在档内，但已回退；最终仍是 `0.714286rem`） |
| `chapter-brief-wiring` / `document-pane-wiring` | 通过（本轮未动模板与轨道） |
| 真机启动 | 压缩版正常：`window.mochen` 为 object、10 个 nav-row、样式表 1 份、浅色主题 |

---

## 七、回滚

```powershell
# 本轮只有构建配置一处代码改动；页脚已回退到原值
git checkout HEAD -- apps/desktop/electron.vite.config.ts
pnpm build   # 重新产出未压缩产物
```

回滚只影响打包体积，不影响任何运行时功能与样式。

---

## 八、下一轮（按优先级）

1. **编辑器栏头结构轮**：页签/工具/视图/参考收成两行，连模板顺序判据与固定轨道一起改。
2. **微字族清查**：17 处 10.71px 的来源（em 链 vs rem）先列清，再统一到 11/12 档。
3. **启动真瓶颈**：量主进程建窗、IPC、首屏数据装配，找出 DCL 400ms 花在哪；渲染层字节已不是矛盾。
4. **拆包**：在确认打包冒烟不依赖固定文件名后，对编辑器/导出/设置做 dynamic import。
5. **深色逐页校色**：本轮只复核了设置页，其余页面仍只有「能用」级截图。
6. **工作台空态与 `workbench-card` 117px 窄窗**、**皮肤整窗预览不写设置**：交互债，未动。

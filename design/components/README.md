# 魔渊写作 · 控件体系 v0.1

面向 Vue 3 + Vite + Electron 的一套可长期沿用的控件层。目标不是再装一套组件库，而是把
「成熟交互」和「自己的样子」拆开：行为用 MIT 的无头原语，视觉全部收进 `--kit-*` 令牌。

本次只落在 `design/components/`，**没有修改 `apps/` 下任何界面代码**。

## 先看预览

- 直接双击 [index.html](./index.html)：单文件、离线可用，纸 / 夜双主题、强调色切换、状态矩阵、源码复制都在里面。
- 整页截图：[纸色](./screenshots/preview-light.png) · [夜色](./screenshots/preview-dark.png)（1440px 宽，完整长图）。
- 预览页里的「状态矩阵」用 `.is-demo-hover / .is-demo-active / .is-demo-focus` 强制展示五种状态；真实组件用的是原生 `:hover / :active / :focus-visible`。

---

## 1. 调研：七套体系 + 三套设计规范

### 1.1 结论表

| 项目                               | 许可证                                   | 可商用 / 可复制源码                              | 整包 JS（gzip）                                         | 主题方式                               | 与现有 token 的兼容成本                                | 取舍                                    |
| ---------------------------------- | ---------------------------------------- | ------------------------------------------------ | ------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------ | --------------------------------------- |
| **Reka UI 2.10.1**（原 Radix Vue） | MIT                                      | ✅ 可商用、可改、可复制                          | 171.0 KB（全量；tree-shakable，按需只进用到的原语）     | 无样式，样式完全自己写                 | **低**：不产出任何 CSS，直接吃 `--kit-*`               | **主方案底座**                          |
| **shadcn-vue 2.x**                 | MIT                                      | ✅ 源码就是给你复制的                            | n/a（CLI 复制源码；运行时只带 Reka + Tailwind 工具类）  | Tailwind + CSS 变量                    | **中**：所有权模式可照搬，Tailwind 类要换成 token CSS  | 采用它的「代码归你」模式，不引 Tailwind |
| **Naive UI 2.43.2**                | MIT                                      | ✅                                               | 404.5 KB                                                | JS theme object + CSS-in-JS 运行时注入 | **高**：静态 token 与 JS 主题双轨，深色要维护两份      | 组件全，但和现有静态 CSS 体系打架       |
| **Element Plus 2.11.7**            | MIT                                      | ✅                                               | 281.6 KB；按需引入约 141 KB（JS+CSS / 屏，外部实测）    | SCSS 变量 + CSS 变量                   | **中高**：能桥接 CSS 变量，但组件 DOM 深、覆盖选择器多 | 团队熟、组件全，视觉改造量大            |
| **Arco Design Vue 2.59.0**         | MIT                                      | ✅                                               | 222.6 KB                                                | Less token + 深层类名                  | **高**：token 在 Less 构建期，运行时改主题不方便       | 设计干净，但定制要跟类名搏斗            |
| **PrimeVue 5.0.6**                 | **PrimeUI License**（v4 是 MIT）         | ⚠️ v5 需按 Community / Commercial / OEM 许可使用 | 365.5 KB（v4.5.5 全量）                                 | Design Token preset                    | **许可风险**（不是兼容问题）                           | **不选**：闭源商用要单独评估授权        |
| **Vuetify 3.10.5**                 | MIT                                      | ✅                                               | 主入口 17.9 KB（bundlephobia；完整框架 + CSS 远大于此） | SASS + Material Design 3               | **高**：MD3 结构与类名是另一套语言                     | Material 味太重，和文学类产品冲突       |
| **Radix Themes 3.3.0**             | MIT                                      | ✅                                               | 63.0 KB                                                 | CSS 变量                               | **不可用**：React only                                 | 只作设计规范参考                        |
| **Mantine 7.17.8**                 | MIT                                      | ✅                                               | 122.5 KB（core）                                        | CSS 变量 + theme object                | **不可用**：React only                                 | 只作交互 / API 参考                     |
| **Geist（Vercel）**                | 字体 OFL-1.1；Geist UI 代码 MIT（React） | 字体可嵌入                                       | n/a                                                     | 设计规范                               | 仅字体可用，组件不可用                                 | 参考字体与克制的黑白层次                |

> 体积口径：bundlephobia 的「整包 import」gzip 值，测于 2026-12-02。真实项目经 tree-shaking / 按需引入会显著变小；接入时应以 `vite-bundle-visualizer` 的实测为准。
> 许可证口径：以上 Vue 组件库里**没有 Apache-2.0**。若将来引入 Apache-2.0 依赖，它同样允许商用与修改，但要求保留 `NOTICE` 并附带专利授权条款；MIT 只要求保留版权与许可声明。

### 1.2 逐个说明

**Reka UI（MIT）**
Vue 3 生态里最接近 Radix Primitives 的无头库，shadcn-vue 与 Nuxt UI 的行为底座。它不提供按钮外观，只提供焦点管理、键盘导航、碰撞翻转、Roving tabindex、ARIA 关系等难写对的部分。整包 171 KB，但 tree-shaking 后只进用到的原语；对我们需要的 Select / Menu / Tooltip / Tabs，预计 20–40 KB 量级（接入时实测）。**兼容成本最低**：它没有任何样式需要覆盖。

**shadcn-vue（MIT）**
不是运行时组件库，而是「把源码复制进你的仓库」的模板。许可上最干净：复制、修改、商用都可以，只要保留 MIT 声明。它的默认样式绑定 Tailwind，本仓库不用 Tailwind，所以只借用它的**所有权模式**（组件代码归项目、无隐式升级），视觉层重写为 `--kit-*`。包体积不适用：没有运行时包，成本取决于你复制了哪些组件与 Reka 原语。

**Naive UI（MIT）**
90+ 组件、TypeScript 完整、暗色开箱即用。但主题是一个巨大的 JS 对象，样式通过 CSS-in-JS 在运行时注入。对已有静态 CSS token 的工程意味着两套主题系统并存：`data-theme` 一套、`n-config-provider` 一套，改一处容易漏另一处。整包 404.5 KB，是本次调研里最大的。

**Element Plus（MIT）**
生态最大、组件最全、团队最熟。v2 已经支持 CSS 变量，理论上可以桥接现有 token；但它的组件内部结构深，想做出完全不像 Element 的视觉，需要大量 `:deep()` 覆盖。整包 281.6 KB；按需引入一个典型界面约 141 KB（JS+CSS，外部实测）。适合「先要功能、后做品牌」的团队，不适合这次「视觉优先」的目标。

**Arco Design Vue（MIT）**
字节系设计语言，组件完整、文档好。主题走 Less 变量，运行时切换不如 CSS 变量直接；类名层级也深。整包 222.6 KB。视觉干净，但改造到「纸与夜」这套气质仍要重写一层。

**PrimeVue（v4 MIT / v5 PrimeUI License）**
这是本次调研最重要的许可发现：`primevue@4.5.5` 的 `package.json` 仍是 `"license": "MIT"`；`primevue@5.0.6` 已改为 `"SEE LICENSE IN LICENSE.md"`，并引入 `@primeui/license-manager`。官方许可页把产品拆成 Community / Commercial / OEM 等档位。结论：**闭源商业产品不要直接上 v5**；如果已有 v4 用法，锁 4.x 并保留 MIT 声明。整包 v4 约 365.5 KB。

**Vuetify（MIT）**
许可没问题，问题是设计语言：Material Design 3 的结构、波纹、阴影、间距是一整套强观点系统，和「克制的文学工具」冲突。bundlephobia 的主入口只有 17.9 KB，但完整使用组件与 CSS 后体积远大于此，不能拿主入口数字做决策。

**Radix Themes / Mantine（MIT，React only）**
两者都是成熟的设计系统，但只支持 React，不能直接进 Vue 工程。价值在于抄「规范」而不是抄代码：Radix 的 1–9 色阶、Mantine 的组件 API 与暗色策略都值得参考。我们吸收了 Radix 的「软色底 + 高对比文字」和 Mantine 的「尺寸三档」思路。

**Geist（字体 OFL-1.1；Geist UI MIT）**
Geist 字体可以合法嵌入产品（OFL-1.1），Geist UI 组件是 React 且已不是 Vercel 主推方向。本预览页没有外链字体，全部用系统字体（Inter / PingFang SC / 宋体 / 等宽），避免 Electron 离线环境出现字体缺失。

### 1.3 三条关键判断

1. **许可不是瓶颈，视觉才是。** 除 PrimeVue v5 外，请求里的 Vue 库全是 MIT；直接用、改、复制源码都合法。真正的问题是：全量库会把产品拉回它自己的样子，而改造它的成本往往高于自己写一层。
2. **「成熟」和「可控」可以拆开买。** Reka UI 负责前者（交互 / 无障碍），token 样式层负责后者（品牌 / 主题 / 密度）。这也是 shadcn 系在 React 与 Vue 两边都成立的原因。
3. **体积要看「用了多少」，不是「装了什么」。** 全量库 220–405 KB gzip；Reka 全量 171 KB 但可按原语 tree-shake。对桌面 Electron 来说，首屏体积不是最痛的，**样式冲突和升级失控**才是长期成本。

---

## 2. 主方案

**Reka UI（MIT，无头行为层）+ 自建 `--kit-*` 样式层（shadcn-vue 的所有权模式，不引 Tailwind）。**

选择理由：

- **许可站得住**：MIT，可商用、可修改、可复制；保留声明即可。
- **交互成熟**：焦点陷阱、Esc 关闭、方向键、碰撞翻转、滚动锁定、ARIA 关系这些「看起来简单、写起来全是坑」的部分交给它。
- **视觉 100% 自控**：Reka 不产出样式，现有 `--surface-* / --text-* / --accent` 可以直接桥接，不需要和第三方选择器打架。
- **体积按需**：只 import 用到的原语，不把 171 KB 全量拖进来。
- **可撤退**：本次交付的 13 个 SFC 是零依赖参考实现，今天就能用；将来需要更强的浮层能力，再按下面的映射表逐个换成 Reka，公开 API 不变。

### 2.1 接入路径

1. `pnpm add reka-ui`（MIT；只在需要更强浮层能力时）。
2. 把 `kit/*.vue` 复制到 `apps/desktop/src/renderer/src/components/ui/`。
3. 在 `styles.css` 里 `@import "./styles/tokens.css";`（或把 `tokens.css` 的内容并入现有令牌层）。
4. 深色继续用现有的 `html[data-theme="dark"]`；`tokens.css` 只翻转「墨色 / 阴影」，语义色仍由宿主决定。
5. 复杂浮层按需替换为 Reka 原语，样式类名与 props 保持不变。

### 2.2 Reka UI 映射表（生产替换用）

| 现有 SFC       | Reka UI 原语                                                                           | 替换时机                                     |
| -------------- | -------------------------------------------------------------------------------------- | -------------------------------------------- |
| `MSelect.vue`  | `SelectRoot / Trigger / Portal / Content / Viewport / Item / ItemText / ItemIndicator` | 需要虚拟列表、分组、RTL、移动端碰撞检测时    |
| `MMenu.vue`    | `DropdownMenuRoot / Trigger / Portal / Content / Item / Separator / Label`             | 需要子菜单、复选框菜单项、长列表滚动时       |
| `MTooltip.vue` | `TooltipProvider / Root / Trigger / Portal / Content / Arrow`                          | 需要多触发器共享延迟、碰撞翻转、箭头自适应时 |
| `MTabs.vue`    | `TabsRoot / List / Trigger / Content`                                                  | 需要强制挂载、懒加载、方向键自动激活策略时   |

其余 9 个（Button / Input / Segmented / Switch / Checkbox / Badge / Empty / Spinner / Skeleton）不需要行为底座，保持零依赖即可。

### 2.3 令牌契约

`tokens.css` 的核心不是新增一套颜色，而是**桥接**：

```css
--kit-surface: var(--surface-raised, #fffdf8);
--kit-text: var(--text-primary, #211e18);
--kit-accent: var(--accent, #3e63b5);
--kit-line: var(--theme-line, #ded8ca);
--kit-solid: #24211b; /* 主按钮的「墨」；深色翻成骨白 */
```

- 组件只读 `--kit-*`，不写死色值。
- 现有 app 已有 `--surface-* / --text-* / --accent / --theme-line` 时，接入成本≈0；没有时用兜底值也能独立运行。
- 深色只覆盖 `--kit-solid / --kit-solid-hover / --kit-solid-active / 阴影`，避免出现两套红绿。
- 尺寸：控件高 28 / 34 / 42；圆角 6 / 8 / 12 / 16；聚焦环 = 1px accent + 4px accent-soft；动效 120 / 170ms。

### 2.4 交付的 13 个 SFC

| 文件             | 主要 props                                                                                             | 事件 / 插槽                          |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `MButton.vue`    | `variant`（primary / secondary / ghost / danger / icon）`size` `loading` `block`                       | `icon` / 默认插槽                    |
| `MInput.vue`     | `size` `invalid` `clearable` `readonly` `disabled`                                                     | `prefix` / `suffix`、`clear`         |
| `MSelect.vue`    | `options` `placeholder` `size` `invalid` `disabled`                                                    | `v-model`、`change`                  |
| `MSegmented.vue` | `options` `size` `block` `disabled`                                                                    | `v-model`、`change`、`icon` 插槽     |
| `MTabs.vue`      | `items` `variant`（line / pill）`size`                                                                 | `v-model`、`change`、默认面板插槽    |
| `MSwitch.vue`    | `label` `description` `size` `disabled`                                                                | `v-model`                            |
| `MCheckbox.vue`  | `label` `description` `size` `indeterminate` `disabled`                                                | `v-model`                            |
| `MTooltip.vue`   | `content` `placement` `delay` `maxWidth` `disabled`                                                    | 默认触发器插槽                       |
| `MMenu.vue`      | `items` `placement` `width` `iconOnly` `disabled`                                                      | `select`、`trigger` / `leading` 插槽 |
| `MBadge.vue`     | `tone`（neutral / accent / success / warning / danger）`variant`（soft / solid / outline）`size` `dot` | 默认插槽                             |
| `MEmpty.vue`     | `title` `description` `size`                                                                           | `icon` / `action` 插槽               |
| `MSpinner.vue`   | `size` `label`                                                                                         | —                                    |
| `MSkeleton.vue`  | `width` `height` `radius` `circle` `lines` `animated`                                                  | —                                    |

---

## 3. 许可与合规清单

- **MIT**：允许商用、修改、再分发；分发时要保留版权声明与许可声明。建议在仓库加 `THIRD-PARTY-NOTICES`，收录将来真正引入的 Reka UI / shadcn-vue 声明。
- **Apache-2.0**（如果以后用到）：同样允许商用，但要保留 `NOTICE`、附带专利授权条款；不等于「不能闭源」。
- **PrimeVue v5**：不是 MIT。闭源商用前必须读 [PrimeUI License](https://primeui.dev/licenses)，按 Community / Commercial / OEM 档位判断；不确定就锁 v4 或不用。
- **不抄袭的边界**：MIT 代码可以复制；但商标、Logo、付费主题、Figma UI Kit、商业产品的截图与字体文件不能随手拿来。本仓库的 SFC 与 CSS 均为本次原创，没有复制 shadcn-vue 的组件源码。
- **字体**：预览页只用系统字体，不分发字体文件；若将来引入 Geist，按 OFL-1.1 保留许可。
- **视觉参考**：Radix Themes / Mantine / Geist 只作为规范参考（色阶、尺寸档位、状态层次），没有复制其代码或资源。

---

## 4. 目录与复现

```text
design/components/
├─ index.html            # 构建产物：双击即看（自包含）
├─ tokens.css            # 令牌契约（可单独复制进 app）
├─ kit/                  # 13 个零依赖 SFC
├─ preview.css           # 预览页样式（与 SFC 视觉一致）
├─ preview.js            # 预览页交互（原生 JS）
├─ _template.html        # 预览页模板
├─ build.mjs             # 把 tokens / CSS / JS / SFC 内联成 index.html
└─ screenshots/          # 纸色 / 夜色整页截图
```

修改 `tokens.css`、`preview.css`、`preview.js`、`kit/*.vue` 或 `_template.html` 后：

```bash
node design/components/build.mjs
```

会重新生成 `index.html`，并打印体积与 SFC 行数。

预览页里的「源码」区直接读取构建时内联的 SFC 源码，可逐文件复制；复制出的组件只依赖 Vue 3，不需要安装任何 UI 库。

---

## 5. 参考

- [shadcn-vue · About & License](https://radix.shadcn-vue.com/docs/about)
- [Reka UI · Introduction（ MIT / tree-shaking）](https://reka-ui.com/docs/overview/introduction)
- [Naive UI · npm（MIT）](https://www.npmjs.com/package/naive-ui)
- [Element Plus · npm（MIT）](https://www.npmjs.com/package/element-plus)
- [Arco Design Vue · npm（MIT）](https://www.npmjs.com/package/@arco-design/web-vue)
- [PrimeVue · npm（v5 license）](https://www.npmjs.com/package/primevue)
- [PrimeUI Licenses](https://primeui.dev/licenses)
- [Vuetify · Licensing（MIT）](https://vuetifyjs.com/en/about/licensing/)
- [Radix Themes · npm（MIT，React）](https://www.npmjs.com/package/@radix-ui/themes)
- [Mantine · MIT](https://mantine.dev/)
- [Vercel Geist 字体（OFL）](https://vercel.com/font)
- [bundlephobia](https://bundlephobia.com/)（体积数据口径）

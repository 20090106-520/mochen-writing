# 液态玻璃第十刀 · 栏头白光：把 chrome 横带压回纸色玻璃（2026-11-28）

> 对象：墨宸 AI 桌面端（`apps/desktop`，Electron + Vue 3）
> 分支：`feat/liquid-glass-wave2`（承接 `faa126d`）
> 起点：第九刀报告「留给下一刀」第 2 项——对话栏头 / 编辑器栏头的文字对比度。
> 范围：16 套皮肤 × 明暗两档，共 32 个状态。

---

## 一、结论

第九刀修的是左栏导轨；这一刀把同一套真机量法用在两条 **50px 栏头**上，
抓到的是同一类病，但成因更隐蔽：**不是填充不够深，是整幅 sheen 把 50px 铺满了**。

- 深色档栏头标题 / 面包屑普遍只有 **3.1–3.7:1**；
- 最差「绯青 · 夜色 / 浅色」：栏头标题 **1.53:1**、历史对话 **1.89:1**、
  新建对话 **2.03:1**、编辑器面包屑 **3.08:1**；
- 只把标题改成 `--text-primary`（运行时注入）后，该状态仍只有 **2.81:1**。
  计算样式里 `--lg-fill` 是 `rgb(23 38 49 / 0.93)`、标题是 `#DCE8EF`，
  但文字正下方像素是 **#828A91**——0.58 的白光把深填充直接提成中灰。

改法两条：

1. **栏头材质与左栏同族**：`--sidebar` 86% 纸色、撤整幅 `--lg-sheen`，
   只留 **40px 内收干**的 24% `--lg-fill` 顶光 + 1px 顶沿高光；
2. **信息分层**：栏头标题、编辑器「当前章名」抬到 `--text-primary`；
   路径前两段与按钮标签仍保持二级灰，轻重关系不变。

改后 32 个状态、5 个量点共 **160 个样本**，全部 ≥ **4.69:1**，低于 4.5 的组合 **0 个**。

---

## 二、改前基线（真机）

量法：把量点文字填成透明 → 截该栏头 → canvas 取元素中心正下方的真实玻璃像素 →
用计算样式里的字色（含 alpha）与底色按 WCAG 算对比度。

| 档位 | 栏头标题 | 编辑器面包屑 | 栏头按钮 |
| --- | --- | --- | --- |
| 浅色档（多数皮肤） | 5.3–5.9:1 | 5.3–5.9:1 | 5.3–5.9:1 |
| 深色档（多数皮肤） | 3.1–3.7:1 | 3.1–3.7:1 | 4.6–5.4:1 |
| 绯青 · 夜色 / 浅色 | 1.53:1 | 3.08:1 | 1.89–2.03:1 |
| 晴窗 · 夜颜 / 浅色 | 2.99:1 | 2.69:1 | 4.05:1 |
| 青瓷 · 夜镜 / 浅色 | 3.38:1 | 3.09:1 | 4.64:1 |

根因不是「深色模式下字太淡」这一层：`--text-secondary` 的深色值是 `rgb(163 174 182)`，
在纯深底上本来够；问题是栏头玻璃被 sheen 提到了中灰，字与底一起变浅。

---

## 三、修法

### 3.1 `styles/liquid-glass.css`

`.conversation-header, .editor-header` 从「76% fill + 整幅 sheen」改为：

```css
background-color: color-mix(in srgb, var(--sidebar) 86%, transparent);
background-image: linear-gradient(
  180deg,
  color-mix(in srgb, var(--lg-fill) 24%, transparent) 0,
  transparent 40px
);
background-repeat: no-repeat;
box-shadow: inset 0 1px 0 var(--lg-specular);
```

保留 `border-bottom-color: var(--lg-ring)` 与
`backdrop-filter: blur(var(--lg-blur)) saturate(var(--lg-saturate)) brightness(1.04)`；
外投影仍不给。栏头与左栏现在读成同一种「压实纸色玻璃」，
浮起的卡片继续保留 sheen，材质阶梯没有被抹平。

### 3.2 `styles/conversation-pane.css`

`.conversation-heading-start strong.context-caption` 增加 `color: var(--text-primary)`。

### 3.3 `styles/editor-pane.css`

`.editor-breadcrumbs span:last-child` 从 `--text-secondary` 改为 `--text-primary`；
容器与前两段仍是三级 / 二级灰，路径的「层级感」保留。

---

## 四、改后实测（32 状态 × 5 量点）

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| 全部样本最低值 | 1.53:1 | **4.69:1** |
| 低于 4.5:1 的样本 | 大量（深色档标题/面包屑、绯青夜色浅色整条） | **0 / 160** |
| 栏头标题最低值 | 1.53:1 | **8.62:1** |
| 编辑器面包屑最低值 | 2.69:1 | **4.93:1** |
| 栏头按钮最低值 | 1.89:1 | **4.69:1** |

最低的 4.69 落在「绯青 · 夜色 / 浅色」的历史对话 / 新建对话——它们是二级灰标签，
压在 12% 透光的纸色玻璃上。按 16px 正文 AA（4.5:1）通过，余量 0.19；
若以后把按钮标签也抬成主文字色，余量会回到 8:1 以上，但当前保留二级灰以维持层级。

真机截图：

- `.screenshots/wave10-xi-night-light.png`（最差状态修后：深蓝纸色栏头、标题 8.62:1）
- `.screenshots/wave10-xi-day-dark.png`（默认皮肤深色）
- `.screenshots/wave10-xi-night-dark.png`（绯青夜色深色）
- `.screenshots/wave10-sakura-dark.png`（樱站昼樱深色）

---

## 五、门禁

- `liquid-glass-material.test.ts` 新增三条断言：栏头必须含
  `color-mix(in srgb, var(--sidebar) 86%, transparent)`、含 `transparent 40px`、
  不含 `var(--lg-sheen)`；7 条通过。
- 全量 `pnpm test`：**542 文件 / 6788 通过 / 2 跳过（6790）**。
- `pnpm typecheck`：6 个 tsconfig 通过。
- `pnpm lint:budget`：1048 份文件通过。
- 构建 `pnpm --filter @mochen/desktop build` 2.65s；JS 1,796.46 kB、CSS 368.38 kB，
  >500kB 警告仍在（第二刀已按体积记账，不重复处理）。

---

## 六、留给下一刀

1. **栏头按钮 4.69 的余量偏薄**：若后续皮肤把按钮底色调亮，需复量；
   也可以只把按钮标签抬到主文字色。
2. **只覆盖了栏头**：聊天输入卡、浮层、设置卡等其余玻璃面仍未逐面量对比度。
3. **渲染层仍是单 chunk 1.80MB**、主进程启动瓶颈仍未测。
4. 左栏分组标题 / 计数 / 细则仍是 3–4:1 的装饰性灰字，未按正文 AA 统一。

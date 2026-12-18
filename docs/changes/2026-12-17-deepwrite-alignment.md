# 变更说明 · 2026-12-17

**主题**：对齐 deepwrite v1.8.6 视觉与能力（消息流、耗时行、环形上下文窗口、创作空间、全局字体），并完成本仓化改造与相关缺陷修复。

**范围**：`packages/contracts`、`packages/fs-store`、`apps/desktop/src/main`、`apps/desktop/src/preload`、`apps/desktop/src/renderer`、`docs/ATTRIBUTION.md`。

---

## 一、新增与优化

### 1. 消息流视觉回归 deepwrite 原版

| 项目       | 改动                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 思考块     | 标题图标 `brain` → `info`，文案「思考摘要」→「思考过程」；展开态去掉卡框（边框 / 圆角 / 阴影），改为灰色正文 + 左侧 2px 竖线    |
| 消息时间   | 助手消息操作条（复制按钮一侧）末尾新增时间戳 `.message-at`                                                                      |
| 数据层     | `TimelineBlock` 的 `message` 块增加可选字段 `at?: string`，由落定事件 `event.ts` 填充；流式尾部块不带时间，保持既有精确断言不变 |
| 样式作用域 | `workspace-surface-polish.css` 仅清空 `data-kind="thinking"` 的卡面底色，不影响 plan / tool 卡片                                |
| 无障碍     | `theme-runtime.css` 保留 `prefers-reduced-motion` 下的主题过渡降级                                                              |

### 2. 「已处理 X 秒」耗时行

- 新增 `apps/desktop/src/renderer/src/utils/turn-elapsed.ts`：`buildTurnElapsed(items)` 按用户消息事件 id 汇总每轮「用户发出 → 助手落定」的耗时，文案由 `turnElapsedLabel()` 统一生成（如「已处理 2 秒」）。
- 不改被精确断言的 `buildTimeline`：在 `AgentTimeline.vue` 组件层新增 `renderBlocks` 计算属性，将 `{ kind: "elapsed" }` 作为独立块插在每条用户消息之后渲染，保证与正文同一左缘。
- 新增测试：`turn-elapsed.test.ts`、`components/turn-elapsed-wiring.test.ts`。

### 3. 环形上下文窗口

- 用环形占用指示器替换状态栏原有的横向占用条。
- `utils/context-meter.ts` 新增 `contextRingReading(preview)`：复用 `meterTotals` / `contextPressureReading` 口径，返回 `{ visible, percent, drawRatio, state, label, title }`。
- `ContextMeter.vue` 改为圆钮 + `svg.context-ring`（轨道 + 进度环，`stroke-dasharray/dashoffset`）+ 百分比文案，保留点击展开 `ContextMeterPanel` 面板与无障碍属性。
- `context-meter.css` 新增环形样式；删除已无消费者的 `.context-meter--compact`、`.context-meter-text`，并同步清理溢出、surface-ladder 等守卫断言。

### 4. 创作空间（智能体设置，全链路新功能）

**界面能力**（对齐 deepwrite v1.8.6 的完整档案编辑，并按本仓风格改造）：

- 顶部：图标块 +「智能体设置」标题 + 说明 + 右侧 `Ctrl / ⌘ + S` 保存提示。
- 五个作品类型页签：短篇 / 剧本 / 长篇 / 学术写作 / 剧本杀；等宽分段控件，未保存的类型显示橙色脏点。
- 四张配置卡（带 `01–04` 序号）：
  1. **系统提示词**：多行输入 + 字符计数，分「正常 / 空 / 超上限」三档状态（上限 200,000 字符）。
  2. **欢迎快捷按钮**：3 条快捷提问（单条上限 120 字符），圆形序号展示。
  3. **读取范围**：素材库 5 类（人物素材、卖点素材、剧情素材、正文素材、其他素材）+ 技能库 4 类（通用技能、剧情技能、文风技能、其他技能）；每组显示 `N/M 已选`，支持整库全选 / 清空，已勾选卡片高亮。
  4. **剧情默认阶段配置**（仅短篇）：6 个内置剧情阶段开关，默认启用 3 个（剧情设计 / 导语设计 / 剧情细化），至少保留 1 个。
- 底部吸附操作条：保存状态提示、恢复默认（仅重置当前类型草稿）、放弃修改、保存设置。
- 交互增强：
  - `Ctrl / ⌘ + S` 保存（组件卸载时移除监听）。
  - 各类型未保存草稿分别保留；保存时合并**全部**未保存草稿一并写入，不再因停留在当前页签而静默丢弃其他类型的修改。
  - 保存前跨类型校验，错误提示带类型名（如「剧本：系统提示词不能为空」）。
  - 提示词为空或超上限时禁用保存并给出原因。

**数据与运行时**：

- 契约 `packages/contracts/src/workspace-agent-prompt.ts`（v2）：
  - `WorkspaceAgentPrompts = { version: 2, activeType, profiles[type]{ systemPrompt, welcomeShortcuts[3], readAccess{ material[], skill[] } }, defaultPlotStageIds[] }`。
  - 内置六类档案（含 `general`）默认人设、选项元数据与 zod 校验；`migrateWorkspaceAgentPrompts()` 兼容旧版 v1 `.prompts` 形状（保留旧提示词，其余字段补默认）。
- IPC 新增三条通道：`workspace-agent-prompts:get | save | reset`（契约、preload `RendererApi`、主进程守卫白名单 / 参数形状同步；调用数 90 条）。
- 主进程新增 `workspace-agent-prompt-store.ts`：
  - 落盘位置 `userData/config/workspace-agent-prompts.json`；文件缺失、空文件、坏 JSON、zod 不通过均回退出厂默认并返回 `persisted: false`，写入前自动建目录并原子写。
  - `mountWorkspaceAgentPrompt(handle, dir)` 一次性完成「读取缓存 + 注册通道 + 生成 `promptFor`」，`main/index.ts` 仅需接入这一处并保持 800 行预算内。
  - `prompt-assembly.ts` 的 `PromptContext` 增加 `workspacePrompt`，人设项改为 `workspacePrompt?.trim() || profile.prompt`，运行时每轮自动使用当前激活类型的系统提示词。
- 渲染层：`utils/creation-space.ts` 沉淀全部纯函数判定（页签、草稿、校验、计数状态、脏点、读取范围统计、保存拼装等），`CreationSpacePanel.vue` 仅负责展示与调用；`SettingsPage.vue` 侧栏新增「创作空间」，`layoutStore.ts` 的 `SettingsTab` 增加 `"creation"`，`settings-search.ts` 增加搜索条目。

**配置接线（三项配置全部落到实际行为，不留空壳）**：

- **欢迎快捷按钮 → 空对话区快捷入口**：
  - 新增 Pinia store `useWorkspaceAgentStore.ts`（`settings` / `loaded` / `welcomeShortcuts` / `readAccess` / `defaultPlotStageIds`，`ensureLoaded()` 调 `workspaceAgentPromptsGet()`，失败保留出厂默认）；`CreationSpacePanel.vue` 在加载与保存后调用 `adopt()` 同步。
  - 新增 `AgentWelcomeShortcuts.vue`：空对话区渲染「快捷提问」标签与逐条按钮，点击只把文字**填入输入框**（`prefillComposer`），不自动发送；样式落在 `conversation-pane.css`。
  - `CenterColumn.vue` 在 `conversation-empty` 里挂载该组件。
- **读取范围 → 运行时真过滤**：
  - 契约 `DocRef` / `SkillRef` 增加可选 `category`，`fs-store` 的 `scan.ts` / `skills.ts` 从 frontmatter 的 `category:` 读出；`DocRef` 缺省按「其他素材」、`SkillRef` 缺省按「其他技能」处理。
  - 契约新增纯函数 `workspaceMaterialKindOf` / `workspaceSkillKindOf` / `workspaceDocReadable` / `workspaceSkillReadable`（全在 `workspace-agent-prompt.ts`）。
  - 主进程新增 `workspace-read-gate.ts`：`workspaceReadGate(skills, runtime, book)` 产出 `listSkills`（按类别过滤）、`readSkill` / `readSkillFile`（被挡时抛 `WorkspaceReadBlockedError`，带中文拒绝原因）、`listSkillFiles`（仅文件名，按需透传）、`docReadable` / `docReadBlocked`。
  - `agent-service.ts`：`TurnContext` 传入 `docReadable`，`turn-context.ts` 在 `assembleFor` 里先滤出可见 `docs` 再选预算篇目 / 圣经语料 / 伏笔 / 上下文（被挡素材根本不进上下文与预算）；`doc-tools-host.ts` 的 `read_doc` 与 `list_docs`、`doc-tools-skill.ts` 的 `use_skill` / `read_skill_file` 一并拦截并给出可操作的中文提示（「设置 → 创作空间 → 读取范围，勾上这一类并保存」）。
  - 素材分类可在**素材库**逐篇修改：`MaterialPanel.vue` 每行加分类下拉，`utils/material-category.ts` 只改 frontmatter 的 `category:` 行（保留其他键与正文逐字不变），写回走 `writeDoc(..., fingerprint)` 并 `refreshDocs()`，指纹过期时给出明确提示。
  - 技能分类可在**技能工坊**填写：`skillAuthorDraftSchema` 与 `composeSkillMd` 支持可选 `category`（未填时输出与旧版逐字节一致），内置五个技能补齐分类（`check-consistency` / `check-logic` → 通用，`check-style` → 文风，`check-plot` / `check-hook` → 剧情）。
- **剧情默认阶段 → 新建短篇生效**：`workspaceBookStages(ids)` 按出厂顺序映射为 `BookStage[]`；`mountWorkspaceAgentPrompt` 暴露 `newBookStages()`（仅当前类型为短篇时按 `defaultPlotStageIds` 返回，其余返回 `null`）；`book-service.ts` 新增 `defaultStages` 依赖，`createBook` 优先用它写 `stages` 并把 `activeStage` 设为第一项。

### 5. 全局界面字体切换为 deepwrite 原版栈

- `packages/contracts/src/appearance.ts` 的 `system` 字体栈改为 `Inter` 打头（`"Inter", "Noto Sans SC", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif`），选项标签更新为「系统字体（Inter 原版）」。
- `styles.css` 首帧兜底 `--ui-font` / `:root` 字体与之逐字同步；`fonts.css`、`mi-sans.css` 头部注释、`AboutPanel.vue` 字体说明、`docs/ATTRIBUTION.md` 归属说明同步（MiSans 资源与许可仍在包内保留，仅不再作为默认栈）。
- `font-stack-sync.test.ts`、`appearance-font-families.test.ts` 同步更新。

---

## 二、修复的问题

| 问题                                                            | 根因                                                                                                                                                                          | 修复                                                                                                                                                        |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 保存创作空间提示「保存主智能体设置失败」                        | 直接提交 Vue 响应式 `Proxy` 对象，经 IPC structured clone 被拒绝                                                                                                              | `buildSaveSettings` 逐类型克隆为纯对象、快捷按钮 trim 后再提交                                                                                              |
| 切换类型页签后保存，其他类型的未保存修改丢失                    | 保存时只取当前页签草稿                                                                                                                                                        | 保存时合并全部 `drafts`，并新增 `saveBlockReasonAll` 对全部类型校验、错误带类型名                                                                           |
| 创作空间底部吸附操作条悬在页面下方约 80px，条下露出穿过去的内容 | 设置页滚动容器 `.settings-content` 的公共 `padding-bottom: 80px` 把 `sticky; bottom: 0` 顶在内容盒底而非滚动视口底                                                            | `.settings-content:has(.creation-space){padding-bottom:0}`，80px 底距挪进 `.creation-space`；新增守卫断言                                                   |
| `main/index.ts` 超出 800 行源码预算                             | 新增创作空间 IPC / 缓存逻辑直接堆在入口                                                                                                                                       | 封装 `mountWorkspaceAgentPrompt` 与独立 store 模块，入口压回预算内                                                                                          |
| 样式阶梯 / 守卫测试失败                                         | 新增样式使用了非法字号 `0.892857rem`、非法圆角 `11px`、裸 `z-index: 2`，以及已删除的旧类名仍在断言与普查表中                                                                  | 改为合法阶梯值 `0.928571rem` / `12px`、`var(--z-raise-2)`；同步 `appearance-surface-ladder.sites.ts` 与各守卫测试                                           |
| 新通道 / 新方法未登记导致守卫红                                 | `renderer-api.test.ts` 调用计数、方法名册与 IPC 守卫表未更新                                                                                                                  | 计数 87 → 90，方法名册按字母序补齐三条，`ipc-guard.ts` / `ipc-arg-rules.ts` 登记参数规则                                                                    |
| `mi-sans.css` 格式被破坏、`prettier-ignore` 分片展开            | 直接重写文件导致原有格式指令失效                                                                                                                                              | 还原后仅修改头部注释                                                                                                                                        |
| 类型检查 `noUncheckedIndexedAccess` 报错                        | 快捷按钮数组索引访问可能为 `undefined`                                                                                                                                        | 统一用 `?? ""` 兜底                                                                                                                                         |
| 12-16 的「大厂化」视觉偏离上游原版                              | 上一轮实验性改动未获认可                                                                                                                                                      | 按用户裁定整体回退到 deepwrite 原版视觉（备份见 `scratch/revert-backup-20261217.patch`），仅保留与视觉无关的无障碍降级与并行工作                            |
| 全量测试一条红灯：`useAutoCheckupStore.test.ts`「判据抛错」用例 | 用例用相对路径 `vi.mock` 拦依赖模块，本机（Windows）上拦不到本仓相对模块 id，mock 静默失效，真实判据把空结论 `[]` 写进表里                                                    | 不再 mock 模块：让 `readDoc` 回结构不合法的正文，由真实判据的 `content.trim()` 抛错走到同一条 catch 兜底；两条用例恢复通过                                  |
| 技能读取范围每次工具调用重复全库扫描技能库                      | 工具层 `skillReadBlocked` 预检查 + 闸门 `readSkill` / `listSkillFiles` 各再查一次（`use_skill` 一轮最多扫三遍）                                                               | 闸门在 `readSkill` / `readSkillFile` 里抛专用 `WorkspaceReadBlockedError`，工具层只认这个错误回中文理由；删掉 `skillReadBlocked` 整条预检查与清单的重复过滤 |
| 素材分类写回失败后下拉仍停在未保存的新值                        | `<select :value>` 绑定值未变时 Vue 不重绘，失败 / 并发被拒时界面显示了一个盘上没有的分类                                                                                      | 失败或被并发挡下时把下拉拨回该篇当前分类；`setCategory` 改为接收整条 `DocRef`                                                                               |
| 全仓 `typecheck` 剩一处既有错误                                 | `appearance-skin-runtime-guards.test.ts` 对正则捕获组下标未做空值保护                                                                                                         | 改为 `(htmlThemeSection[1] ?? "").includes("transition")`；`pnpm typecheck` 零错误                                                                          |
| 全仓 `pnpm verify` 的格式闸红                                   | `CenterColumn.vue` 压行时落成 CRLF 换行；第三方工具目录 `.comate/` 未忽略、被格式闸扫到                                                                                       | 该文件按 prettier 重排为 LF（仍在 800 行预算内）；`.comate` 加入 `.gitignore` / `.prettierignore`（内容未动）；`pnpm verify` 全链路通过                     |
| 右栏页脚「阅读时长」一格空白，控制台反复报 Vue 警告             | `DocumentPane.vue` 给 `EditorFooterMeta` 传 `:reading-time`，子组件声明的 prop 是 `readingTimeLabel`（应为 `:reading-time-label`），Vue 只警告「Missing required prop」不报错 | 改为 `:reading-time-label="readingTimeLabel"`；`document-pane-wiring.test.ts` 加父子同名守卫，页面重载后 Vue 警告清零                                       |

**质量收口（本轮复核，不改变行为）**：`turn-context` 去掉过滤里的 `!` 非空断言；`agent-service` 收敛出 `visibleDocs()` 复用三处重复的「按读取范围过滤」；`material-category` 的归一直接委托 contracts 的 `workspaceMaterialKindOf`，并修正空 frontmatter（`---\n---`）会多插一个空行、只有开栏没有闭栏时按无 frontmatter 处理；`fs-store/skills` 去掉重复的 `categoryOf` 调用；读取门里素材 / 技能的分类名查找合成一个 `labelOf`，拒绝话术后半句共用常量 `UNBLOCK_HINT`。

---

## 三、验证结果

- **单元测试**：全量 vitest **667 文件 / 8028 通过 / 2 skipped**，全绿（含本轮新增的读取范围、分类 frontmatter、读取门、运行时装配、新建阶段、素材分类改写、创作空间 store 与接线测试；读取范围的两道闸在 `doc-tools-skill-gating.test.ts` 里另有一组经真实 host 的集成用例；页脚 prop 同名守卫在 `document-pane-wiring.test.ts`）。
- **静态检查**：`pnpm verify` 全链路通过（`prettier . --check`、`typecheck`、`eslint . --max-warnings=0`、包边界检查、源码行数预算、全量 vitest 一次跑通、`VERIFY_EXIT=0`）；新增 / 更新的守卫测试（dead-css、theme-token、surface-ladder、radius-ladder、font-scale-ladder、font-stack-sync、ipc-guard、renderer-api、creation-space-wiring、workspace-wiring 等）全部通过。
- **类型检查**：`pnpm typecheck` 全仓通过（此前并行工作文件 `appearance-skin-runtime-guards.test.ts:39` 的既有错误已一并修掉）。
- **真机验证**（Electron dev + CDP）：
  - 消息流：思考过程灰字左竖线 / 无卡框、正文、复制与时间戳、耗时行与正文左缘对齐。
  - 上下文窗口：状态栏环形指示器显示并弹出面板正常。
  - 创作空间：五类型页签与四张卡渲染；勾选 → 脏点出现 / 全选清空 → 脏点消失；跨页签修改后 `Ctrl+S` 落盘且其他类型草稿一并保存；空提示词拦截保存；放弃修改、恢复默认可用；配置已重置回出厂默认。
  - 吸附操作条：滚动中底边与视口底边贴合（892px），滚到底回到末卡下方并保留 80px 留白。
  - 字体：`document.fonts.check("14px Inter") === true`，界面各处计算字体均为 Inter 栈。
  - 欢迎快捷按钮：新建对话后空对话区显示三条快捷提问，点击第一条把「根据当前阶段继续完善作品」填入输入框而不发送（`scratch/welcome-shortcuts.png`）。
  - 读取范围（真机闭环，经 `contextPreview` 这条与 `startTurn` 相同的装配路径验证）：默认 5/5 时预览含 2 篇素材、6 个条目 3770 字；在创作空间取消勾选「人物素材」并保存后，预览变为 5 个条目 3726 字，`人物小传`（`category: character`，44 字）整篇消失而 `桥段参考`（`category: plot`）保留；再取消「剧情技能」保存，技能索引 `shown/total` 由 40/40 降为 38/38；点「恢复默认」并保存后回到 3770 字 / 6 条目 / 40/40。
  - 素材分类写回：在素材库把 `桥段参考.md` 的下拉从「其他素材」改为「剧情素材」，磁盘文件 frontmatter 多出 `category: plot` 一行且标题与正文逐字不变，面板回读显示「剧情素材」（`scratch/material-category.png`、`scratch/creation-space-read-access.png`）。
  - 质量收口后复验（重启 dev 应用）：同时收窄素材「人物素材」与技能「剧情技能」，`contextPreview` 由 6 条目 3770 字 / 40 技能变为 5 条目 3600 字 / 38 技能（`人物小传` 消失、`桥段参考` 保留），`workspaceAgentPromptsReset()` 后回到 3770 字 / 40 技能；素材库下拉 `plot → gimmick → plot` 往返写盘逐次生效。
  - 控制台巡检：重载渲染层并依次打开作品、12 个设置页签（含创作空间）与素材库，收集 `Runtime.exceptionThrown` / `console.warn|error` / `Log.entryAdded`，无 Vue 警告与未捕获异常（仅剩 Electron 开发期 CSP 提示）；修复前重载会反复报 `Missing required prop: "readingTimeLabel"`，修复后清零，页脚显示「约 1 分钟阅读」。
- **验证截图**：`scratch/creation-v3-top.png`、`creation-v3-mid.png`、`creation-v3-bottom.png`、`creation-space-final.png`、`sticky-fix-mid.png`、`final-layout.png`、`ring-preview.png`、`welcome-shortcuts.png`、`creation-space-read-access.png`、`material-category.png`。

---

## 四、涉及文件

**新增**

- `packages/contracts/src/workspace-agent-prompt.ts`
- `apps/desktop/src/main/workspace-agent-prompt-store.ts`、`workspace-agent-prompt-store.test.ts`、`prompt-workspace.test.ts`
- `apps/desktop/src/renderer/src/utils/creation-space.ts`、`creation-space.test.ts`
- `apps/desktop/src/renderer/src/components/CreationSpacePanel.vue`、`creation-space-wiring.test.ts`
- `apps/desktop/src/renderer/src/utils/turn-elapsed.ts`、`turn-elapsed.test.ts`
- `apps/desktop/src/renderer/src/components/turn-elapsed-wiring.test.ts`
- 配置接线：`apps/desktop/src/main/workspace-read-gate.ts`（+ `.test.ts`）、`workspace-runtime.test.ts`、`book-create-stages.test.ts`、`apps/desktop/src/renderer/src/stores/useWorkspaceAgentStore.ts`（+ `.test.ts`）、`apps/desktop/src/renderer/src/components/AgentWelcomeShortcuts.vue`、`workspace-wiring.test.ts`、`apps/desktop/src/renderer/src/utils/material-category.ts`（+ `.test.ts`）、`packages/contracts/test/workspace-read-access.test.ts`、`packages/fs-store/test/category-frontmatter.test.ts`
- 文档：`docs/changes/2026-12-17-deepwrite-alignment.md`

**修改（按模块）**

- 契约：`packages/contracts/src/index.ts`、`ipc-channels.ts`、`ipc.ts`、`appearance.ts`、`workspace-agent-prompt.ts`、`book.ts`、`skill.ts`、`skill-source.ts`
- 存储：`packages/fs-store/src/scan.ts`、`skills.ts`
- 主进程：`index.ts`、`ipc-guard.ts`、`ipc-arg-rules.ts`、`prompt-assembly.ts`、`workspace-agent-prompt-store.ts`、`agent-service.ts`、`turn-context.ts`、`book-service.ts`、`doc-tools-host.ts`、`doc-tools-skill.ts`、`skill-author-service.ts`、`builtin-skills.ts`
- 预加载：`renderer-api.ts`、`renderer-api.test.ts`
- 渲染层组件：`AgentTimeline.vue`、`ContextMeter.vue`、`SettingsPage.vue`、`AboutPanel.vue`、`CreationSpacePanel.vue`、`CenterColumn.vue`、`DocumentPane.vue`、`MaterialPanel.vue`、`SkillWorkshop.vue`
- 渲染层状态 / 工具：`layoutStore.ts`、`unused-api-stub.ts`、`useSkillAuthorStore.ts`、`useWorkspaceAgentStore.ts`、`timeline.ts`、`context-meter.ts`、`creation-space.ts`、`material-category.ts`、`settings-search.ts`
- 样式：`styles.css`、`settings-page.css`、`context-meter.css`、`agent-pane.css`、`conversation-pane.css`、`material-panel.css`、`workspace-surface-polish.css`、`theme-runtime.css`、`fonts.css`、`mi-sans.css`
- 文档 / 测试：`docs/ATTRIBUTION.md` 及对应的守卫与接线测试
- 仓库配置：`.gitignore`、`.prettierignore`（收口第三方工具目录 `.comate/`）

---

## 五、已知边界与后续可选

- 读取范围只作用于**主进程的智能体链路**（上下文装配、预算选择、`read_doc` / `list_docs` / `use_skill` / `read_skill_file` 工具与技能索引）；渲染层面板（素材库列表、技能库列表、技能工坊）仍完整展示全部条目，便于作者管理与改分类，这是有意为之。
- 素材分类只认 frontmatter 里的 `category:`；没有该字段或值不在五类之内的素材一律按「其他素材」归类。技能同理（四类，默认「其他技能」）。旧素材 / 旧技能不会自动补写分类。
- 欢迎快捷按钮的点击只填入输入框、不自动发送；「剧情默认阶段」只影响**新建短篇**写入 `book.json` 的初始 `stages` 与 `activeStage`，不改已有作品的阶段。
- 之前提过的两项小改进：复制成功图标翻为 ✓ 已在第十一节落地；隐藏助手头像在对话流里已于 2026-12-02 撤掉（`AgentTimeline` 注释），只剩欢迎页门面上的表情球（设计如此）。
- 工作区中 `.comate/` 属于第三方 Agent 工具的本地工作区，已加入 `.gitignore` / `.prettierignore`，内容未触碰、未纳入本说明。

---

## 六、创作辅助七扇面板改版（2026-12-18）

> 用户反馈：「更多 → 创作辅助」里的全部功能页面（卡片页面）看着难受、不好看、有问题。改动只涉及外观与版式，数据与交互逻辑一处未动。

### 1. 共用外壳：`styles/assistant-panels.css`

- 原先七扇面板各写一套头部、按钮、空态，同一组工具点开像七个产品。改版抽出共用外壳：`.assist-overlay`（遮罩 + 居中 + 模糊）、`.assist-panel`（圆角 / 描边 / 投影 / 入场动效）、`.assist-head` + `.assist-glyph` + `.assist-titles`（统一头部层级）、`.assist-primary` / `.assist-ghost` / `.assist-close`（主次按钮与关闭键，统一 34px / 28px / 32px 高度与 hover / focus-visible 态）、`.assist-seg` / `.assist-seg-btn`（分段页签，白底滑块）、`.assist-input` / `.assist-textarea`、`.assist-empty`（空态）、`.assist-foot`（页脚）。
- 字号只落十四档、圆角只落阶梯、颜色只读主题变量；`styles.css` 在 density 之前引入（density 仍是最后一条 `@import`）。
- 深档底普查：`composables/appearance-surface-ladder.sites.ts` 登记 `assistant-panels.css` 的 `.assist-ghost:hover:not(:disabled)` 与 `.assist-close:hover`（两处同块写明正文级字色），并移除已删除的 `.free-model-close:hover`。

### 2. 七扇面板逐一重排（只动模板结构与样式）

| 面板                                  | 改动                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 场景卡片 `SceneCardPanel.vue`         | 顶部四格统计条 + 完成度进度条；摘要 / 详细 / 连续性 / 后果账本 分段页签；接续摘要 + 快速记录；场景卡表头（序号 / 折叠 / 标题 / 状态 / 删除）、绑定正文行、分节字段网格、后果追踪清单；后果账本带状态筛选与跳转正文        |
| 灵感卡 `InspirationCardPanel.vue`     | 类型分段页签 + 搜索框 + 分类 chip 行；卡片改为「类型 / 分类徽标 → 标题 → 写法指令 → 例 → 填入输入框 →」四级层级、四列卡阵；随机抽签结果置顶并以 `is-drawn` 点亮；分类行重置钮改名「全部分类」，不与类型页签的「全部」撞名 |
| 开写前取齐 `PrewritePanel.vue`        | 四张编号备稿卡（01 上一章承接口 / 02 待回收伏笔 / 03 人物卡 / 04 用语规范），人物卡改为头像字 + 姓名 + 简介的小卡阵，用语规范为两列 textarea                                                                              |
| 九阶段创作流程 `WorkflowPanel.vue`    | 左轨阶段导航（序号 / 阶段名 / 已通过打勾 / 未解锁禁用）+ 右栏当前阶段：阶段说明、门禁清单勾选进度、建议问法提示块、底部回退 / 推进按钮（门禁未勾完写明「暂不放行」）                                                      |
| 审校 · 考据 `CritiquePanel.vue`       | 分段页签（审校 · 本地读数 / 考据 · 线索清单）；综合读数评分环 + 一句话总评；四项分数卡（数值 + 进度条 + 判语 + 细项）；命中 / 线索清单与补充考点输入                                                                      |
| 设定记忆复核 `SettingMemoryPanel.vue` | 三格读数（从未出现 / 久未出场 / 近期常用）；「需要复核的设定」与「近期最常被提到」两张清单卡（状态徽标 / 排名 + 名称 + 类型 + 出现情况）                                                                                  |
| 免费模型 `FreeModelPanel.vue`         | 关闭态不再是空白 + 开关：改为英雄区（标题、说明、主按钮）+ 六格能力清单（模型清单 / 渠道 / 工作台 / 数据看板 / 日志网关 / 推荐项目与反馈）；开关样式重做；打开后直接承载插件原版 Our Free Model 页面                      |

### 3. 高度自适应

- 原先五扇面板写死 `height: min(88vh, …)`，内容只有三四条时页脚上方留一大块空白。现改为 `min-height` + `max-height` 的内容自适应（场景 520–920、灵感卡 560–860、流程 500–820、审校 / 设定记忆 460–860，均以 `min(…, 86–90vh)` 收口）；内容超出上限仍由主体区内部滚动。

### 4. 新增守卫与验证

- 新增 `components/assist-panels-shell.test.ts`（20 条）：七扇面板必须挂共用壳类；五扇原写死高度的根面板必须以 `min/max-height` 限定且不得写死 `height`；灵感卡模板不得再出现独立的「全部」文本节点。
- 真机（CDP 9222，dev 应用）：逐扇打开截图核对空态与有数据态（场景卡新建 / 详细 / 后果账本、灵感卡随机抽取置顶高亮、流程门禁勾选与通过态、审校第二页签、设定记忆读数、免费模型开关打开后插件页宿主挂载），验证后已删除测试场景卡、取消测试勾选、关闭免费模型开关，恢复原数据状态。
- `pnpm verify`：668 文件 / 8053 通过 / 2 跳过（新增测试后）；`pnpm build` 通过。
- 截图：`scratch/panel-*-after2.png`、`scratch/panel-scene-card1.png`、`scratch/panel-scene-ledger.png`、`scratch/panel-workflow-checked.png`、`scratch/panel-inspiration-drawn.png`、`scratch/panel-critique-tab2.png`、`scratch/panel-free-model-on3.png`。

---

## 七、划选改写的衔接打磨（2026-12-18）

> 接上一条「写作方面还能优化什么」的讨论：主线功能已齐，本轮挑的是「每写几百字就会碰一次」的划选改写衔接。

- **预填成功即把光标交给输入框**：`useAgentStore` 新增 `composerFocusTick`；`prefillComposer` 只有真把字填进草稿时才 +1（被已有草稿挡住时不抬），`ComposerBox` 监听它并聚焦输入区。模板、灵感卡、开写前取齐、审校、设定记忆等所有「填入输入框」入口一并受益——作者按回车即发，不必再挪手去点输入区。仍然不自动发送（发送权留在用户）。
- **草稿非空时就地提示**：`SelectionRewriteBar` 点击改写动作前先看当前线程草稿；已有没发出去的字时不再静默调 `prefillComposer`、也不收起选区，而是在浮条上直接写「输入框里还有没发的字，先发出去或清空。」；草稿清空或发出后提示自动收起、按钮回来（`watch` 草稿）。仍不直接改稿（`book.onEdit` 与发送口子都不碰）。
- **窄栏里浮条不再被裁切**：`styles/editor-pane.css` 的 `.selection-rewrite-bar` 加 `flex-wrap: wrap; justify-content: flex-end; max-width: calc(100% - 24px)`——文档栏收窄时按钮折行，不再从左侧溢出被切掉。
- 测试：`useAgentStore.composer-draft.test.ts` 加 1 条（成功抬格 / 被挡不抬）；`selection-rewrite-wiring.test.ts` 加 3 条（草稿非空先判再用、提示随草稿清空收起、ComposerBox 盯 `composerFocusTick`）。
- 真机（CDP 9222）：划选 40 字点「扩写」→ 输入框拿到焦点、草稿 229 字、选区收起、浮条消失；草稿非空再点「收着写」→ 浮条就地提示、草稿未变；清空草稿后恢复空输入框。截图 `scratch/rewrite-focus.png`、`scratch/rewrite-hint2.png`（提示态）、`scratch/rewrite-bar-wrap.png`（折行布局）。
- `pnpm verify`：668 文件 / 8057 通过 / 2 跳过。

---

## 八、停止后半截正文的去处 + 字数入口下沉（2026-12-18）

> 接第七节「继续」：补上两条剩余项里改动最实的部分——停止生成后的去处，以及右栏头部的一次减负。

### 1. 打断后的「存为草稿 / 接着写」

- 新增 `utils/interrupted-recovery.ts`：`interruptedDraftOf`（只认「被打断且正文非空」的助手消息，空正文 / 思考块 / 其它块一律 null）、`INTERRUPTED_RECOVERY_ACTIONS`（存为草稿 / 接着写）、`CONTINUE_WRITE_PROMPT`、`recoveryTextOf`。
- `AgentTimeline.vue`：被打断的消息下方新增 `.interrupted-recovery` 条（写到一半停了：存为草稿 | 接着写）。两枚动作都只走已有 `prefill` 通道（CenterColumn → `agent.prefillComposer` → 聚焦输入框），不直接改稿、不自动发送；草稿已有字时由 store 照旧挡住并提示。
- `styles/agent-pane.css`：`.interrupted-recovery`（与正文同 760px 版心、可折行）与 `.interrupted-recovery-button`（28px 命中高度、悬停只换描边与字色，不新增深档底站点）。
- 测试：`utils/interrupted-recovery.test.ts` 6 条、`components/interrupted-recovery-wiring.test.ts` 7 条。

### 2. 字数统计入口下沉到页脚读数

- `EditorFooterMeta.vue`：页脚「正文 N 字」改为 `.editor-wordcount-button` 按钮，点开 `layout.openWordCount()`（同一个 WordCountPanel，store 那一格不变）；`styles/editor-pane.css` 补按钮样式（无边框无底色，页脚宽度账不涨）。
- `DocumentPane.vue`：右栏头部撤掉「字数统计」图标（7 枚），保留改稿历史 / 素材库 / 卷纲转章纲 / 导出 / 回收站 / 审稿 / 收起。
- `CommandPalette.vue`：补「回收站」条目（`layout.openTrash()`）作为键盘近路。
- 守卫更新：`right-pane-tools-wiring.test.ts`、`dead-panel-entry.test.ts` 改为断言「字数统计入口在页脚读数、头部不再留副本」。

### 3. 验证

- 真机（CDP 9222，dev 应用）：发一条长请求，正文流出 43 字时点停止 → 消息下方出现「写到一半停了：存为草稿 / 接着写」；点「存为草稿」→ 45 字原稿进入输入框并聚焦（保留原文前导换行）；清空后点「接着写」→ 固定续写指令进入输入框并聚焦；清空草稿并新建对话，随后把 demo-book 会话文件截回测试前的 16 行（备份：`scratch/session-backup-before-recovery-test.jsonl`）；刷新后页脚「正文 87 字」可点，打开字数统计面板（87 字 / 1 章）。
- 截图：`scratch/interrupted-recovery.png`、`scratch/toolbar-footer-after.png`。
- `pnpm verify`：**670 文件 / 8071 通过 / 2 跳过**；`pnpm build` 通过。

---

## 九、长书前情：最近 5 章章末摘要带入 + 摘要只给章节正文做（2026-12-18）

> 接「继续」：补上此前四条建议里的第 3 条。章末摘要在阶段 C 就已自动生成并落进 `book.json` 的 `recaps`，本轮补的是「带几章」与「别乱生成」两处。

- **前情窗口 2 → 5 章**：`packages/contracts/src/agent-profile.ts` 里正文三档（主笔 `lead-writer` / 续写 `continuer` / 审稿 `reviewer`）的 `context.priorChapters` 由 2 改成 5；构思（`world`）与剧情（`chief-editor`）保持 0（前者不读正文，后者看全书章节摘要），角色档保持 2。没生成摘要的章照旧退回截结尾 400 字原文，只取本章之前、按 `chapterOrder` 排的最近 5 章，后面的章绝不提前剧透。
- **章末摘要只给章节正文排队**：`apps/desktop/src/main/chapter-recap.ts` 的 `RecapBook` docs 形状带上 `kind`，队列里按 `current().docs` 筛掉非 `chapter`（以及已不在清单里的孤儿路径）。此前人物卡 / 大纲 / 设定 / 素材保存也走 `writeDoc`，每存一次非章节文稿都会白花一次后台模型调用，还会往 `recaps` 里塞非章节条目、在「设置 → 记忆 → 各章前情摘要」里露出来。
- 测试：`packages/agent-runtime/test/context-prior.test.ts`（新文件 4 条：5 章窗口与边界、续写/审稿同窗、中间缺摘要退回原文、取章跟 `chapterOrder` 走；从已到 798 行的 `context.test.ts` 拆出，守住 800 行预算）；`packages/contracts/test/agent-profile.test.ts` 加 2 条钉档案数值；`apps/desktop/src/main/chapter-recap.test.ts` 加 2 条（非章节不入队、孤儿路径不入队）并给夹具补 `kind`。
- 作者侧可见性：朗读「上下文占用条」展开清单（与本轮真正发出去的同一份装配结果）能看到多出来的前情条目；摘要正文与全书摘要仍可在「设置 → 记忆」查看，全书摘要/人物状态可手改（各章摘要仍为只读，由下次保存该章时自动替换）。
- 验证：`pnpm verify` **671 文件 / 8079 通过 / 2 跳过**；`pnpm build` 通过。

---

## 十、章末摘要推到界面 + 本章参考「前情回顾」（2026-12-18）

> 接第九节留下的边界：当时没做「前情回顾」展示块，因为 `book.meta.recaps` 只在开书 / 重扫时刷新——后台摘要落盘后界面上是旧数据。这一轮把推送补上，再把展示块接起来。

### 1. 章末摘要落盘后推给渲染层（`book:recap`）

- `packages/contracts/src/ipc.ts` 新增 `BookRecapPush { bookId, relPath, recap }` 与 `RendererApi.onBookRecap`；`ipc-channels.ts` 新增 `bookRecap: "book:recap"`（主进程 → 渲染层单向推送）。
- `BookService.mergeRecaps` 回执由 `void` 改为「落盘那一刻那本书的 id / 跨书丢弃时 null」；`enqueueMetaWrite` 改成泛型以透传回执。
- 新增 `main/book-recap-wire.ts` 的 `withRecapQueue(service, deps)`：写盘成功才排队，`mergeRecaps` 真落盘才调 `notify`（`{ bookId, relPath, recap }`）；跨书丢弃一个字都不推。`main/index.ts` 原先内联的队列装配换成这一处（少 10 行，仍在 800 行预算内）。
- `preload/renderer-api.ts` 转发 `onBookRecap`（只递书 id / 路径 / 摘要正文，仍无任何写盘入口）；`ipc-guard-coverage` 与 `ipc-guard.test` 把 `bookRecap` 计入「主进程推给渲染层」的三条之一。
- 渲染层新增 `utils/book-recap-sync.ts`：`applyRecapPush` 只认与当前书 `meta.id` 相同的 `bookId`，把这一格并进 `meta.recaps`（不覆盖其它章的条目）；`installBookRecapListener` 订阅后返回退订函数。`useBookStore` 加 `listenBookRecap`（先摘旧再订新）与 `bookRecapOff`，`App.vue` 在 `listenQuitFlush()` 旁挂一次。效果：「设置 → 记忆 → 各章前情摘要」与下面的「前情回顾」都随后台摘要自动更新，不必重开书。

### 2. 本章参考新增「前情回顾」块

- `utils/chapter-reference.ts`：`PRIOR_RECAP_LIMIT = 5` 与正文三档（主笔 / 续写 / 审稿）的 `priorChapters` 同数；`priorChapterRecaps(docs, activeRelPath, recaps)` 取 `previousChapterDocs` 的前 5 章里**有非空摘要**的章（只往前、按案头章序，后面的章绝不提前露出来；空白摘要跳过）。
- `ChapterReference.vue`：在「上一章收尾」之后加块——第一章显示「这是第一章，前面没有可带的前情」；有前章但都还没摘要时显示「前几章还没有章末摘要；写这一章时前情会退回上一章的收尾原文」；有摘要则逐条列「章名 + 摘要」并附一句「写这一章的正文时，会带入最近 5 章的章末摘要」。
- `styles/chapter-reference.css`：`.chapter-brief-recaps / -recap / -recap-title / -recap-text / -hint`（左边线引文，线色比上一章收尾更淡；只读主题变量，不新增深档底站点）。

### 3. 测试与验证

- 新增 `main/book-recap-wire.test.ts`（3 条：成功落盘才推、跨书丢弃不推、writeDoc 成功才排队 / 失败不排）；`book-service.test.ts` 的 `mergeRecaps` 用例加断言「回执是书 id」。
- 新增 `renderer/utils/book-recap-sync.test.ts`（5 条：并入 / 无 recaps 时建立 / 换书与关书丢弃 / 重复与空白不落盘 / 订阅退订）；`chapter-reference.test.ts` 加「前情回顾」4 条；`chapter-brief-wiring.test.ts` 加 3 条；新增 `components/book-recap-wiring.test.ts` 3 条；`renderer-api.test.ts` 加推送用例并同步点名册与调用序列（90 → 91 条）。
- 真机（CDP 9222，dev 应用，重载后）：打开《听稿测试》第一章，展开本章参考看到「前情回顾 / 这是第一章，前面没有可带的前情」块与其余参考块同列；截图 `scratch/recap-brief.png`，随后把参考带收回默认收起态。
- `pnpm verify`：**674 文件 / 8098 通过 / 2 跳过**；`pnpm build` 通过。

---

## 十一、复制成功回执：图标翻 ✓（2026-12-18）

> 接第五节留下的最后一条小改进：此前复制只弹一条提示条，图标钮本身没有「成了」的回执。

- `utils/message-actions.ts` 新增 `COPY_DONE_MS = 1600`（✓ 停留时长只有一份，与文案清单同处）。
- `AgentTimeline.vue`：新增 `copiedId` 与计时器；`copyMessage(text, blockId)` 只在 `copyText` 返回成功时 `markCopied(blockId)`（失败照旧只有失败提示、绝不翻 ✓）；`actionIcon(action, blockId)` 对刚复制成功的那条返回 `"check"`，`isCopied` 只认 `copy` 动作；两处动作条（自己 / 助手）都绑 `:class="{ 'is-done': isCopied(block.id, action) }"` 并把块 id 传进 `runAction` / `actionIcon`；`onBeforeUnmount` 清计时器，重复点击先清旧表；`v-memo` 依赖补上 `copiedId`（漏了的话真机上图标永远不重绘）。
- `styles/agent-pane.css`：`.message-action.is-done { color: var(--success); }`（只读主题 token，不新增深档底站点）。
- 测试：`utils/message-actions.test.ts` +1（时长范围）；`components/message-actions-wiring.test.ts` 更新图标 / 签名断言并 +3（成功才翻、计时器收得干净、成功色 token）。
- 真机（CDP 9222，dev 应用）：远程调试下系统剪贴板权限不可用，先验证失败路径——写剪贴板被拒只弹「复制失败」，图标不翻；随后仅把该页 `navigator.clipboard.writeText` 替成立即成功验证成功路径——按钮挂 `is-done`、图标由复制变为 ✓、提示条「已复制」，约 1.6 秒后自动翻回复制图标；截图 `scratch/copy-done.png`（截图时临时显形动作条，验证后已移除临时样式）。
- `pnpm verify`：**674 文件 / 8102 通过 / 2 跳过**；`pnpm build` 通过。

---

## 十二、右栏摆放与孤悬头像（2026-12-18）

> 接「看看还有什么优化摆放等其他地方一系列东西可以优化的」：对着 14 寸 1440×902 的 dev 真机截图逐块量 `getBoundingClientRect`，把右栏三处挤压与会话区一枚孤零零的蓝点收掉。

### 1. 工具行：轨道跟着内容长高，不再压住上下两行

- `styles/editor-pane.css`：`.editor-pane` 的四份 `grid-template-rows`（常规 / 浏览态无页签 / macOS 常规 / macOS 无页签）第 3 根从写死 `32px` 改为 `minmax(32px, auto)`；作品资料态四行模板只保留第 4 根改为 4 行时同步够用。
- 同一文件 `.editor-toolbar` 加 `flex-wrap: wrap; padding: 2px 13px;`，`.toolbar-separator` 的左右边距 `4px → 3px`：400px 栏里 392px 可用宽度刚好排下五枚格式钮 + 分隔线 + 排版键（385px），不必折行；再窄允许折行，行高由轨道自己撑开。
- 真机（重载后）四档右栏宽度：320 / 360px 工具行折成两行（69.3px），400 / 490px 一行（39.3px）；工具行底边与「本章参考」顶边严格相接，**四档均无重叠**，正文区也随之顺延。

### 2. 页脚读数：按栏宽两档让位，腔调不再被截成半个字

- `.editor-footer` 自己是 `container: editor-footer / inline-size`；内容盒 ≤470px（约右栏 ≤491px）先隐藏 `.reading-time`、`.editor-footer-meta` 间距收至 6px；≤374px 再把 `.style-chips` 整格收起。
- 目标输入框的紧凑宽度 `3.4em` 必须写在基础规则 `4.2em` **之后**才能压过它——放在 container query 块里会被后面的基础规则吃掉（真机第一次量仍是 46px，移到文件末尾后为 37.4px）。
- 真机：400px 栏里腔调胶囊 107.3px 完整显示不截断（`chipsClipped: false`）、页脚横向溢出 0；320 / 360px 收起腔调；四档「正文 / 目标 / 听稿 / 保存」都不叠。代价是 490px 栏里阅读时长仍隐藏（内容盒 468.7px ≤ 470px），这一档只留三格读数。

### 3. 页签行：窄栏把辅助钮收成图标，宽度还给文稿页签

- `.editor-pane > .editor-tab-row` 自己作查询容器：内容盒 ≤445px 收起「沉浸 / 定位」的文字，≤340px 再收「编辑 / 分栏 / 预览」的文字（按钮内边距同步收窄）。
- `EditorTopControls.vue` / `DocumentPane.vue`：文字包进 `.editor-top-label` / `.editor-view-label` 的 `<span>`，每枚按钮补 `aria-label`（沉浸模式 / 本章定位 / 编辑 / 分栏 / 预览），图标态读得出是什么；样式仍全部住 `styles/`。
- 真机：490px 时页签区 156.7px、辅助按钮 118px；400px 时页签 118.7px、辅助按钮 66px；360 / 320px 时视图切换也收成图标（100px），页签恢复到 156.7 / 116.7px。

### 4. 会话区：空正文的助手消息不再只挂一枚蓝点

- 真机截图里有两枚孤零零的蓝色圆点：追到 `.message-body::before`（30px 渐变圆 + `*`）。其中一枚所在的助手消息 `.message-text` 完全是空的（模型只吐了工具 / 思考事件），头像却独占一行 30px，下面才是「读取文档」卡。
- `styles/workspace-surface-polish.css`：末尾「Final reading pass」那段头像规则之后加 `:has(.message-text:empty)` 两档——`.message-body` 改 `display: block; min-height: 0`、`::before { display: none }`；有正文的消息头像照旧，块数据、时间线、操作条一律不动。
- 真机重载后该消息 `.message-body` 高度 30 → 0、伪元素 `display: none`，「读取文档」卡上方不再悬空蓝点；其余 4 条有正文的消息仍是 `grid` + 头像。

### 5. 守卫与验证

- 新增 `components/right-pane-layout-wiring.test.ts`（7 条：工具行轨道与折行 / 页脚两档 container query 与紧凑宽度覆盖顺序 / 页签行两档与 span + aria-label）。
- `components/agent-timeline-card-chrome.test.ts` +1（空正文收起头像、栅格列同步撤掉、有正文仍戴头像、不碰块本身）。
- `pnpm verify`：**675 文件 / 8110 通过 / 2 跳过**；`pnpm build` 通过；`prettier --check` 通过。截图 `scratch/final-400.png`、`scratch/dots-crop.png` / `dots-fixed.png`、`scratch/right-pane-verify.out`。

### 6. 紧凑档让位的信息不凭空消失（同一轮追加）

- 340px 以下「编辑 / 分栏 / 预览」三钮只剩图标：`DocumentPane.vue` 给三枚补 `title`（原本只有 `aria-label`，键盘用户读得出、鼠标用户认不出）。本仓运行时把 `title` 收进 `data-mochen-tip` 的自定义提示通道，真机重载后三枚的提示分别是「编辑 / 分栏 / 预览」。
- 400px 栏里被收起的「约 N 分钟阅读」：`EditorFooterMeta.vue` 的字数入口 `title` 改由 `wordCountTitle` 计算，把阅读时长拼进去；真机 `data-mochen-tip` 为「字数统计：全书字数、章节分布与写作目标进度 · 约 1 分钟阅读」。宽栏两处都显示，不冲突。
- 守卫：`right-pane-layout-wiring.test.ts` 补三枚视图钮的 `title` 断言；`right-pane-tools-wiring.test.ts` 补字数入口的 `wordCountTitle` 绑定与 `readingTimeLabel` 来源断言。`DocumentPane.vue` 仍是 796 行，未越 800 行预算。

### 7. 界面字号调大时别再截断腔调胶囊（同一轮追加）

- 真机复测「界面字号」这一档：根字号从 14px 调到 16px 后，页脚自己的字号 11px → 12.57px，腔调胶囊要从 107.3px 长到 122px；400px 右栏里容器只肯给 87.9px，被截成半枚字（工具行也多折一行，但轨道自动长高、不重叠）。
- `styles/editor-pane.css` 把页脚两条 `@container` 阈值从写死的 `470px / 374px` 改成 `42.7em / 34em`。容器查询里的 `em` 取**查询容器自己的字号**，于是阈值随界面字号同步缩放：14px 档仍是约 470 / 374px，16px 档自动涨到约 537 / 427px；文件末尾那条目标输入框的紧凑覆盖同步改 `42.7em`。
- 真机复核（重载、字号 16px）：右栏 400px → 腔调整格收起、无截断、元信息不叠；490px → 胶囊 122.2px 完整显示；600px → 胶囊完整且阅读时长回归（540px 内容盒 > 537px 阈值）。14px 档三档行为不变。
- 守卫：`right-pane-layout-wiring.test.ts` 的两档阈值断言改成 `42.7em / 34em`，并把「em 随字号缩放」的理由钉在注释里。`pnpm verify` 675 文件 / 8110 通过 / 2 跳过；`pnpm build` 通过。
- 复核中 dev 应用被重载后回到欢迎态，已重新打开 `scratch/demo-book` 的 `chapters/01-潮声.md` 恢复原写作界面。

### 8. 默认 400px 栏两个文稿页签被横滚掉第一个（同一轮追加）

- 真机量到：默认 400px 栏里页签行容器 384.7px，三块自然宽合计约 416px——`section-tabs-bar` + `editor-view-switch`（178px，视图文字仍显示）+ `editor-top-controls`。flex 把 `section-tabs-bar` 从应有的 160px 压到 118.7px，两个文稿页签「潮声.md / 潮声」需要 108px 却只给 67px，`scrollLeft=40.7`，第一个页签被横滚到看不见（只剩渐隐提示）。
- 根因是第 3 节那两档让位阈值不齐：第一档 445px 收了「沉浸 / 定位」，但第二档「编辑 / 分栏 / 预览」还留在 340px，400px 栏根本不命中，白占 178px。`styles/editor-pane.css` 改正：把第二档 `@container editor-tab-row` 也从 340px 提到 445px，两档一起在默认 400px 栏触发，视图钮收成图标（三枚都有 `title` 兜底，信息不丢）。
- 真机复核（禁过渡即时测量，避开窗口后台 setTimeout 节流导致的读数错位）：400px → 视图钮 100px 图标态、页签区 `scrollClient = scrollNeed = 145`、`scrollLeft=0`，两枚页签完整可见；490px / 600px → 容器 >445px，视图文字照旧（178px），不受影响；320 / 360px → 仍图标态，两个页签差约 43 / 3px 才排下，保留横滚 + 渐隐提示，属窄栏合理取舍。四档工具行与「本章参考」均无重叠。
- 守卫：`right-pane-layout-wiring.test.ts` 钉两档都为 445px（出现两次）、各自收对应文字、且不再有 340px 阈值。`pnpm verify` 675 文件 / 8110 通过 / 2 跳过；`pnpm build` 通过。

### 9. 工作台关系行：冲突句放开到两行，扫视就能读全（同一轮追加）

- 真机量到左栏「工作项 · 关系」组三条冲突句都是 `scrollHeight 31 / clientHeight 15`——两行内容被 `-webkit-line-clamp: 1` 压进一行，扫视时只剩前半句（「你这边写对手……」后半句「夜莺那边写盟友」看不着）。整行虽有 `title="row.hint"`（= 完整冲突句）可悬停读全，但扫视这个用途下等于没有。
- `styles/work-items.css`：`.work-items-row.is-relation .work-items-detail` 的 `-webkit-line-clamp` 从 1 改成 2（保留 `white-space: normal`）。三条描述实测 `scrollHeight = clientHeight = 31`、完整两行显示；行高 41.8 → 57.2px。列表区 `.work-items-groups` 本来 `max-height: min(42vh, 27rem)` 封顶自滚（实测 378px），多出的高度只是多滚一点，不顶走下面的文稿树；比两行更长的句子仍由整行 `title` 兜底。
- 守卫：`work-items-wiring.test.ts` +1（关系行两行 clamp、`white-space: normal`、列表区封顶、`title="row.hint"` 仍在）。`pnpm verify` 675 文件 / **8111 通过 / 2 跳过**；`pnpm build` 通过。截图 `scratch/work-items-relation2.png`。

---

## 十三、移除 CSP 里从未生效的 frame-ancestors 假闸（2026-12-18）

- 代码与测试一直声称渲染层 CSP 有 `frame-ancestors 'none'`（防点击劫持），但 CSP 规范只允许这条指令走 **HTTP 响应头**，写在 `<meta http-equiv="Content-Security-Policy">` 里浏览器会**静默忽略**。真机 CDP 抓到 Chromium 原话：`The Content Security Policy directive 'frame-ancestors' is ignored when delivered via a <meta> element`。全仓没有任何 `webRequest.onHeadersReceived` / 响应头注入代码——这道闸**从未生效**，却让 `ipc-guard-coverage.test.ts` 与 `renderer-csp.test.ts` 都断言它「在位」，是一处典型假口径。
- 判断不值得用响应头真正落地：打包态 `loadFile` 走 `file://` 根本没有响应头，开发态的 Vite 响应头也不归这条链管；而且点击劫持的前提是页面能被塞进别人的 iframe，BrowserWindow 是操作系统级独立窗口、不是网页里的帧，这道防护在桌面场景本就不适用。留着它，恰恰违背本仓「不许有看起来有闸其实没有的产物」的铁律。
- `src/main/renderer-csp.ts`：从 `KNOWN_DIRECTIVES` 与 `baseEntries` 移除 `frame-ancestors`，文件顶部写明移除原因与「将来真要它得走 session.webRequest 并验证 file://」的边界。`renderer-csp.test.ts` 把两条「断言在位」改为「断言被诚实排除、且拼进来会当场报错」，`ipc-guard-coverage.test.ts` 同步改为 `not.toContain`。`scripts/smoke-gate.mjs` 删掉那条已无来源的 BENIGN 噪音豁免（门禁不为消失的告警留后门）。其余加固指令（`object-src` / `base-uri` / `form-action` / `frame-src` 等）一字未动。
- 验证：`renderer-csp.test.ts` + `ipc-guard-coverage.test.ts` 32 条通过；`pnpm verify` 675 文件 / **8112 通过 / 2 跳过**；`pnpm build` 通过，且端到端检查产物 `out/renderer/index.html` 的 CSP meta 已不含 `frame-ancestors`、其余指令完整。

---

## 十四、「已复制」回显时长收敛到一份口径（2026-12-18）

- 又一处「同一件事两份实现」：对话链消息操作条的复制成功回显（`AgentTimeline`）走 `utils/message-actions.ts` 的统一常量 `COPY_DONE_MS = 1600`，并且卸载时清计时器；导出对话框（`ExportDialog.copyToClipboard`）却是自己硬编码 `setTimeout(..., 2000)`，既时长不一致（2 秒 vs 1.6 秒），又没有 `clearTimeout`——对话框关掉后计时器仍会跑，连点两次复制还会叠两枚计时器。违背本仓「判据只有这一份」铁律。
- `components/ExportDialog.vue`：从 `utils/message-actions` 引 `COPY_DONE_MS`，把散在 `copyToClipboard` 里的两行换成 `markCopyDone()`——先清上一枚再排新的一枚（连点不叠）、用 `window.setTimeout` 且回调里归还句柄、`onBeforeUnmount` 收尾清干净。写法与 `AgentTimeline.markCopied` 对齐；功能与文案一字未动。
- 守卫：`components/export-dialog-wiring.test.ts` +3（常量只在 utils 定义一处、对话链与导出框都引它；导出框不再硬编码 2000；卸载块清 timer + 连点先清旧）。`pnpm verify` 675 文件 / **8115 通过 / 2 跳过**；`pnpm build` 通过。

---

## 十五、0.1.30 发布打包与官网下载页同步（2026-12-18）

- 版本：`apps/desktop/package.json` 0.1.29 → **0.1.30**（单一真源，其余位置引用随之更新）；官网 `website/index.html` 全站版本号、三处下载链接、安装包体积（97.1 MB → **257.4 MB**）与新版本记录同步，旧 `website/downloads/0.1.29` 两件移出。
- **修掉打包膨胀**：0.1.29 之后为 DSH 内核算子把 `@deepseek-ai/*` 等 18 个包写进了 `apps/desktop/package.json` 的 `dependencies`；electron-builder 因此把它们整棵闭包收进 `app.asar`（app.asar 31MB → 493MB，安装包 419MB）。这些包运行期只由 `scripts/stage-dsh-runtime.mjs` 摊平后经 `afterPack` 拷进 `resources/dsh/node_modules`，主进程产物只外部引用 `electron` 与 `electron-updater`（实测 `out/main/index.js` 顶层 import 可证）。因此把这 18 个构建期/运行时摊平用的包移入 `devDependencies`（`dependencies` 只留 `electron-updater`），`pnpm-lock.yaml` 同步；app.asar 回到 20.7MB，安装包 **419MB → 257.4MB**。
- 剩余体积来自 0.1.30 首次随包携带的 DSH 运行时（`resources/dsh/node_modules` 摊平后约 601MB，主要是 libreoffice-kit win32 190MB + wasm 145MB、node-pty 25.6MB、sherpa-onnx 22MB 等）——这是 DSH 全闭包体积，不是打包重复；本次未裁剪。
- 构建产物冒烟：新 `win-unpacked` 以独立调试端口 + 临时 user-data-dir 启动，页面来自 `file://…/app.asar/renderer/index.html`，正文渲染出工作台、`window.mochen` 为对象后关闭；未触碰用户现有目录。
- 环境备注：本机 WorkBuddy 自带 Node 22.23.4 的 Windows `fs.cpSync` 复制目录报 EIO（简单目录也复现），改用系统 Node 26 跑 `stage-dsh-runtime` / `electron-builder`；electron-builder 默认下载源 502，改用 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`；旧 `release/win-unpacked` 的 app.asar 被系统占用无法删除，本次输出到独立目录后只回拷 `exe/blockmap/latest.yml`。

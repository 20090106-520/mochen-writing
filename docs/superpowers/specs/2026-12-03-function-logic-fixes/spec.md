# 功能与逻辑优化：八项缺陷修复（保存 / 对话 / 章节 / 替换 / 模型设置 / 停止 / 长对话性能）

- 日期：2026-12-03
- 状态：待批准后执行
- 范围：渲染层 store 与组件、agent-runtime 轮次循环、主进程模型设置、时间线构建
- 原则：只修已确认的逻辑缺陷；不动三栏比例、左栏内容与结构、输入框整条、对话框结构；不用颜色 / 透明度充当改动；正文行距默认值不动；结构改动若牵出其他模块先停下记录。
- 预算：单文件 800 行。当前 `useBookStore.ts` 799 行、`useAgentStore.ts` 797 行，必须遵守「加行先搬行」。

## 一、问题与修法（按执行顺序）

### 1. 保存通路：切章后旧指纹写进新章；手动保存可并发（P1 + P2）

**位置**：`apps/desktop/src/renderer/src/stores/useBookStore.ts` 的 `saveActive`（约 L605-634）。

**缺陷**：
- await 前读 `this.activeDocTab` / `this.savedFingerprint`，await 后直接 `Object.assign(this, outcome.patch)` 与 `stashActive()`。切章之后，A 的写盘结果会被当成 B 的 live 状态写进 `draftsByPath[B]`，B 之后再保存就撞假 stale。
- 只有 `auto` 检查 `this.saving`；手动连按 Ctrl+S 会并发两单，第二单带旧指纹，产生假冲突。

**修法**（为守住 800 行，整段搬到新文件）：
- 新建 `apps/desktop/src/renderer/src/stores/book-save.ts`，导出 `saveActiveInto(host, options)`。
- `useBookStore.saveActive` 只保留一行转交，净减行数。
- `saveActiveInto` 行为：
  1. 进入时捕获 `relPath = host.activeDocTab`、`submitted = host.draft`、`expectedFingerprint = host.savedFingerprint`；空标签直接返回。
  2. 单飞：`host.saving === true` 时，自动保存直接返回；手动保存把 `pendingManualSavePath` 记为 `relPath` 后返回。
  3. 写盘使用捕获的三元组，不再读实时字段。
  4. 抛错分支：`notice = 保存失败：...`；仅当 `host.activeDocTab === relPath` 时 `stashActive()`（否则会污染当前标签）。
  5. 结果分支：`active = host.activeDocTab === relPath`。
     - `active`：按 `saveOutcomeOf` 的 patch 写 live 四格、设 notice、`stashActive()`；`outcome.reschedule` 且仍 active 时重排静默窗。
     - 非 `active`：以 `draftsByPath[relPath]` 现有存档为底（缺失则用捕获值造一份），合并 `outcome.patch`。绝不碰 live 四格。
     - `liveDraft` 取值：active 用 `host.draft`；非 active 用存档里的 `draft`（没有则等于 `submitted`），保证 dirty 判定只反映同一条标签。
  6. `finally` 收尾 `saving = false`；若 `pendingManualSavePath` 正好是当前标签且 `dirty`，再跑一次 `saveActiveInto`（等价手动保存排队）。

**测试**：
- 新增 `book-save.test.ts`：①切章后 A 的保存结果只落 `draftsByPath[A]`，不改 live B；②保存期间 A 又打字，dirty 保持 true；③手动保存撞上车况时，第一单结束后补跑且使用新指纹；④写盘抛错不改任何指纹。
- 既有 `useBookStore` 保存 / 自动保存用例必须保持通过。

### 2. 轮次异常时已流出的正文消失

**位置**：`packages/agent-runtime/src/tool-loop.ts` 流循环 `catch` 分支（约 L303-312）；渲染层 `useAgentStore.handleOutbound` 的 turn-end 分支（约 L333-336）。

**缺陷**：异常分支只发 `error` + `finish(failed)`；turn-end 随后清空 `streaming`，用户已经看到的半截正文从屏上消失。打断分支（L326-331）已经把 `collected.text` 以 `message{interrupted:true}` 入库。

**修法**：
- 在异常分支、发 `error` 之前，若 `collected.text !== ""`，先发 `emitSimple({ type: "message", text: collected.text, interrupted: true })`；若 `collected.reasoning !== ""`，先发 `reasoning`（`interrupted: true`），顺序为 reasoning → message → error。
- 复用现有事件与 `reduceEvent` 既有逻辑（message/reasoning 事件会把对应 streaming 清空），不改 contracts，不新增事件类型。
- `error` 与 `finish({status:"failed"})` 照旧。

**测试**：`packages/agent-runtime/test` 新增用例：stream 先产 `text-delta` 再抛错，断言事件序列含 `message{interrupted:true}`，文本等于已流出内容，随后是 `error`，最终 `status === "failed"`。既有失败轮用例的断言如仅看 error 不受影响。

### 3. 合并章节后残留死标签 / 前台停在不存在的章

**位置**：`apps/desktop/src/renderer/src/stores/book-chapter-ops.ts` 的 `mergeChapterWithNext`（约 L158-172）。

**缺陷**：只在 `activeDocTab === next.relPath` 时清标签与草稿；后台开着的 next 不清，成为死标签；前台恰是 next 时 `activeDocTab` 置空但不切到并入后的章。

**修法**：
- 无论前后台：`docTabs = docTabs.filter(p => p !== next.relPath)`，`delete draftsByPath[next.relPath]`。
- 若 `activeDocTab === next.relPath`：先把 live 四格复位（`activeDocTab = null`、`draft = ""`、`savedFingerprint = ""`、`dirty = false`、`conflict = null`），再 `await host.openDocTab(relPath)` 打开合并后的章。
- `else if (activeDocTab === relPath)` 才 `reloadActive()`，避免重复读盘。
- `ChapterOpsHost` 接口补 `openDocTab(relPath): Promise<void>`。
- 之后的 `refreshDocs()` 与 notice 不变。

**测试**：`book-chapter-ops.test.ts`（若不存在则新建）覆盖：后台 next 的标签与存档被清；前台 next 后 active 指向被并入的章且正文是合并结果。既有合并用例保持通过。

### 4. 全书替换后干净的活动稿不自动重载

**位置**：`apps/desktop/src/renderer/src/utils/book-replace.ts`；调用点 `components/SearchPanel.vue` 的 `onReplaceAll`、`composables/useFindBookScope.ts` 的 `replaceInBook`。

**缺陷**：替换成功后，当前打开稿仍是旧正文；用户继续编辑会撞 stale。脏稿不能覆盖，但干净稿没有理由不重载。

**修法**：
- 在 `book-replace.ts` 新增 `reloadCleanActiveAfterReplace(host): Promise<boolean>`：宿主需有 `activeDocTab`、`dirty`、`conflict`、`reloadActive()`。当有活动标签、`!dirty`、`conflict === null` 时调用 `reloadActive()` 并返回 true；否则返回 false；读失败返回 false（不抛）。
- `bookReplaceNotice(result, query, replacement, options?: { editorReloaded?: boolean })`：新增可选第四参，向后兼容。
  - `editorReloaded === true` 时不再输出「正开在编辑器里的篇不会自己变…」那句。
  - 脏稿 / 重载失败仍保留现有提示。
- 两个调用点在 `result.ok` 后先 `const reloaded = await reloadCleanActiveAfterReplace(book)`，再把 `{ editorReloaded: reloaded }` 传给 `bookReplaceNotice`；通知与 scan 流程不变。

**测试**：`book-replace.test.ts` 增加：干净稿重载返回 true 且 notice 不含旧提示；脏稿返回 false 且保留提示；`reloadActive` 抛错时返回 false、不 reject。

### 5. 删除唯一启用的模型档案后没有任何启用项

**位置**：`apps/desktop/src/main/provider-settings.ts` 的 `removeProfile`（约 L513-528）。

**修法**：照 `removeConnection` 已有口径：
- 过滤后 `kept`；`noneEnabled = kept.length > 0 && kept.every(p => !p.enabled)`。
- `profiles = kept.map((p, i) => ({ ...p, enabled: noneEnabled ? i === 0 : p.enabled }))`。
- 其余 `utilityProfileId` 清理逻辑不变。

**测试**：`provider-settings.test.ts` 增加：删掉启用档案后第一条剩余档案 enabled；删掉未启用档案不影响现有启用项。

### 6. 停止按钮无反馈

**位置**：`apps/desktop/src/renderer/src/stores/useAgentStore.ts` 的 `stop()`（约 L612-624）。

**修法**：
- 无 `turnId`：写 notice「这一轮已经结束。」并返回 false。
- `interruptTurn` 返回 false：同样写 notice，再返回 false。
- 抛错分支保持现有中文 notice 与返回值。
- 不改 `CenterColumn.vue` 的 `@stop="agent.stop()"`（反馈由 store 负责，避免多一份文案）。
- 注意行数：当前 797 行，新增控制在 2-3 行内。

**测试**：既有 `useAgentStore.test.ts` 的 stop 断言全部保留；新增「interruptTurn 返回 false 时 notice 有反馈」用例（现有 mock 已支持返回值）。无活动轮时 notice 断言可选新增，不破坏既有用例。

### 7. 长对话每 token 重建整条时间线

**位置**：`apps/desktop/src/renderer/src/utils/timeline.ts` 的 `buildTimeline`；`components/AgentTimeline.vue` 的 `blocks` computed 与模板 `v-for`。

**缺陷**：`blocks = computed(() => buildTimeline(items, tail))` 依赖 tail 文本；每来一个 token 都重跑整条事件数组（工具参数解析、markStaleFailures），并让模板整表参与 diff。

**修法**（不引入虚拟滚动、不改视觉与署名逻辑）：
- `timeline.ts`：
  - 导出 `EMPTY_TAIL: StreamingTail = { reasoning: "", message: "" }`。
  - 导出 `buildTailBlocks(tail): TimelineBlock[]`，内容就是现有 `buildTimeline` 末尾那两段 tail 块；`buildTimeline` 内部改为调用它，签名与行为保持（既有用例不动）。
- `AgentTimeline.vue`：
  - `settledBlocks = computed(() => buildTimeline(props.items, EMPTY_TAIL))`——只随 items 变化。
  - `liveBlocks = computed(() => buildTailBlocks(props.tail))`——只随 tail 变化。
  - `blocks = computed(() => liveBlocks.length === 0 ? settledBlocks : markStaleFailures([...settledBlocks, ...liveBlocks]))`。
  - 模板 `v-for` 增加 `v-memo="[block]"`：未变的块复用 vnode，不再每 token 重跑 markdown 渲染。
  - `signedIds`、`thinkingWindow`、模板结构、class、署名判定均不动。

**测试**：
- `timeline.test.ts` 增加 `buildTailBlocks` 的两条空 / 非空用例；既有 `buildTimeline(items, tail)` 用例全部保持通过。
- 若有组件静态接线测试扫描 `blocks` 定义，按需同步；不做性能基准测试。

### 8. 全量验收

- `apps/desktop` 下：`pnpm test`、`pnpm typecheck`、`pnpm build`。
- 根目录：`pnpm lint:budget`、`pnpm exec prettier --check .`。
- 最终全绿才算完成；任何一项红都先修到绿再汇报。

## 二、明确不做

- 不动三栏比例、左栏内容与结构、输入框整条、对话框结构。
- 不改正文行距默认值。
- 不引入虚拟滚动、不改时间线视觉与署名规则。
- 不改 contracts 的事件形状（第 2 项复用既有 `interrupted` 字段）。
- 不为全书替换新增「改了哪几篇」的回执字段（避免扩大契约）。

## 三、风险与回退

| 项 | 风险 | 回退 |
| --- | --- | --- |
| 1 | 保存逻辑搬家后行为漂移 | 逐条保留 `saveOutcomeOf` 判定；新增用例覆盖切章与并发 |
| 2 | 失败轮多出 message 块 | 只补已流出正文，顺序 reasoning → message → error；既有失败用例回归 |
| 3 | 前台合并后多一次读盘 | 用 `else if` 保证只读一次 |
| 4 | 重载失败影响替换结果展示 | helper 内部吞错并返回 false，notice 退回旧提示 |
| 5 | 删除档案误改其它启用态 | 只在 `noneEnabled` 时补第一条 |
| 6 | 空闲按 Esc 冒提示 | 提示只在用户主动停止且无轮次 / 主进程拒绝时出现，属预期反馈 |
| 7 | v-memo 漏更新 | 依赖 `[block]`，块对象变化即重渲；tail 每 token 生成新对象，必然更新 |

## 四、验收标准

1. 切章保存不再写错草稿 / 指纹；手动连按保存不产生假冲突。
2. 网络中断时屏幕上已流出的正文保留，并标「已打断」。
3. 合并章节后没有指向已删章的标签；前台自动落到合并后的章。
4. 全书替换后干净的活动稿自动显示新正文，脏稿保持原样并给出提示。
5. 删除唯一启用模型后仍有且仅有一条启用项。
6. 按停止时若这一轮已结束，界面有明确反馈。
7. 流式输出时只重建尾部块，已落定块不重新渲染。
8. 全量测试、类型检查、构建、行数预算、prettier 全绿。

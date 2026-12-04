# 任务清单：功能与逻辑八项修复

> 状态：已批准并执行。最终全量：572 个测试文件 / 7009 passed / 2 skipped；typecheck、build、行数预算、全仓 prettier 与本次改动文件的 eslint 全绿。

## T-1 保存通路（切章错写 + 手动并发）

- [x] 新建 `apps/desktop/src/renderer/src/stores/book-save.ts`，导出 `saveActiveInto(host, options)`
- [x] `useBookStore.saveActive` 改为一行转交，确保文件不超过 800 行
- [x] 保存前捕获 `relPath / submitted / expectedFingerprint`；await 后按标签是否仍活动分流
- [x] 非活动标签：只更新 `draftsByPath[relPath]`，不碰 live 四格
- [x] 手动保存单飞后排队补跑；自动保存维持现有跳过策略
- [x] 新增 `book-save.test.ts`：切章、保存期间续写、并发、抛错四条
- [x] 既有 `useBookStore` 保存 / 自动保存用例通过（全量 572 文件绿）

## T-2 失败轮保留已流出的正文

- [x] `tool-loop.ts` 异常分支：非空 reasoning → message（`interrupted: true`）→ error → finish(failed)
- [x] 新增用例：先 text-delta 再抛错，断言 message 入库与最终 failed
- [x] 既有失败轮用例通过

## T-3 合并章节清理标签与前台落点

- [x] `book-chapter-ops.ts`：无论前后台清 next 的 `docTabs` 与 `draftsByPath`
- [x] 前台是 next 时复位 live 四格并 `openDocTab(relPath)`；否则前台是 relPath 才 `reloadActive`
- [x] `ChapterOpsHost` 补 `openDocTab`
- [x] 新增 / 更新合并用例：后台死标签、前台落点
- [x] 既有拆分 / 合并用例通过

## T-4 全书替换后干净稿自动重载

- [x] `book-replace.ts` 新增 `reloadCleanActiveAfterReplace(host): Promise<boolean>`
- [x] `bookReplaceNotice` 增加可选 `{ editorReloaded }`，重载成功时去掉旧提示
- [x] `SearchPanel.vue` 与 `useFindBookScope.ts` 接入并传参
- [x] `book-replace.test.ts` 增加干净稿 / 脏稿 / 重载抛错三条
- [x] 既有替换文案用例通过

## T-5 删除模型档案后补启用

- [x] `provider-settings.ts` 的 `removeProfile` 照 `removeConnection` 补 `noneEnabled` 逻辑
- [x] 新增两条用例：删启用项、删未启用项
- [x] 既有 provider-settings 用例通过

## T-6 停止无轮次 / 被拒绝时给反馈

- [x] `useAgentStore.stop`：无 turnId 与主进程返回 false 时写「这一轮已经结束。」（真身在 `agent-stop.ts`，为守行数预算）
- [x] 新增用例；既有 stop 断言全部保留
- [x] 文件行数不超过 800

## T-7 时间线只重建尾部

- [x] `timeline.ts` 导出 `EMPTY_TAIL` 与 `buildTailBlocks`，`buildTimeline` 内部复用
- [x] `AgentTimeline.vue`：`settledBlocks` + `liveBlocks` + `blocks` 组合；模板加 `v-memo="[block]"`
- [x] 新增 `buildTailBlocks` 空 / 非空用例；既有 timeline 用例通过
- [x] 不改视觉、署名判定与模板结构

## T-8 全量验收

- [x] `apps/desktop`: `pnpm test`（572 文件 / 7009 passed / 2 skipped）
- [x] `apps/desktop`: `pnpm typecheck`
- [x] `apps/desktop`: `pnpm build`
- [x] 根目录: `pnpm lint:budget`
- [x] 根目录: `pnpm exec prettier --check .`（31 份既有格式偏差已统一，全仓通过）
- [x] 汇报逐项「改了什么 / 为什么 / 怎么验的」

/**
 * 写作目标「上一篇已保存正文」的记账本（2026-12-02）。
 *
 * 【病灶】装配层原先在切换文稿时把基准重置成空串，于是**打开一篇已有正文的章、
 * 敲一个字触发第一次自动保存**，`recordWriting` 拿到的 `previousContent` 是 `""`，
 * 增量 = 整章字数。今日字数与连续天数当场被这一篇的全文灌满，而界面上没有任何
 * 地方能看出「这两个数是虚的」。证据：旧 App.vue 的 `lastSavedContent = ""`。
 *
 * 【修法】基准按文稿各自记一份：
 * - 文稿**干净地载入**（打开 / 新建 / 盘上内容回填）时记下它的正文；
 * - 每次**确认写盘成功**后把基准推进到这次写出去的那份；
 * - 没有基准（从没见过这篇的干净稿）时目标那边按 0 增量处理——宁可少记一次，
 *   也不拿「整章字数」冒充今天写的字（判在 useWritingGoalStore.recordWriting）。
 *
 * 记账本身写成纯对象，`.vue` 里只调用它，测试不必起 Electron。
 */

export interface WritingBaseline {
  /** 这一篇上一次已知的正文；从没记过给 undefined（注意与「空稿的 ""」不是一回事）。 */
  get(relPath: string): string | undefined;
  /** 记下这一篇的基准（干净载入 / 写盘成功 / 新建空稿）。 */
  remember(relPath: string, content: string): void;
  /** 换书 / 删书时清整本，避免旧书路径在新书里撞上。 */
  clear(): void;
}

export function createWritingBaseline(): WritingBaseline {
  const byDoc = new Map<string, string>();
  return {
    get(relPath) {
      return byDoc.get(relPath);
    },
    remember(relPath, content) {
      byDoc.set(relPath, content);
    },
    clear() {
      byDoc.clear();
    }
  };
}

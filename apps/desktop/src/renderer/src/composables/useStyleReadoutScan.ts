/**
 * 腔调偏离标的全书扫描**只触发一次**（2026-12-05）。
 *
 * 原先每枚 ChapterDriftBadge 各挂一个 `watch(book.docs)`：一本千章的书，挂载时就是
 * 一千个 watcher 各调一次 `ensure`，而 `ensure` 每次都要扫全部章节拼去重键——O(N²)
 * 的字符串与过滤开销，长篇左栏因此明显变重。扫描是全书一次的事，挂在父组件上，
 * 行内只读 `marks[relPath]`。
 *
 * 单独成文件的理由与仓库其它 composable 同一份：LeftSidebar 已经贴着 800 行预算。
 */
import { watch } from "vue";
import { useBookStore } from "../stores/useBookStore";
import { useStyleReadoutStore } from "../stores/useStyleReadoutStore";

export function useStyleReadoutScan(): void {
  const book = useBookStore();
  const readout = useStyleReadoutStore();
  watch([() => book.docs, () => book.rootPath], ([docs, root]) => void readout.ensure(docs, root), {
    immediate: true
  });
}

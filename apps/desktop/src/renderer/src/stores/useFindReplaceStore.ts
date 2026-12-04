/**
 * FindReplaceStore —— 文档内查找替换（Ctrl+F）
 *
 * 状态与匹配逻辑集中在这里：组件只消费结果、派发动作；
 * 正则构建、回转、容错全部落进同一份，不拆到 .vue 里靠 DOM 暗度陈仓。
 *
 * 文本真身由调用方在每次查询/选项变动时经 highlightPositions(text) 喂入，
 * replaceCurrent() / replaceAll() 在内部持有的这份文本上操作并返回新文本——
 * 调用方拿到后用 book.onEdit 写回，再重新调 highlightPositions 把高亮对齐到新文本。
 */
import { defineStore } from "pinia";
import { computed, ref } from "vue";
// 字面匹配的模式串与「全书替换」（主进程 book-replace）吃同一份：转义只写一遍，
// 免得「面板里找得到、全书替换却换不掉」（铁律 6；判定真身在 contracts/text-replace）。
import {
  chapterReplacePreview,
  collectPositions,
  expandReplacement,
  findInDocs,
  findRegExp,
  type BookFindDoc,
  type BookFindHit,
  type FindPosition,
  type ReplacePreviewItem
} from "../utils/find-book";

export type FindScope = "chapter" | "book";
export type HighlightPosition = FindPosition;

// 上限：一次性匹配位置过多既不实用也吃性能；这边卡一条合理红线。
const MAX_POSITIONS = 10000;

export const useFindReplaceStore = defineStore("findReplace", () => {
  const visible = ref(false);
  const query = ref("");
  const replacement = ref("");
  const caseSensitive = ref(false);
  const useRegex = ref(false);
  const wholeWord = ref(false);
  const matchCount = ref(0);
  const currentIndex = ref(0);
  /** 查找范围：这一篇 / 全书。全书结果由 `scanBook` 填，跳转由面板发回父层。 */
  const scope = ref<FindScope>("chapter");
  /** 全书命中的扁平序列（按文档顺序、篇内先后）。 */
  const bookHits = ref<BookFindHit[]>([]);
  /** 最近一次经 highlightPositions 算起的位置序列——组件里的 mirror 直接读它，不再每帧重算。 */
  const positions = ref<HighlightPosition[]>([]);
  /** 全书范围的「当前这一条」；本章范围不使用。 */
  const currentBookHit = computed<BookFindHit | null>(
    () => bookHits.value[currentIndex.value] ?? null
  );

  /** 最近一次经 highlightPositions 送入的文本真身——内部态，不暴露。 */
  let lastText = "";

  /**
   * 查找面板的宿主（DocumentPane）当前挂载着吗（2026-12-02）。
   *
   * 只读 layout 的「右栏没收、是文稿模式」不够：DocumentPane 自己可能因运行时错误
   * 从未挂载（这次就是 mode 的 TDZ），layout 却仍说「该有落点」。于是 Ctrl+F 把一个
   * 看不见的 visible 置真，下一次 Esc 先被它吃掉。宿主自己报到，判据才和 DOM 一致。
   */
  const hostMounted = ref(false);

  function setHostMounted(mounted: boolean): void {
    hostMounted.value = mounted;
    // 宿主没了还留着 visible，就是那个「看不见的标记」——顺手收掉。
    if (!mounted) visible.value = false;
  }

  function open(): void {
    visible.value = true;
  }

  function close(): void {
    visible.value = false;
    query.value = "";
    replacement.value = "";
    currentIndex.value = 0;
    matchCount.value = 0;
    positions.value = [];
    bookHits.value = [];
    lastText = "";
  }

  /** 换范围：两边的结果不能互相冒充，一律清空后由对应的扫描重新填。 */
  function setScope(next: FindScope): void {
    if (scope.value === next) return;
    scope.value = next;
    positions.value = [];
    bookHits.value = [];
    matchCount.value = 0;
    currentIndex.value = 0;
  }

  function toggleCaseSensitive(): void {
    caseSensitive.value = !caseSensitive.value;
  }

  function toggleUseRegex(): void {
    useRegex.value = !useRegex.value;
  }

  function toggleWholeWord(): void {
    wholeWord.value = !wholeWord.value;
  }

  function nextMatch(): void {
    if (matchCount.value === 0) return;
    currentIndex.value = (currentIndex.value + 1) % matchCount.value;
  }

  function prevMatch(): void {
    if (matchCount.value === 0) return;
    currentIndex.value = (currentIndex.value - 1 + matchCount.value) % matchCount.value;
  }

  /**
   * 按当前 options 构建用于「找全部」的全局正则。
   * 正则非法：退回纯文本（转义后）匹配——判定与容错都在 utils/find-book 那一份。
   */
  function compileSearchRegex(): RegExp | null {
    return findRegExp(query.value, {
      caseSensitive: caseSensitive.value,
      useRegex: useRegex.value,
      wholeWord: wholeWord.value
    });
  }

  /**
   * 遍历文本算出所有起止位置；更新 matchCount / cachedPositions，
   * 并把 currentIndex 夹到合法范围内。
   */
  function highlightPositions(text: string): HighlightPosition[] {
    lastText = text;
    if (text === "" || query.value === "") {
      positions.value = [];
      matchCount.value = 0;
      currentIndex.value = 0;
      return positions.value;
    }

    const re = compileSearchRegex();
    if (re === null) {
      positions.value = [];
      matchCount.value = 0;
      currentIndex.value = 0;
      return positions.value;
    }

    const nextPositions = collectPositions(text, re, MAX_POSITIONS);

    positions.value = nextPositions;
    matchCount.value = nextPositions.length;
    if (currentIndex.value >= matchCount.value && matchCount.value > 0) {
      currentIndex.value = matchCount.value - 1;
    } else if (matchCount.value === 0) {
      currentIndex.value = 0;
    }
    return positions.value;
  }

  /**
   * 把「当前这一处」替换成 replacement：用非全局版的正则保留组引用（$1 等），
   * 选项为纯文本时再加一道「$ 字面化」免得 $ 被当成组引用吃掉。
   * 返回替换后的新文本；内部重算位置并把 currentIndex 对齐到下一处。
   */
  function replaceCurrent(): string {
    const cachedPositions = positions.value;
    if (cachedPositions.length === 0) return lastText;

    const idx = currentIndex.value;
    if (idx < 0 || idx >= cachedPositions.length) return lastText;

    const pos = cachedPositions[idx]!;
    const matchedText = lastText.slice(pos.start, pos.end);

    // 展开规则与预览同一份（utils/find-book `expandReplacement`）：正则档 $1/$& 只对这一处生效，
    // 字面档把 $ 原样落进正文——预览看到什么，这里就换出什么。
    const re = compileSearchRegex();
    const repl =
      re === null
        ? replacement.value
        : expandReplacement(matchedText, re, replacement.value, useRegex.value);

    const nextText = lastText.slice(0, pos.start) + repl + lastText.slice(pos.end);
    lastText = nextText;

    // 替换后重算——文本已变，位置序列失效。
    highlightPositions(nextText);
    // currentIndex 已被 clamp：若还有匹配，指向下一处（原逻辑下标不变即自然轮到下一处）；
    // 若无匹配则归零。
    return nextText;
  }

  /** 全部替换：用全局正则一次性搞定；currentIndex 归零。 */
  function replaceAll(): string {
    if (positions.value.length === 0 || lastText === "") return lastText;

    const re = compileSearchRegex();
    if (re === null) return lastText;

    const nextText = useRegex.value
      ? lastText.replace(re, replacement.value)
      : lastText.replace(re, () => replacement.value);

    lastText = nextText;
    highlightPositions(nextText);
    currentIndex.value = 0;
    return nextText;
  }

  /**
   * 扫全书：把每篇正文按当前选项过一遍，结果平铺成一串。
   * 内容由调用方（DocumentPane 的书范围 composable）递进来，store 不自己读盘。
   */
  function scanBook(docs: readonly BookFindDoc[]): void {
    bookHits.value = findInDocs(docs, query.value, {
      caseSensitive: caseSensitive.value,
      useRegex: useRegex.value,
      wholeWord: wholeWord.value
    });
    matchCount.value = bookHits.value.length;
    currentIndex.value = 0;
  }

  /** 点结果清单里的某一条：把「当前条」对齐过去，再交给父层跳转。 */
  function selectIndex(index: number): void {
    if (index < 0 || index >= matchCount.value) return;
    currentIndex.value = index;
  }

  /** 本章的替换预览：与实际替换同一份位置与展开规则。 */
  function previewReplace(limit?: number): ReplacePreviewItem[] {
    return chapterReplacePreview(
      lastText,
      positions.value,
      query.value,
      replacement.value,
      {
        caseSensitive: caseSensitive.value,
        useRegex: useRegex.value,
        wholeWord: wholeWord.value
      },
      limit
    );
  }

  return {
    visible,
    query,
    replacement,
    caseSensitive,
    useRegex,
    wholeWord,
    matchCount,
    currentIndex,
    scope,
    bookHits,
    currentBookHit,
    positions,
    hostMounted,
    setHostMounted,
    open,
    close,
    setScope,
    toggleCaseSensitive,
    toggleUseRegex,
    toggleWholeWord,
    nextMatch,
    prevMatch,
    replaceCurrent,
    replaceAll,
    scanBook,
    selectIndex,
    previewReplace,
    highlightPositions
  };
});

/**
 * 正文排版两档：首行缩进与段间距（2026-12-04 设置页「写作」新增）。
 *
 * 【病灶】行距 / 字号 / 列宽都给了档，真正决定「像不像一页稿纸」的两件事却没有：
 * 中文长稿习惯每段首行缩进两字，而预览里所有段落都顶格；段与段之间只有一个固定 1em，
 * 想要更松或更紧只能改 CSS。
 *
 * 【判据】与行距同一路：值写进 `--editor-indent` / `--editor-paragraph-gap`，
 * 样式表写成 `text-indent: var(--editor-indent, 0)`、`margin: var(--editor-paragraph-gap, 1em) 0`；
 * 变量缺席时就是原版式，样式表不依赖脚本。默认档与原值同义（0 / 1em），
 * 「没设置过」与「选了默认」读出来是同一个值。
 *
 * 【只作用于读稿面】编辑面是纯文本 `<textarea>`：CSS 的 `text-indent` 只认整个控件的
 * 第一个行盒，`each-line` 关键字在 Chromium 里不支持，做不到「每个自然段各缩一次」；
 * 硬套只会得到「只有第一段缩进」的假效果。所以这两档只挂在 `.markdown-body p`（分栏 / 预览）
 * 与设置页的样例上，textarea 一个字不动——面板文案要把这条说明白。
 *
 * 与 autosave / editor-leading / editor-measure 同一类本机偏好：走 localStorage，零新 IPC。
 */
export const EDITOR_INDENT_PREFERENCE_KEY = "mochen.editorIndent";
export const EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY = "mochen.editorParagraphGap";

export interface EditorTypographyPreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const EDITOR_INDENT_OPTIONS = ["0", "2em"] as const;
export type EditorIndent = (typeof EDITOR_INDENT_OPTIONS)[number];
export const EDITOR_INDENT_DEFAULT: EditorIndent = "0";

export const EDITOR_PARAGRAPH_GAP_OPTIONS = ["0", "0.7em", "1em", "1.4em"] as const;
export type EditorParagraphGap = (typeof EDITOR_PARAGRAPH_GAP_OPTIONS)[number];
export const EDITOR_PARAGRAPH_GAP_DEFAULT: EditorParagraphGap = "1em";

const EDITOR_INDENT_LABELS: Record<EditorIndent, string> = {
  "0": "不缩进",
  "2em": "缩进两字"
};

const EDITOR_INDENT_NOTES: Record<EditorIndent, string> = {
  "0": "段首顶格，与原版式一致。",
  "2em": "每段首行缩进两个字，中文长稿常见的稿纸排法。"
};

const EDITOR_PARAGRAPH_GAP_LABELS: Record<EditorParagraphGap, string> = {
  "0": "贴紧",
  "0.7em": "紧凑",
  "1em": "默认",
  "1.4em": "宽松"
};

const EDITOR_PARAGRAPH_GAP_NOTES: Record<EditorParagraphGap, string> = {
  "0": "段与段之间不留空，只靠行距分开；读起来最紧凑。",
  "0.7em": "比默认近一点，长文一屏能多放几段。",
  "1em": "与原版式一致：段距等于一行字高，换段与换行分得开。",
  "1.4em": "段与段之间更松，适合一段一段慢慢读的稿子。"
};

export interface EditorTypographyOption<T extends string> {
  value: T;
  label: string;
  note: string;
}

export function editorIndentOptions(): EditorTypographyOption<EditorIndent>[] {
  return EDITOR_INDENT_OPTIONS.map((value) => ({
    value,
    label: EDITOR_INDENT_LABELS[value],
    note: EDITOR_INDENT_NOTES[value]
  }));
}

export function editorParagraphGapOptions(): EditorTypographyOption<EditorParagraphGap>[] {
  return EDITOR_PARAGRAPH_GAP_OPTIONS.map((value) => ({
    value,
    label: EDITOR_PARAGRAPH_GAP_LABELS[value],
    note: EDITOR_PARAGRAPH_GAP_NOTES[value]
  }));
}

/** 读一档：只认档位表里的字符串（带单位），坏值 / 空串一律回默认档。 */
function loadOption<T extends string>(
  storage: EditorTypographyPreferenceStorage | null,
  key: string,
  options: readonly T[],
  fallback: T
): T {
  if (storage === null) return fallback;
  const raw = storage.getItem(key);
  if (raw === null) return fallback;
  const trimmed = raw.trim();
  return (options as readonly string[]).includes(trimmed) ? (trimmed as T) : fallback;
}

export function loadEditorIndent(storage: EditorTypographyPreferenceStorage | null): EditorIndent {
  return loadOption(
    storage,
    EDITOR_INDENT_PREFERENCE_KEY,
    EDITOR_INDENT_OPTIONS,
    EDITOR_INDENT_DEFAULT
  );
}

export function saveEditorIndent(
  storage: EditorTypographyPreferenceStorage,
  value: EditorIndent
): void {
  storage.setItem(EDITOR_INDENT_PREFERENCE_KEY, value);
}

export function loadEditorParagraphGap(
  storage: EditorTypographyPreferenceStorage | null
): EditorParagraphGap {
  return loadOption(
    storage,
    EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY,
    EDITOR_PARAGRAPH_GAP_OPTIONS,
    EDITOR_PARAGRAPH_GAP_DEFAULT
  );
}

export function saveEditorParagraphGap(
  storage: EditorTypographyPreferenceStorage,
  value: EditorParagraphGap
): void {
  storage.setItem(EDITOR_PARAGRAPH_GAP_PREFERENCE_KEY, value);
}

/** 浏览器侧取存储：没有 window / localStorage 时返回 null（调用方退回默认档，不抛错）。 */
export function editorTypographyPreferenceStorage(): EditorTypographyPreferenceStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * 两档一起读成一组 CSS 变量（DocumentPane 的 `:style` 直接铺开）。
 * 放在这里而不是组件里：变量名与默认档只有一份，组件不再抄第二遍。
 */
export function loadEditorTypographyVars(): {
  "--editor-indent": string;
  "--editor-paragraph-gap": string;
} {
  const storage = editorTypographyPreferenceStorage();
  return {
    "--editor-indent": String(loadEditorIndent(storage)),
    "--editor-paragraph-gap": String(loadEditorParagraphGap(storage))
  };
}

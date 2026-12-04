/**
 * 可自定义的全局快捷键（2026-12-04）。
 *
 * 【范围】只收「Ctrl 族里与焦点无关」的 13 枚：打开设置 / 打开作品目录 / 保存 / 文内查找 /
 * 收展左栏 / 命令面板，以及七枚面板键。其余键位**一律固定**，理由不是懒：
 *  - Enter / Shift+Enter / Ctrl+J 与发送键档、输入法合成、运行中排队绑在一起；
 *  - Tab 的语义随焦点在不在文本框里变（无障碍优先）；
 *  - Ctrl+1–9、Ctrl+PageUp/Down 是位置型键，改掉之后「第 N 枚」这句话本身失去意义；
 *  - Ctrl+= / - / 0 是桌面应用通行键位，缩放页与快捷键页都按这三枚写；
 *  - Y/A/P/D 只在聚焦待审卡时生效，Esc 的优先级链住在 escape-policy。
 * 把这些也开放等于让用户自己拆掉护栏，收益只有「看起来都能改」。
 *
 * 【判据】唯一一份默认表在本文件；`resolveHotkey` 只按这张表匹配（用户覆盖也在这张表的形状里），
 * 指南表与设置页都从这里取显示与校验。冲突规则只有两件：
 *  ① 可改的 13 枚之间不许撞；
 *  ② 不许占用固定键位（Ctrl+J / Ctrl+Enter / Ctrl+1–9 / Ctrl+PageUp/Down / Ctrl+= - 0）
 *    与编辑器系统键（Ctrl+A/C/V/X/Z/Y、Ctrl+Shift+Z）——后者被抢走等于输入框坏掉。
 * 存进 localStorage 的是 `动作 → "ctrl+shift+f"` 这样的组合串；坏值 / 撞键 / 未知动作整份回默认，
 * 只缺几项则按默认补齐，不做「一半生效一半静默」——与设置包导入同一条口径。
 */
export const HOTKEY_BINDINGS_PREFERENCE_KEY = "mochen.hotkeyBindings";
/**
 * 改键后广播（2026-12-04）：保存按钮的 tooltip / aria-keyshortcuts 这类「屏上写着键」的地方
 * 必须跟着变，不能等到组件重挂。保存函数与设置包导入都发这一条，监听方只做「重读一次」。
 */
export const HOTKEY_BINDINGS_CHANGED_EVENT = "mochen:hotkey-bindings-changed";

export const BINDABLE_HOTKEY_ACTIONS = [
  "open-settings",
  "open-book",
  "save-doc",
  "open-find-replace",
  "toggle-left",
  "open-command-palette",
  "panel:search",
  "panel:notes",
  "panel:templates",
  "panel:outline",
  "panel:goals",
  "panel:story-bible",
  "panel:editor-view"
] as const;

export type BindableHotkeyAction = (typeof BINDABLE_HOTKEY_ACTIONS)[number];

/** 可改键位只允许 Ctrl（+ 可选 Shift）+ 一个字母或逗号；Alt / Meta 一律不收。 */
export interface HotkeyBinding {
  key: string;
  shift: boolean;
}

export type HotkeyBindings = Record<BindableHotkeyAction, HotkeyBinding>;

const DEFAULT_COMBOS: Record<BindableHotkeyAction, string> = {
  "open-settings": "ctrl+,",
  "open-book": "ctrl+o",
  "save-doc": "ctrl+s",
  "open-find-replace": "ctrl+f",
  "toggle-left": "ctrl+b",
  "open-command-palette": "ctrl+k",
  "panel:search": "ctrl+shift+f",
  "panel:notes": "ctrl+shift+n",
  "panel:templates": "ctrl+shift+t",
  "panel:outline": "ctrl+shift+o",
  "panel:goals": "ctrl+shift+g",
  "panel:story-bible": "ctrl+shift+b",
  "panel:editor-view": "ctrl+shift+p"
};

/**
 * 固定键位：这 13 枚可改的键不许占用它们，否则固定动作会被静默挤掉。
 * 后面这几枚是编辑器 / 系统的撤消、重做、复制粘贴一类：抢走之后「Ctrl+A 全选」会变成开设置，
 * 用户不会觉得这是「自定义成功」，只会觉得输入框坏了。
 */
const RESERVED_COMBOS = new Set([
  "ctrl+j",
  "ctrl+enter",
  "ctrl+=",
  "ctrl+-",
  "ctrl+0",
  "ctrl+1",
  "ctrl+2",
  "ctrl+3",
  "ctrl+4",
  "ctrl+5",
  "ctrl+6",
  "ctrl+7",
  "ctrl+8",
  "ctrl+9",
  "ctrl+pagedown",
  "ctrl+pageup",
  "ctrl+a",
  "ctrl+c",
  "ctrl+v",
  "ctrl+x",
  "ctrl+z",
  "ctrl+y",
  "ctrl+shift+z"
]);

export interface HotkeyBindingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 解析组合串：`ctrl+a` / `ctrl+shift+a` / `ctrl+,`；其余（裸键、Alt、多字符）一律 null。 */
export function parseHotkeyCombo(raw: string): HotkeyBinding | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed.startsWith("ctrl+")) return null;
  const rest = trimmed.slice("ctrl+".length);
  const shift = rest.startsWith("shift+");
  const key = shift ? rest.slice("shift+".length) : rest;
  if (!/^([a-z]|,)$/.test(key)) return null;
  return { key, shift };
}

export function formatHotkeyCombo(binding: HotkeyBinding): string {
  return binding.shift
    ? `Ctrl Shift ${binding.key.toUpperCase()}`
    : `Ctrl ${binding.key.toUpperCase()}`;
}

/** 组合串的规范形（存盘与比对共用）：`ctrl+shift+f`。 */
export function comboTextOf(binding: HotkeyBinding): string {
  return binding.shift ? `ctrl+shift+${binding.key}` : `ctrl+${binding.key}`;
}

export const DEFAULT_HOTKEY_BINDINGS: HotkeyBindings = Object.fromEntries(
  BINDABLE_HOTKEY_ACTIONS.map((action) => {
    const parsed = parseHotkeyCombo(DEFAULT_COMBOS[action]);
    if (parsed === null) throw new Error(`默认键位写坏了：${action} → ${DEFAULT_COMBOS[action]}`);
    return [action, parsed];
  })
) as HotkeyBindings;

/**
 * 把一次按键收成绑定：必须带 Ctrl，不许 Alt / Meta，键必须是单个字母或逗号。
 * 不读 DOM 的 KeyboardEvent 类型，只取四个布尔与 key——测试可以直接喂对象。
 */
export function hotkeyBindingFromEvent(event: {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): HotkeyBinding | null {
  if (!event.ctrlKey || event.altKey || event.metaKey) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : "";
  if (!/^([a-z]|,)$/.test(key)) return null;
  return { key, shift: event.shiftKey };
}

/** 冲突检查：返回一句中文理由；可用回 null。 */
export function hotkeyBindingConflict(
  bindings: HotkeyBindings,
  action: BindableHotkeyAction,
  binding: HotkeyBinding
): string | null {
  const combo = comboTextOf(binding);
  if (RESERVED_COMBOS.has(combo)) return `${formatHotkeyCombo(binding)} 是固定键位，不能占用`;
  for (const other of BINDABLE_HOTKEY_ACTIONS) {
    if (other === action) continue;
    if (comboTextOf(bindings[other]) === combo) {
      return `${formatHotkeyCombo(binding)} 已经分给了另一个动作`;
    }
  }
  return null;
}

/** 按当前绑定表匹配一次按键：命中回动作，未命中 null。调用方已保证 Ctrl 族。 */
export function matchHotkeyBinding(
  bindings: HotkeyBindings,
  key: string,
  mods: { ctrl: boolean; shift: boolean; alt: boolean; meta: boolean }
): BindableHotkeyAction | null {
  if (!mods.ctrl || mods.alt || mods.meta) return null;
  const pressed = key.length === 1 ? key.toLowerCase() : key;
  for (const action of BINDABLE_HOTKEY_ACTIONS) {
    const binding = bindings[action];
    if (binding.key === pressed && binding.shift === mods.shift) return action;
  }
  return null;
}

/**
 * 读偏好：坏 JSON / 未知动作 / 坏组合 / 撞键 / 占固定键 ⇒ 整份回默认。
 * 只写了一部分动作的旧数据按「缺的用默认」补齐，不把整份判死。
 */
export function loadHotkeyBindings(storage: HotkeyBindingStorage | null): HotkeyBindings {
  if (storage === null) return { ...DEFAULT_HOTKEY_BINDINGS };
  const raw = storage.getItem(HOTKEY_BINDINGS_PREFERENCE_KEY);
  if (raw === null || raw.trim() === "") return { ...DEFAULT_HOTKEY_BINDINGS };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_HOTKEY_BINDINGS };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ...DEFAULT_HOTKEY_BINDINGS };
  }
  // 未知动作不是「以后再说」：这份数据只该由本文件写。多出来的键说明包被改过或版本错位，
  // 静默忽略会让用户带着一份自认为生效、实际一半没读的表继续用。
  if (
    Object.keys(parsed).some((key) => !(BINDABLE_HOTKEY_ACTIONS as readonly string[]).includes(key))
  ) {
    return { ...DEFAULT_HOTKEY_BINDINGS };
  }
  const next = { ...DEFAULT_HOTKEY_BINDINGS };
  for (const action of BINDABLE_HOTKEY_ACTIONS) {
    const value = (parsed as Record<string, unknown>)[action];
    if (value === undefined) continue;
    if (typeof value !== "string") return { ...DEFAULT_HOTKEY_BINDINGS };
    const binding = parseHotkeyCombo(value);
    if (binding === null) return { ...DEFAULT_HOTKEY_BINDINGS };
    next[action] = binding;
  }
  // 整份再做一次唯一性 / 固定键校验：半份坏数据同样不能生效。
  const seen = new Set<string>();
  for (const action of BINDABLE_HOTKEY_ACTIONS) {
    const combo = comboTextOf(next[action]);
    if (RESERVED_COMBOS.has(combo) || seen.has(combo)) return { ...DEFAULT_HOTKEY_BINDINGS };
    seen.add(combo);
  }
  return next;
}

/**
 * ARIA 的键位写法（`aria-keyshortcuts`）：修饰键用 `Control` / `Shift`，键名沿用可打印字符。
 * 这不是给人看的（给人看的在 formatHotkeyCombo），两者各司其职、共用同一份绑定。
 */
export function hotkeyBindingAriaShortcut(binding: HotkeyBinding): string {
  const key = binding.key === "," ? "," : binding.key.toUpperCase();
  return binding.shift ? `Control+Shift+${key}` : `Control+${key}`;
}

/** 广播一次「键位表变了」；没有 window（单测 / 主进程）时静默。 */
export function notifyHotkeyBindingsChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(HOTKEY_BINDINGS_CHANGED_EVENT));
  } catch {
    // 通知只是让屏上文案重读；监听方抛错不能把「已经存住了」这件事变成失败。
  }
}

/**
 * 写偏好并广播。localStorage 在隐私模式 / 配额满时会抛：这时返回 false，
 * 调用方仍可把这次改动留在内存里，但不能假装已经存住。
 */
export function saveHotkeyBindings(
  storage: HotkeyBindingStorage | null,
  bindings: HotkeyBindings
): boolean {
  if (storage === null) return false; // 没有 localStorage：只改内存，不把设置页按崩
  const payload = Object.fromEntries(
    BINDABLE_HOTKEY_ACTIONS.map((action) => [action, comboTextOf(bindings[action])])
  );
  try {
    storage.setItem(HOTKEY_BINDINGS_PREFERENCE_KEY, JSON.stringify(payload));
  } catch {
    return false;
  }
  notifyHotkeyBindingsChanged();
  return true;
}

/** 浏览器侧取存储：没有 window / localStorage 时返回 null（调用方退回默认表，不抛错）。 */
export function hotkeyBindingsPreferenceStorage(): HotkeyBindingStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

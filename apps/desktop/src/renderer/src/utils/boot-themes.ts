/**
 * 开机画面主题（2026-12-15）。
 *
 * 来源念头：SkillHub 里 `dsh-boot-suite` / `dsh-550c-boot` / `dsh-video-skin` 那几枚
 * 都在「同一段开机动画换一套皮」——说明六步授权这段骨架已经立住了，缺的是可挑的变体。
 * 墨宸自己的开机画面 2026-12-14 就做成了「黑幕厂牌 → 过曝洗白 → 暖白档案底板 → 六步授权 →
 * 色散故障揭幕」，这一层把**主题**拆出来，让作者按当天的心情挑一套：
 *
 *  - `dossier`（默认）：档案授权。原版那套暖白纸 + 橙色信号色，一字未改；
 *  - `terminal`：550C 终端。深绿 CRT + 琥珀提示，六步换成上电自检的日志口吻；
 *  - `manuscript`：宣纸手稿。米色稿纸 + 朱砂红，六步换成「铺纸 / 研墨 / 定调 / 落笔 / 过目 / 续章」。
 *
 * 为什么主题数据住这里、不塞进 `boot-splash.ts`：那边管**时序与策略**（黑幕/洗白/揭幕、
 * 三档播放策略、音效与日账），这份只管**换皮**（六步文案、提示音、配色交给 CSS）。
 * 两件事分开，加一套主题不用动时序，改一次时序也不会踩到三套文案。
 *
 * 与 `boot-splash.ts` 同一条纪律：偏好住**长期**存储（localStorage），与「这次会话播过了」
 * 的会话账分住两个 storage；存储不可用一律按默认档处理，绝不挡启动。
 */
import type { BootStep } from "./boot-splash";
import { BOOT_STEPS } from "./boot-splash";

export type BootTheme = "dossier" | "terminal" | "manuscript";

/** 提示音三枚参数：低音 / 高音（最后一步用高音）/ 波形。三套主题各一个音色。 */
export interface BootTone {
  low: number;
  high: number;
  type: "sine" | "square" | "triangle";
}

export interface BootThemeDef {
  id: BootTheme;
  /** 设置页下拉里那一行。 */
  label: string;
  /** 悬停说明：一句话讲这套长什么样。 */
  hint: string;
  /** 六步文案：时序（holdMs）与默认档同节拍，换的只是措辞与语气。 */
  steps: readonly BootStep[];
  /** 提示音。波形与频率都在这，组件不自己写死 620/880。 */
  tone: BootTone;
}

/** 终端 550C 的六步：上电自检口吻，英文副题是机器吐的日志。 */
const TERMINAL_STEPS: readonly BootStep[] = [
  {
    title: "墨宸终端 550C",
    latin: "MCHEN TERMINAL 550C",
    status: "上电自检…",
    note: "ENTER / 空格 / 点击 跳过自检",
    holdMs: 1200
  },
  {
    title: "只读区校验",
    latin: "ROM CHECKSUM OK",
    status: "校验只读区…",
    note: "自动推进",
    holdMs: 1100
  },
  {
    title: "装载写作镜像",
    latin: "MOUNTING WRITE IMAGE",
    status: "装载中…",
    note: "自动推进",
    holdMs: 600
  },
  {
    title: "扫描文稿分区",
    latin: "SCANNING MANUSCRIPT VOLUMES",
    status: "扫描分区…",
    note: "自动推进",
    holdMs: 600
  },
  {
    title: "磁盘就绪 · 校验通过",
    latin: "DISK READY · ALL GREEN",
    status: "就绪",
    note: "自动推进",
    holdMs: 750
  },
  {
    title: "欢迎上机 · 作者",
    latin: "WELCOME, AUTHOR",
    status: "终端就绪",
    note: "ESC / 点击 进入正文",
    holdMs: 1000
  }
];

/** 宣纸手稿的六步：写作仪式口吻（铺纸 → 研墨 → 定调 → 落笔 → 过目 → 续章）。 */
const MANUSCRIPT_STEPS: readonly BootStep[] = [
  {
    title: "铺纸",
    latin: "SHEET LAID",
    status: "铺开新纸…",
    note: "ENTER / 空格 / 点击 继续",
    holdMs: 1200
  },
  {
    title: "研墨",
    latin: "INK GROUND",
    status: "研墨中…",
    note: "自动推进",
    holdMs: 1100
  },
  {
    title: "定调",
    latin: "TONE SET",
    status: "定下这一章的调子…",
    note: "自动推进",
    holdMs: 600
  },
  {
    title: "落笔",
    latin: "BRUSH TO PAPER",
    status: "起笔…",
    note: "自动推进",
    holdMs: 600
  },
  {
    title: "过目",
    latin: "FIRST READING",
    status: "通读一遍…",
    note: "自动推进",
    holdMs: 750
  },
  {
    title: "续章",
    latin: "CHAPTER CONTINUES",
    status: "可以接着写了",
    note: "ESC / 点击 进入正文",
    holdMs: 1000
  }
];

export const BOOT_THEMES: readonly BootThemeDef[] = [
  {
    id: "dossier",
    label: "档案授权 · 原版",
    hint: "暖白档案底板配橙色信号色，六步访问授权。",
    steps: BOOT_STEPS,
    tone: { low: 620, high: 880, type: "sine" }
  },
  {
    id: "terminal",
    label: "550C · 终端自检",
    hint: "墨绿 CRT 配琥珀提示，六步换成上电自检日志；提示音是方波。",
    steps: TERMINAL_STEPS,
    tone: { low: 440, high: 880, type: "square" }
  },
  {
    id: "manuscript",
    label: "宣纸手稿 · 落笔前",
    hint: "米色稿纸配朱砂红，六步是铺纸、研墨、定调、落笔、过目、续章。",
    steps: MANUSCRIPT_STEPS,
    tone: { low: 330, high: 520, type: "triangle" }
  }
];

/** 默认档：不改主题的老用户走这一套，与 2026-12-14 原版逐字一致。 */
export const BOOT_THEME_DEFAULT: BootTheme = "dossier";

export const BOOT_THEME_KEY = "mochen.boot-splash:theme";

/** 三套主题的 id 集合；认不出的存盘值一律按默认档（与播放策略同一条宽容口径）。 */
export function bootThemeOfValue(raw: string | null | undefined): BootTheme {
  if (raw === "terminal" || raw === "manuscript" || raw === "dossier") return raw;
  return BOOT_THEME_DEFAULT;
}

/** 读主题偏好。存储不可用（隐私模式 / 异常）按默认档处理。 */
export function bootTheme(storage: Pick<Storage, "getItem"> | null): BootTheme {
  try {
    return bootThemeOfValue(storage?.getItem(BOOT_THEME_KEY));
  } catch {
    return BOOT_THEME_DEFAULT;
  }
}

/** 写主题偏好。写失败只影响下次还记不记得，不挡启动，也不抛。 */
export function saveBootTheme(storage: Pick<Storage, "setItem"> | null, theme: BootTheme): void {
  try {
    storage?.setItem(BOOT_THEME_KEY, theme);
  } catch {
    /* 写不进去就这次生效 */
  }
}

/** 按 id 取主题定义；认不出回默认档（调用方永远拿得到一套完整六步，不会空模板）。 */
export function bootThemeDef(id: BootTheme): BootThemeDef {
  return BOOT_THEMES.find((theme) => theme.id === id) ?? BOOT_THEMES[0]!;
}

/** 设置页下拉：三套主题的 id 与中文名。顺序即声明顺序。 */
export function bootThemeChoices(): Array<{ id: BootTheme; label: string }> {
  return BOOT_THEMES.map((theme) => ({ id: theme.id, label: theme.label }));
}

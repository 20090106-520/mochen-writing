/**
 * 墨宸开机序列（2026-12-14）。
 *
 * 来源：用户装进本仓 DSH profile 的 `dsh-startup-screen`。上游那套是往 DSH 的
 * index.html 注入一层全屏 overlay（黑幕 → 过曝洗白 → 暖白档案底板 → 六步访问授权 →
 * 色散故障揭幕），靠 `/dsh-startup/*` 路由取自己的 splash.js / splash.css。
 *
 * 这里**不搬它的运行时代码与素材**：
 *  - 上游 77KB 的 splash.js 是给 DSH 页面结构写的，还带 `/dsh-startup/asset/*.mp3`；
 *    那些录音是第三方素材，上游 README 的免责声明明确「不在 MIT 内」。
 *  - 墨宸要的是**自己的开机动画**，所以版式与节奏照搬，品牌换成墨宸，音效改成
 *    WebAudio 现场合成的轻提示音（不落任何音频文件）。
 *
 * 本文件只放**纯数据与纯函数**：六步文案、时序、要不要播、进度。判据都能单测，
 * 组件（`components/BootSplash.vue`）只负责接线与画。
 */

export interface BootStep {
  /** 中央中文主字。 */
  title: string;
  /** 等宽英文副标题，逐字打出来。 */
  latin: string;
  /** 底部状态行（对应上游「等待用户授权…」那一格）。 */
  status: string;
  /** 副标题下面那行操作提示。 */
  note: string;
  /** 这一步停留多久（毫秒）。点一下可以提前推进。 */
  holdMs: number;
}

/**
 * 黑幕停留：标识与字标淡入。
 *
 * 900ms 而不是 700ms（2026-12-14 真机截图撞出来的）：字标那条淡入是 900ms/90ms 延迟，
 * 700ms 的停留里它只走到七成，洗白就已经压上来了 —— 用户看到的「墨宸 AI」是一层灰影子。
 * 停留加长到能把它落稳，同时把那几条入场动画压进这个窗口（见 boot-splash.css）。
 */
export const BOOT_CURTAIN_MS = 900;
/** 过曝洗白扫过整窗。 */
export const BOOT_WASH_MS = 550;
/** 揭幕（色散故障 + 幕布收起）。 */
export const BOOT_REVEAL_MS = 500;
/** 一次会话只播一次：键与上游 `mode: session` 同义（新开应用 = 新会话）。 */
export const BOOT_PLAYED_KEY = "mochen:boot-splash:played";

export const BOOT_BRAND = {
  name: "墨宸 AI",
  latin: "MCHEN · WRITE WITH INTELLIGENCE",
  /** 左上角三行厂牌，对应上游 DEEPSEEK / SYNTHESIZE INTELLIGENCE / HARNESS OS。 */
  lines: ["MCHEN", "WRITE WITH INTELLIGENCE", "AI STUDIO"],
  rev: "REV 1.0 · LOCAL PROFILE",
  identity: "创作者",
  identityId: "0087",
  footer: "POWERED BY MCHEN"
};

export const BOOT_STEPS: readonly BootStep[] = [
  {
    title: "需要访问许可",
    latin: "ACCESS PERMISSION REQUIRED",
    status: "等待用户授权…",
    note: "ENTER / 空格 / 点击 继续",
    holdMs: 1200
  },
  {
    title: "身份资料确认",
    latin: "IDENTITY VERIFICATION",
    status: "核验身份资料…",
    note: "ENTER / 空格 / 点击 继续",
    holdMs: 1100
  },
  {
    title: "接收访问需求",
    latin: "ACCESS REQUEST RECEIVED",
    status: "正在接收…",
    note: "自动推进",
    holdMs: 600
  },
  {
    title: "开始读取权限",
    latin: "PERMISSION READ STARTED",
    status: "读取权限中…",
    note: "自动推进",
    holdMs: 600
  },
  {
    title: "读取完毕 · 核验通过",
    latin: "READ COMPLETE · VERIFIED",
    status: "核验通过",
    note: "自动推进",
    holdMs: 750
  },
  {
    title: "欢迎「创作者」访问",
    latin: "WELCOME, CREATOR",
    status: "欢迎访问",
    note: "ESC / 点击 关闭",
    holdMs: 1000
  }
];

/**
 * 播放策略（2026-12-14 补）。**默认「每次新会话」**，与上游 `mode: session` 同义。
 *
 * 【为什么要有这一格】八秒的开机动画第一遍是仪式感，第三十遍就是门槛。原先用户只有
 * 一条退路——去外观页打开「减少动效」，而那会把全仓的动效一起关掉，代价完全不对等。
 * 现在三档各自说清：
 *  - `session`：每开一次应用播一次（重载界面不重播，见 BOOT_PLAYED_KEY）；
 *  - `daily`：一天只播第一次（跨天只比日期，日账住 localStorage）；
 *  - `off`：不播。
 */
export type BootPolicy = "session" | "daily" | "off";

export const BOOT_POLICY_KEY = "mochen.boot-splash:policy";
/** `daily` 的日账：住 localStorage（跨会话），值是 `YYYY-MM-DD`。 */
export const BOOT_PLAYED_DAY_KEY = "mochen.boot-splash:played-day";

/**
 * 长期偏好住这里（localStorage）。**与「这次会话播过了」分住两个 storage**：
 * 会话账重载就该重来，偏好不该跟着重来。`window` 不在（单测跑在 node 里）就当没有存储。
 */
export function bootPreferenceStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 读策略。认不出的一律按默认 `session`——不认识的字符串不能变成「不播」。 */
export function bootPolicy(storage: Pick<Storage, "getItem"> | null): BootPolicy {
  try {
    const raw = storage?.getItem(BOOT_POLICY_KEY);
    return raw === "daily" || raw === "off" ? raw : "session";
  } catch {
    return "session";
  }
}

/** 写策略。写不进去只影响下次还记不记得，不挡启动。 */
export function saveBootPolicy(storage: Pick<Storage, "setItem"> | null, policy: BootPolicy): void {
  try {
    storage?.setItem(BOOT_POLICY_KEY, policy);
  } catch {
    /* 同上 */
  }
}

/** 本地日期戳 `2026-12-14`。跨天只看日期不看时刻——凌晨三点也算同一天。 */
export function bootDayStamp(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/**
 * 要不要播。判据按顺序短路，每一条都能单测：
 *  - 系统开了「减少动态效果」：一次都不播——它不是内容，是装饰，系统那一档优先级最高；
 *  - `off`：用户自己说的，系统那档之上也得听他的；
 *  - `daily`：今天播过就不播（日账读不到按「没播过」，宁可多播一次）；
 *  - `session`：这次会话播过就不播（旧判据，原样保留）。
 * 存储不可用（隐私模式/异常）一律按「没播过」：宁可多播一次，也不能把启动层卡死。
 */
export function bootShouldPlay(
  storage: Pick<Storage, "getItem"> | null,
  reducedMotion: boolean,
  policy: BootPolicy = "session",
  pref: Pick<Storage, "getItem"> | null = null,
  now: Date = new Date()
): boolean {
  if (reducedMotion) return false;
  if (policy === "off") return false;
  if (policy === "daily") {
    try {
      return pref?.getItem(BOOT_PLAYED_DAY_KEY) !== bootDayStamp(now);
    } catch {
      return true;
    }
  }
  try {
    return storage?.getItem(BOOT_PLAYED_KEY) !== "1";
  } catch {
    return true;
  }
}

/** 记一笔「播过了」。会话账进 sessionStorage；日账进 localStorage，两张一起记。 */
export function markBootPlayed(
  storage: Pick<Storage, "setItem"> | null,
  pref: Pick<Storage, "setItem"> | null = null,
  now: Date = new Date()
): void {
  try {
    storage?.setItem(BOOT_PLAYED_KEY, "1");
  } catch {
    /* 存储写不进去就下次再播，不能因此挡住界面 */
  }
  try {
    pref?.setItem(BOOT_PLAYED_DAY_KEY, bootDayStamp(now));
  } catch {
    /* 同上：日账记不住，最多多播一次 */
  }
}

/**
 * 音效偏好（2026-12-14）。**与「播过没有」分开存，而且不是同一个 storage**：
 *
 *  - 「播过没有」是会话内的账，住 sessionStorage，重载界面就该重来一次；
 *  - 「要不要响」是长期偏好，住 localStorage —— 用户在开机画面上按了 SFX OFF，
 *    下次开机不该又响一遍。原先它只是个内存里的 ref，关掉等于只在这一次生效，
 *    那枚按钮本质上是个假开关。
 *
 * 默认开：播不播已经由「减少动效」和这条偏好管了，音效再默认静音，
 * 用户就只能在完全无声的情况下看这段动画，没有发现的入口。
 */
export const BOOT_SOUND_KEY = "mochen.boot-splash:sound";

/** 读音效偏好。存储不可用（隐私模式）按默认「开」处理，与播不播同一条宽容口径。 */
export function bootSoundEnabled(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(BOOT_SOUND_KEY) !== "0";
  } catch {
    return true;
  }
}

/** 写音效偏好。写失败只影响「下次还记不记得」，不挡启动。 */
export function setBootSoundEnabled(
  storage: Pick<Storage, "setItem"> | null,
  enabled: boolean
): void {
  try {
    storage?.setItem(BOOT_SOUND_KEY, enabled ? "1" : "0");
  } catch {
    /* 写不进去就这次生效，不因此报错 */
  }
}

/** 某一步开始前已经过去的毫秒数（含黑幕与洗白）。 */
export function stepStartMs(index: number): number {
  const upto = Math.max(0, Math.min(index, BOOT_STEPS.length));
  let sum = BOOT_CURTAIN_MS + BOOT_WASH_MS;
  for (let i = 0; i < upto; i += 1) sum += BOOT_STEPS[i]?.holdMs ?? 0;
  return sum;
}

/** 整段动画的理论总时长（含揭幕）。 */
export function totalBootMs(): number {
  return stepStartMs(BOOT_STEPS.length) + BOOT_REVEAL_MS;
}

/**
 * 第 index 步的进度（0–1），进度条用它。
 * `total` 默认取原版六步；主题各自六步时由调用方传入自己的步数（2026-12-15 主题化）。
 */
export function progressAt(index: number, total: number = BOOT_STEPS.length): number {
  if (total <= 0) return 1;
  return Math.max(0, Math.min(1, (index + 1) / total));
}

/** 两位补零：界面上的 `[ 01 / 06 ]` 与编号都走它。 */
export function pad2(value: number): string {
  return String(Math.max(0, Math.trunc(value))).padStart(2, "0");
}

/** 左上角那个 HH:MM:SS，按启动那一刻取一次。 */
export function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => pad2(n)).join(":");
}

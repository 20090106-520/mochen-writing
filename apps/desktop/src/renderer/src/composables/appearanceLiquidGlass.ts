/**
 * 液态玻璃材质的**唯一一份参数表**（2026-11-09）。
 *
 * 【它是什么，不是什么】
 * 它是一层可开关的材质：只给「浮在内容之上」的表面（输入卡、菜单、检查浮层、对话框、
 * 标题带、状态提示）加半透明底 + 模糊 + 内侧高光 + 外缘细描边 + 带强调色的折射阴影。
 * 它**不是**第 17 套皮肤，也**不碰**正文阅读区——长文压在玻璃上会掉对比度与清晰度。
 *
 * 【为什么值全在这里算，而不是散进各组件】
 * 十六套皮肤各有自己的背景/前景/强调色与玻璃档（`theme.glass`），
 * 同一个 `blur: 16px` 在素面浅皮与深色插画皮上不是一回事。
 * ⇒ 参数按「皮肤 × 明暗」现算：底色取该皮肤自己的背景混一点自己的强调色，
 *   阴影的彩色晕取强调色，模糊/不透明度取该皮肤的玻璃档。
 * ⇒ 组件里只消费 `--lg-*` 这一族 token（`styles/liquid-glass.css` 是唯一的应用点），
 *   不允许哪个组件自己再写一套 `backdrop-filter` 数值。
 *
 * 【深色的可读性怎么保证】
 * 暗色下把底色的**不透明度抬到 0.78–0.90**（浅色 0.68–0.84），并且底色里混的强调色
 * 只占 4%–5%。玻璃后面无论透出什么，压在最上面的文字仍然是 `--text-primary`，
 * 而它到这块底色的对比度守卫（`liquid-glass-guard.test.ts`）按每套皮肤逐条量过。
 */

import type {
  AppearanceGlass,
  AppearanceLiquidGlass,
  AppearanceLiquidGlassIntensity
} from "@mochen/contracts";
import { hexToRgb, mixRgba, rgba } from "./appearanceColor";

export interface LiquidGlassInput {
  /** 设置页那一档：跟随皮肤 / 强开 / 强关。 */
  setting: AppearanceLiquidGlass;
  /** 这套皮肤自己的玻璃档（`none` 表示它是素面）。 */
  glass: AppearanceGlass;
  /** 浓度档（2026-11-10）：calm=克制（出厂默认），vivid=网上那种重模糊+高光环的「浓郁」。 */
  intensity?: AppearanceLiquidGlassIntensity;
  accent: string;
  background: string;
  foreground: string;
}

export interface LiquidGlassMaterial {
  enabled: boolean;
  /** 半透明底：背景色混一点强调色，alpha 由玻璃档与明暗决定。 */
  fill: string;
  /** 叠在底色上的内侧高光 / 折射层（`background-image`，两层渐变）。 */
  sheen: string;
  /** 外缘 1px 细描边。 */
  ring: string;
  /** 内侧 1px 高光的颜色（写进 `box-shadow` 的 inset 那一段）。 */
  specular: string;
  blur: string;
  saturate: string;
  /** 静置时的柔和折射阴影（含 1px 内高光）。 */
  shadow: string;
  /** hover / 聚焦时抬一档的阴影。 */
  shadowHover: string;
  /** 按下时收一档的阴影：卡片被压向桌面，远景那一档几乎收干净。 */
  shadowPress: string;
  /**
   * 跟随指针的镜面高光（`radial-gradient`）。
   *
   * 中心读 `--lg-pointer-x` / `--lg-pointer-y`（组件在 pointermove 里逐帧写，
   * 根上那两个是静置默认值）。这是「液态」这一笔唯一的真身：
   * 光随指针走，玻璃才有厚度；固定不动的高光只是一张贴图。
   */
  pointer: string;
  /** 高光静置位置与 hover 位置（`background-position`：只挪光，不挪盒子）。 */
  sheenRest: string;
  sheenHover: string;
}

/**
 * 玻璃档 → 模糊 / 饱和 / 底色不透明度。
 *
 * 模糊上限压在 20px：再往上就要开始吃 GPU，而本层只用在少数几张浮层上，
 * 20px 已经能盖住背后的字迹轮廓。`none` 的值只是占位——`enabled` 为 false 时
 * 样式表整族规则不生效，但 token 仍要给出合法值，避免 `var()` 落空成透明。
 */
const GLASS_TIERS: Record<
  AppearanceGlass,
  { blur: number; saturate: number; lightAlpha: number; darkAlpha: number }
> = {
  none: { blur: 0, saturate: 1, lightAlpha: 1, darkAlpha: 1 },
  /* 2026-11-28 材质第二刀：浅色档整体再透 4 个百分点。
     旧值是「怕字掉对比度」一路加上去的，量下来 4.5:1 的守卫一直富余——
     而代价是浅色皮肤上的玻璃读成一块奶白塑料（截图里卡面与纸面只差一档）。
     暗色档**一个数都没动**：那一边的余量本来就在刀口上。 */
  subtle: { blur: 12, saturate: 1.2, lightAlpha: 0.64, darkAlpha: 0.78 },
  standard: { blur: 16, saturate: 1.3, lightAlpha: 0.72, darkAlpha: 0.85 },
  strong: { blur: 20, saturate: 1.38, lightAlpha: 0.8, darkAlpha: 0.9 },
  regions: { blur: 20, saturate: 1.42, lightAlpha: 0.58, darkAlpha: 0.84 }
};

/** 底色里混多少强调色。
    2026-11-28 第二刀：浅色从 2% 抬到 5%，深色 5% 抬到 6%。
    原先那 2% 是按「别把玻璃染成彩卡」定的，量下来却不够——
    截图里换到暖色皮肤（晴窗/暖砂）时，玻璃面仍是同一块冷白，跟纸底两个色温。
    5% 只够让玻璃「接住环境色」：蓝皮偏冷、暖皮偏暖，而不至于读成一张有色卡。 */
const TINT_RATIO = { light: 0.05, deep: 0.06 } as const;

/**
 * 「深色底」按**这套皮肤自己的底色亮度**判，不按当前肤色模式。
 *
 * 真机撞过的坑：`xi-night`（绯青·夜影）与 `ye-lamp` 这类皮肤，**浅色模式下底色本来就是深蓝**。
 * 若按 `scheme === "dark"` 给不透明度，它们的浅色档只拿到 0.68——白字压在半透明的深玻璃上，
 * 后面的亮内容一透上来就糊。这里改看底色本身的相对亮度，夜皮在两种模式下都拿高不透明度。
 */
function isDeepTone(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18;
}

/**
 * 设置值 + 皮肤档 → 这一套皮肤在当下到底开不开玻璃。
 *
 * `auto` 读皮肤自己的档：`glass: "none"` 的素面皮保持关闭（`ci-*` 系列的日光/夜色都带档，
 * 只有 `lamp-day` 那类是素面）。设置里强开/强关直接覆盖皮肤判断。
 */
export function isLiquidGlassEnabled(
  setting: AppearanceLiquidGlass,
  glass: AppearanceGlass
): boolean {
  if (setting === "on") return true;
  if (setting === "off") return false;
  return glass !== "none";
}

export function liquidGlassMaterial(input: LiquidGlassInput): LiquidGlassMaterial {
  const deep = isDeepTone(input.background);
  const tone = deep ? "deep" : "light";
  const enabled = isLiquidGlassEnabled(input.setting, input.glass);
  /* 「强开」落到素面皮上时，`none` 档那组值只是关闸时的占位（blur 0 / 不透明）——
     照抄就是「设置里点了开，屏幕上什么都没变」。强开要真的给玻璃：落最轻的 subtle 档，
     底色不透明度仍由深浅色调决定。`auto` + 素面皮依旧是关的，走不到这里。 */
  const tier = GLASS_TIERS[input.glass === "none" && enabled ? "subtle" : input.glass];
  /* 浓郁档（2026-11-10）：不另立一张参数表，在皮肤档上乘一份增量——
     皮肤档决定「这层玻璃多重」，浓度档决定「整体再往上推多少」，两件事各管各的。
     blur 上限从 20 抬到 30：浓郁档就是冲着「网上那种」去的，30px 仍是少数浮层的局部模糊，
     不铺满整屏，GPU 付得起。不透明度只加 0.03/0.04——浓郁要的是「湿」，不是「实」，
     加多了就把玻璃推向磨砂板，可读性守卫那 4.5:1 也会更紧。 */
  const vivid = input.intensity === "vivid";
  const blur = vivid ? Math.min(tier.blur + 10, 30) : tier.blur;
  const saturate = vivid ? tier.saturate + 0.15 : tier.saturate;
  const alphaBoost = vivid ? (deep ? 0.03 : 0.03) : 0;
  const alpha = Math.min(deep ? tier.darkAlpha : tier.lightAlpha, 0.94) + alphaBoost;
  const specular = deep ? "rgb(255 255 255 / 0.2)" : "rgb(255 255 255 / 0.88)";

  /**
   * 玻璃的**厚度**（2026-11-10）。
   *
   * 单层模糊 + 单色边读起来是一张「磨砂贴纸」：影子在卡外，卡面本身是平的。
   * 真正的玻璃板在边缘有一道收束——顶沿接光、底沿落影、四周一圈极淡的冷光。
   * 这三笔都写进 `box-shadow` 的 inset 段，不占额外图层也不改布局。
   * 浓郁档把内缘那圈冷光加亮一倍——「网上那种」的第一眼特征就是这圈亮边。
   *
   * 2026-11-28 材质第二刀：**底沿那道线从黑影换成强调色的折射边**。
   * 原先写的是 `rgb(0 0 0 / 0.05)`——灰影压在纸上只是一条更脏的边，
   * 读不出「光穿过玻璃时在底沿被折了一次」。换成 accent 的低透明度之后，
   * 这块面的下缘带一点色相，与顶沿那道冷白高光成对，玻璃才有正反面。
   * 浓郁档仍保留 `inset 0 0 0 1px rgb(255 255 255 / 0.52)` 那圈亮边（守卫钉着它）。
   */
  const depth = vivid
    ? deep
      ? `inset 0 -1px 0 ${rgba(input.accent, 0.4)}, inset 0 0 0 1px rgb(255 255 255 / 0.1)`
      : `inset 0 -1px 0 ${rgba(input.accent, 0.26)}, inset 0 0 0 1px rgb(255 255 255 / 0.52)`
    : deep
      ? `inset 0 -1px 0 ${rgba(input.accent, 0.26)}, inset 0 0 0 1px rgb(255 255 255 / 0.05)`
      : `inset 0 -1px 0 ${rgba(input.accent, 0.18)}, inset 0 0 0 1px rgb(255 255 255 / 0.4)`;

  /**
   * 指针高光：只给**色标**（从中心到透明的三段），圆心与半径写在样式表那条规则里。
   *
   * 【为什么圆心不能写进这个值】(2026-11-10 真机撞的)
   * 这一族 token 全部落在 `:root` 上，而**自定义属性里的 `var()` 是在定义它的元素上
   * 就地求值的**：`--lg-pointer: radial-gradient(… at var(--lg-pointer-x) …)` 写在根上，
   * 根上那对指针变量是多少，它就被烤成多少（50% / 0%）。组件往卡片上写的 70% / 30%
   * 一点用没有——真机读数：变量写进去了，计算出来的 `background-image` 还是 `at 50% 0%`。
   * ⇒ 圆心必须留在**消费处**（`.composer-input-surface::after` 那条规则里），
   *   那里才是「哪个元素、哪一刻」的上下文。
   */
  const pointer = vivid
    ? deep
      ? "rgb(255 255 255 / 0.2) 0%, rgb(255 255 255 / 0.07) 42%, rgb(255 255 255 / 0) 74%"
      : "rgb(228 240 255 / 0.62) 0%, rgb(240 247 255 / 0.3) 45%, rgb(240 247 255 / 0) 78%"
    : deep
      ? "rgb(255 255 255 / 0.14) 0%, rgb(255 255 255 / 0.04) 42%, rgb(255 255 255 / 0) 72%"
      : /* 浅色档这套色标是**冷调**的，不是白色（2026-11-10 真机量出来的）：
           纸色卡面本身已经接近 `#FDFBF6`，纯白高光叠上去只差 2–3 个亮度级——
           放大 4 倍看也「什么都没有」（试过 0.9 的白）。冷色才是这里唯一看得见的对比：
           玻璃把背后的暖光折成一束偏冷的高光，正是真玻璃在暖光下的样子。 */
        "rgb(228 240 255 / 0.5) 0%, rgb(240 247 255 / 0.2) 45%, rgb(240 247 255 / 0) 76%";

  const accentGlow = rgba(input.accent, deep ? 0.34 : 0.42);

  return {
    enabled,
    fill: mixRgba(input.background, input.accent, TINT_RATIO[tone], alpha),
    /* 高光两层：一条斜向的宽光带 + 左上角一小块镜面反光。大幅位移靠 background-position，
       位移不改布局、也不触发重排——hover 时只挪光。浓郁档整层加亮：那道斜向光带要
       「看得见在流」，克制档它只负责静置时的层次。 */
    sheen: vivid
      ? deep
        ? "linear-gradient(145deg, rgb(255 255 255 / 0.22) 0%, rgb(255 255 255 / 0.08) 32%, rgb(255 255 255 / 0) 58%), radial-gradient(120% 90% at 16% -12%, rgb(255 255 255 / 0.2), transparent 62%)"
        : "linear-gradient(145deg, rgb(255 255 255 / 0.58) 0%, rgb(255 255 255 / 0.22) 30%, rgb(255 255 255 / 0) 56%), radial-gradient(120% 90% at 16% -12%, rgb(255 255 255 / 0.5), transparent 62%)"
      : deep
        ? "linear-gradient(145deg, rgb(255 255 255 / 0.16) 0%, rgb(255 255 255 / 0.05) 32%, rgb(255 255 255 / 0) 58%), radial-gradient(120% 90% at 16% -12%, rgb(255 255 255 / 0.14), transparent 62%)"
        : "linear-gradient(145deg, rgb(255 255 255 / 0.46) 0%, rgb(255 255 255 / 0.16) 30%, rgb(255 255 255 / 0) 56%), radial-gradient(120% 90% at 16% -12%, rgb(255 255 255 / 0.4), transparent 62%)",
    ring: vivid
      ? deep
        ? "rgb(255 255 255 / 0.24)"
        : "rgb(255 255 255 / 0.66)"
      : deep
        ? "rgb(255 255 255 / 0.18)"
        : "rgb(255 255 255 / 0.5)",
    specular,
    blur: `${blur}px`,
    saturate: String(saturate),
    shadow: deep
      ? `0 1px 2px rgb(0 0 0 / 0.45), 0 16px 38px -16px ${rgba(input.accent, 0.38)}, inset 0 1px 0 ${specular}, ${depth}`
      : `0 1px 3px rgb(33 39 52 / 0.1), 0 14px 34px rgb(33 39 52 / 0.15), inset 0 1px 0 ${specular}, ${depth}`,
    shadowHover: deep
      ? `0 2px 4px rgb(0 0 0 / 0.5), 0 22px 46px -16px ${rgba(input.accent, 0.48)}, inset 0 1px 0 rgb(255 255 255 / 0.24), ${depth}`
      : `0 2px 6px rgb(33 39 52 / 0.12), 0 18px 42px rgb(33 39 52 / 0.19), inset 0 1px 0 rgb(255 255 255 / 0.94), ${depth}`,
    /* 按下：远景那一档收到 8px，卡像被指尖压向桌面。近档与内高光保留——
       全收掉会变成「卡沉进背景里」，那是下沉，不是按压。 */
    shadowPress: `0 1px 2px ${
      deep ? "rgb(0 0 0 / 0.5)" : rgba(input.foreground, 0.08)
    }, 0 4px 10px -8px ${accentGlow}, inset 0 1px 0 ${specular}, ${depth}`,
    pointer,
    sheenRest: "18% 0%",
    sheenHover: "34% 8%"
  };
}

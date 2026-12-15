/**
 * EVA 四套皮肤的墨宸原生条目（2026-12-14）。
 *
 * 【为什么是八条而不是四条】墨宸广场的硬规矩是 id 必须 `*-day / -night` 成对，
 * 所以每个号机给「昼 / 夜」两版：昼版走白装甲、夜版走驾驶舱暗色。
 * 它们对应的仍是上游那四套（二号机 / 零号机 / 初号机 / 八号机），不是八套新设计。
 *
 * 【搬了什么、没搬什么】三色取自上游 client.js 的 `--u2-*` / `data-unit02-set` 分支；
 * 玻璃、表面、图案按墨宸自己的五/四/三档逐套拆开（广场不许「只换颜色」）。
 * 没搬 `client.js`、DSH DOM 选择器、intro 页面与任何美术素材——那些只在 DSH 网页里成立，
 * 且上游 NOTICE 声明 EVA 美术不是 MIT。构图概念（导轨 / 警示带）在
 * `styles/eva-skins.css` 里用纯 CSS 重画，读 `html[data-skin]`。
 *
 * 【2026-12-15：补齐签名画面】此前八条 `art: "none"`，四台机体的卡片区分度偏低。
 * 现在每台机体 × 昼夜各配一张**仓内自绘**的矢量画面（`public/skins/eva-*.svg`，
 * 由 `scripts/gen-eva-svgs.mjs` 生成）：左缘机体侧影、右缘同步率环与徽记、
 * 右缘警示带；昼夜同几何只换色温。画面不含上游线稿，许可不受影响。
 */
import type { AppearanceSkin } from "./appearanceSkins";
import { EVA_SKIN_LICENSE, EVA_SKIN_ORIGIN } from "./appearanceSkinLabels";

export const evaSkins: AppearanceSkin[] = [
  {
    id: "eva-asuka-day",
    label: "EVA · 二号机昼",
    tagline: "白装甲与红色导轨，明日香那套红橙落在干净纸面上，警示带只留在窗缘。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#B62026", background: "#FFF4EC", foreground: "#2A1114" },
    dark: { accent: "#F06A22", background: "#121315", foreground: "#F7EDE4" },
    backdrop: "ember",
    glass: "strong",
    surface: "square",
    grid: "stage",
    art: "eva-asuka-day",
    ornament: "none"
  },
  {
    id: "eva-asuka-night",
    label: "EVA · 二号机夜",
    tagline: "驾驶舱压到近黑，橙光收进侧栏与窗缘；警示带仍在，正文区保持实底。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#F06A22", background: "#1A0F10", foreground: "#F4E8DE" },
    dark: { accent: "#FF8A4D", background: "#0A0B0D", foreground: "#E8E2D7" },
    backdrop: "abyss",
    glass: "regions",
    surface: "dialogue",
    grid: "industrial",
    art: "eva-asuka-night",
    ornament: "none"
  },
  {
    id: "eva-rei-day",
    label: "EVA · 零号机昼",
    tagline: "白蓝装甲与浅蓝导轨，零号机那套冷色把纸面洗得透亮，边线仍看得清。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    /* 上游 #347FC3 / #1E4A63 量出来按钮字 4.23:1、次要文字 4.20:1；
       按同一色相压深到 #2E74B5 / #0E3346，连最暗的 muted 表面档也过 4.5:1。 */
    light: { accent: "#2E74B5", background: "#F6FBFE", foreground: "#0E3346" },
    dark: { accent: "#7FBCE6", background: "#101C27", foreground: "#EAF4FB" },
    backdrop: "aurora",
    glass: "standard",
    surface: "round-none",
    grid: "stage",
    art: "eva-rei-day",
    ornament: "none"
  },
  {
    id: "eva-rei-night",
    label: "EVA · 零号机夜",
    tagline: "深蓝驾驶舱里只留一道冷光；零号机的蓝比昼版更沉，正文仍压在实底上。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#5AA7CA", background: "#0D1C28", foreground: "#DCEEFB" },
    dark: { accent: "#8CC6EA", background: "#07131F", foreground: "#E6F2FC" },
    backdrop: "abyss",
    glass: "strong",
    surface: "plain",
    grid: "none",
    art: "eva-rei-night",
    ornament: "none"
  },
  {
    id: "eva-shinji-day",
    label: "EVA · 初号机昼",
    tagline: "紫罗兰底色压住酸绿警示带，初号机的双色只在窗缘与强调位相遇。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#6C4E9E", background: "#F5F1FB", foreground: "#221638" },
    dark: { accent: "#93DA2E", background: "#141020", foreground: "#EDE7F3" },
    backdrop: "nebula",
    glass: "subtle",
    surface: "dialogue",
    grid: "stage",
    art: "eva-shinji-day",
    ornament: "none"
  },
  {
    id: "eva-shinji-night",
    label: "EVA · 初号机夜",
    tagline: "紫黑驾驶舱配黄绿导轨，夜版把酸绿收成一条细线，不进阅读区。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#93DA2E", background: "#110C1A", foreground: "#EDE7F3" },
    dark: { accent: "#BCE455", background: "#0B0A10", foreground: "#E7E0F0" },
    backdrop: "midnight",
    glass: "regions",
    surface: "square",
    grid: "none",
    art: "eva-shinji-night",
    ornament: "none"
  },
  {
    id: "eva-mari-day",
    label: "EVA · 八号机昼",
    tagline: "品红装甲配薄荷绿警示带，八号机的两色在浅底上各自留一道细边。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#E24A8C", background: "#FDF1F7", foreground: "#3A1028" },
    dark: { accent: "#F0629E", background: "#1B0F1B", foreground: "#FBEFF6" },
    backdrop: "ember",
    glass: "none",
    surface: "square",
    grid: "stage",
    art: "eva-mari-day",
    ornament: "none"
  },
  {
    id: "eva-mari-night",
    label: "EVA · 八号机夜",
    tagline: "暗梅色驾驶舱里品红退到窗缘，薄荷绿只做强调；正文依旧落在实底。",
    origin: EVA_SKIN_ORIGIN,
    license: EVA_SKIN_LICENSE,
    light: { accent: "#5FE08F", background: "#160B14", foreground: "#FBEFF6" },
    dark: { accent: "#6FE39B", background: "#120A10", foreground: "#F3E2EE" },
    backdrop: "abyss",
    glass: "standard",
    surface: "round-none",
    grid: "industrial",
    art: "eva-mari-night",
    ornament: "none"
  }
];

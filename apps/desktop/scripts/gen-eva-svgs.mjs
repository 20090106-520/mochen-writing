/*
 * EVA 四台机体 × 昼夜 的签名画面生成器（2026-12-15）。
 *
 * 【产出】apps/desktop/src/renderer/public/skins/eva-<机体>-<day|night>.svg
 * 8 张（1536×1024，3:2），给 `appearanceEvaSkins.ts` 的 8 条皮肤当整窗画面层。
 *
 * 【为什么是仓内自绘矢量】
 * 上游 `Iris-change/dsh-eva-skins` 的 NOTICE 把 EVA 美术排除在 MIT 之外，
 * 不能搬它的线稿 / intro 页面。这里只沿用墨宸 EVA 皮肤自己的四个配色族
 * （红橙二号机 / 蓝白零号机 / 紫绿初号机 / 品红薄荷八号机），用几何色块
 * 画「机体侧影 + 同步率环 + 警示带」的原创构图——不描摹任何具体版权立绘。
 * 沿用波2a 的矢量先例（ImageGen 不可用时的仓内自绘路线）。
 *
 * 【构图硬规则（规格单 §2）】
 * - 中间 x ∈ [430, 1150] 保持低信息量（只留极淡的六边形网格与一条地平线）；
 * - 主体只放左右两缘：左缘机体侧影，右缘同步率环；
 * - 上下各 12% 不放关键元素（只留金属导轨）；
 * - 昼夜同构图，只换调色板与光源强度；
 * - 无可读文字 / logo / 假界面，无 <image>、无远程引用。
 *
 * 【怎么跑】node apps/desktop/scripts/gen-eva-svgs.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "renderer",
  "public",
  "skins"
);

const W = 1536;
const H = 1024;

/** 四台机体 × 昼/夜。几何一字不动，只有这些色值变。 */
const PALETTES = {
  asuka: {
    day: {
      bgA: "#fbeee4",
      bgB: "#f2d4c2",
      bgC: "#e7b9a4",
      armor: "#cf2b2b",
      armorLight: "#ffe9dd",
      armorDark: "#7c1319",
      trim: "#f06a22",
      accent: "#d8282e",
      glow: "#ffb06b",
      ink: "#3a0d10",
      line: "#b53a2a",
      luma: "day"
    },
    night: {
      bgA: "#0a0a0e",
      bgB: "#1a0d0d",
      bgC: "#2a0f0c",
      armor: "#c9252b",
      armorLight: "#ffd2b8",
      armorDark: "#49090f",
      trim: "#ff7a33",
      accent: "#ff5a3c",
      glow: "#ff9438",
      ink: "#0b0406",
      line: "#ff6a3c",
      luma: "night"
    }
  },
  rei: {
    day: {
      bgA: "#f1f8fd",
      bgB: "#d6e9f5",
      bgC: "#b8d7ea",
      armor: "#2e74b5",
      armorLight: "#eaf5fc",
      armorDark: "#0e3346",
      trim: "#5aa7ca",
      accent: "#2e74b5",
      glow: "#8fd8ff",
      ink: "#0c2333",
      line: "#3f88bd",
      luma: "day"
    },
    night: {
      bgA: "#05101a",
      bgB: "#0a1f33",
      bgC: "#0c2c47",
      armor: "#3f8fc9",
      armorLight: "#cfeaff",
      armorDark: "#071e30",
      trim: "#8cc6ea",
      accent: "#6eb8e8",
      glow: "#7fd4ff",
      ink: "#030b12",
      line: "#7fc4f0",
      luma: "night"
    }
  },
  shinji: {
    day: {
      bgA: "#f2ecfa",
      bgB: "#dccdea",
      bgC: "#c5b1dc",
      armor: "#6c4e9e",
      armorLight: "#ede2f8",
      armorDark: "#2c1846",
      trim: "#7c5ab8",
      accent: "#6c4e9e",
      glow: "#b8f24a",
      ink: "#1d1230",
      line: "#7d5fb5",
      luma: "day"
    },
    night: {
      bgA: "#08060e",
      bgB: "#140e22",
      bgC: "#1d1233",
      armor: "#7353ac",
      armorLight: "#d9c7f2",
      armorDark: "#180c2b",
      trim: "#93da2e",
      accent: "#93da2e",
      glow: "#c4ff5c",
      ink: "#070512",
      line: "#9b6fe0",
      luma: "night"
    }
  },
  mari: {
    day: {
      bgA: "#fdeff7",
      bgB: "#f6d6e6",
      bgC: "#efbcd5",
      armor: "#e24a8c",
      armorLight: "#fff0f7",
      armorDark: "#6a1b3f",
      trim: "#5fe08f",
      accent: "#e24a8c",
      glow: "#9bffc0",
      ink: "#3a0d23",
      line: "#e25d97",
      luma: "day"
    },
    night: {
      bgA: "#0a060c",
      bgB: "#1b0a17",
      bgC: "#2a0d22",
      armor: "#d94587",
      armorLight: "#ffd3e6",
      armorDark: "#480e2c",
      trim: "#6fe39b",
      accent: "#f0629e",
      glow: "#8bffbe",
      ink: "#090308",
      line: "#ff6fae",
      luma: "night"
    }
  }
};

/** 每台机体的几何差异：眼睛形状数、头冠样式、右缘徽记。 */
const UNITS = {
  asuka: {
    name: "二号机",
    emblem: "four-petal",
    buildHead: headAsuka,
    buildEmblem: emblemFourPetal,
    pips: 4
  },
  rei: {
    name: "零号机",
    emblem: "iris",
    buildHead: headRei,
    buildEmblem: emblemIris,
    pips: 1
  },
  shinji: {
    name: "初号机",
    emblem: "spear",
    buildHead: headShinji,
    buildEmblem: emblemSpear,
    pips: 1
  },
  mari: {
    name: "八号机",
    emblem: "orbit",
    buildHead: headMari,
    buildEmblem: emblemOrbit,
    pips: 2
  }
};

function defs(p) {
  const glowBoost = p.luma === "night" ? 1 : 0.55;
  return `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.bgA}"/>
      <stop offset="0.52" stop-color="${p.bgB}"/>
      <stop offset="1" stop-color="${p.bgC}"/>
    </linearGradient>
    <radialGradient id="aura" cx="0.16" cy="0.54" r="0.62">
      <stop offset="0" stop-color="${p.accent}" stop-opacity="${0.42 * glowBoost}"/>
      <stop offset="0.55" stop-color="${p.accent}" stop-opacity="${0.12 * glowBoost}"/>
      <stop offset="1" stop-color="${p.accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="auraR" cx="0.84" cy="0.5" r="0.42">
      <stop offset="0" stop-color="${p.trim}" stop-opacity="${0.34 * glowBoost}"/>
      <stop offset="1" stop-color="${p.trim}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rail" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${p.ink}" stop-opacity="0.86"/>
      <stop offset="1" stop-color="${p.ink}" stop-opacity="0.18"/>
    </linearGradient>
    <linearGradient id="armor" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.armorLight}"/>
      <stop offset="0.42" stop-color="${p.armor}"/>
      <stop offset="1" stop-color="${p.armorDark}"/>
    </linearGradient>
    <linearGradient id="armorDark" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.armor}"/>
      <stop offset="1" stop-color="${p.ink}"/>
    </linearGradient>
    <linearGradient id="hazard" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.trim}"/>
      <stop offset="1" stop-color="${p.armor}"/>
    </linearGradient>
    <pattern id="hex" width="56" height="96" patternUnits="userSpaceOnUse">
      <path d="M28 0 L56 16 L56 48 L28 64 L0 48 L0 16 Z M28 64 L28 96" fill="none" stroke="${p.line}" stroke-width="1" stroke-opacity="0.16"/>
    </pattern>
    <pattern id="hazardStripes" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="26" height="26" fill="none"/>
      <rect width="11" height="26" fill="${p.trim}" fill-opacity="0.55"/>
    </pattern>
    <filter id="softGlow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="16"/>
    </filter>
    <filter id="tinyGlow" x="-80%" y="-80%" width="260%" height="260%">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
    <linearGradient id="fadeBottom" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${p.ink}" stop-opacity="0"/>
      <stop offset="1" stop-color="${p.ink}" stop-opacity="0.55"/>
    </linearGradient>
    <linearGradient id="quiet" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${p.bgB}" stop-opacity="0"/>
      <stop offset="0.18" stop-color="${p.bgB}" stop-opacity="0.38"/>
      <stop offset="0.82" stop-color="${p.bgB}" stop-opacity="0.38"/>
      <stop offset="1" stop-color="${p.bgB}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75">
      <stop offset="0.55" stop-color="${p.ink}" stop-opacity="0"/>
      <stop offset="1" stop-color="${p.ink}" stop-opacity="${p.luma === "night" ? 0.72 : 0.3}"/>
    </radialGradient>
  </defs>`;
}

/* ── 左缘：机体侧影（朝右）。局部坐标原点在头顶左上，约 470×560，画布放置 (70, 250)。
   四台共用一套角面装甲骨架，由各自的 `head*` 换掉头冠、眼型与配色面积。 */

function shellBase(p, eyeLayer) {
  return `
    <!-- 后脑 / 颈 / 肩甲 -->
    <path d="M52 214 L96 128 L186 84 L292 78 L356 118 L392 178 L404 252 L370 318 L282 342 L150 332 L78 282 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M112 140 L196 100 L286 96 L342 126 L356 154 L252 136 L150 170 Z" fill="${p.armorLight}" fill-opacity="0.72"/>
    <path d="M70 286 L160 322 L286 336 L368 310 L356 372 L288 412 L176 404 L86 356 Z" fill="url(#armorDark)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M186 350 L302 360 L338 458 L322 560 L212 566 L168 468 Z" fill="url(#armorDark)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M40 472 L220 546 L356 522 L498 452 L566 512 L586 604 L462 648 L120 672 L-10 610 L4 520 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M60 500 L230 566 L356 548 L466 492 L520 520 L438 588 L240 606 L72 558 Z" fill="${p.armorLight}" fill-opacity="0.38"/>
    <path d="M332 522 L466 470 L536 512 L438 594 L350 566 Z" fill="${p.armorDark}" fill-opacity="0.8"/>
    <!-- 面部装甲 -->
    <path d="M286 214 L414 230 L474 286 L456 342 L374 360 L292 342 L262 276 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M310 320 L408 332 L438 376 L388 414 L312 396 L284 352 Z" fill="${p.armorLight}" fill-opacity="0.5" stroke="${p.ink}" stroke-width="2.5"/>
    <path d="M394 238 L470 288 L456 340 L420 332 L434 290 L372 256 Z" fill="${p.armorLight}" fill-opacity="0.78"/>
    <!-- 散热槽 -->
    <g stroke="${p.ink}" stroke-width="3" stroke-linecap="round" opacity="0.72">
      <path d="M206 386 L278 396"/><path d="M196 408 L270 418"/><path d="M190 430 L264 440"/>
    </g>
    <!-- 装甲缝线 -->
    <g stroke="${p.ink}" stroke-width="2" stroke-opacity="0.45" fill="none">
      <path d="M150 170 L160 322"/><path d="M286 96 L282 342"/><path d="M356 154 L354 310"/>
      <path d="M110 560 L122 664"/><path d="M392 530 L420 640"/>
    </g>
    ${eyeLayer}`;
}

function headAsuka(p) {
  const eyes = `
    <g>
      <path d="M300 252 L418 238 L444 256 L350 272 Z" fill="${p.glow}" opacity="0.55" filter="url(#softGlow)"/>
      <g fill="${p.glow}" stroke="${p.ink}" stroke-width="1.6">
        <path d="M304 252 L414 238 L438 252 L334 266 Z"/>
        <path d="M312 276 L424 262 L446 276 L344 290 Z"/>
        <path d="M324 300 L430 288 L448 302 L354 314 Z"/>
        <path d="M340 324 L430 314 L444 326 L364 338 Z"/>
      </g>
      <g stroke="${p.ink}" stroke-width="2" opacity="0.8">
        <path d="M300 252 L438 252"/><path d="M312 276 L446 276"/><path d="M324 300 L448 302"/><path d="M340 324 L444 326"/>
      </g>
    </g>
    <!-- 二号机双角 -->
    <path d="M252 86 L330 118 L448 30 L416 116 L344 154 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M166 100 L236 140 L310 66 L272 142 L212 170 Z" fill="url(#armorDark)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M352 120 L448 30 L416 116 Z" fill="${p.armorLight}" fill-opacity="0.5"/>`;
  return shellBase(p, eyes);
}

function headRei(p) {
  const eyes = `
    <g>
      <ellipse cx="372" cy="274" rx="58" ry="44" fill="${p.glow}" opacity="0.5" filter="url(#softGlow)"/>
      <path d="M306 272 L358 246 L416 258 L438 282 L392 304 L330 298 Z" fill="${p.glow}" stroke="${p.ink}" stroke-width="2.4"/>
      <circle cx="374" cy="274" r="20" fill="${p.armorLight}" stroke="${p.ink}" stroke-width="2.4"/>
      <circle cx="374" cy="274" r="9" fill="${p.accent}"/>
      <path d="M306 272 L358 246 L416 258" fill="none" stroke="${p.ink}" stroke-width="2.2" opacity="0.8"/>
    </g>
    <!-- 零号机短冠 + 额部传感器 -->
    <path d="M236 86 L318 104 L352 58 L344 116 L272 132 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M150 116 L228 146 L250 108 L240 158 L178 170 Z" fill="url(#armorDark)" stroke="${p.ink}" stroke-width="3"/>
    <rect x="398" y="196" width="16" height="26" rx="4" fill="${p.glow}" stroke="${p.ink}" stroke-width="2"/>`;
  return shellBase(p, eyes);
}

function headShinji(p) {
  const eyes = `
    <g>
      <path d="M308 258 L392 242 L418 258 L330 278 Z" fill="${p.glow}" opacity="0.55" filter="url(#softGlow)"/>
      <g fill="${p.glow}" stroke="${p.ink}" stroke-width="2">
        <path d="M306 258 L392 242 L420 260 L336 278 Z"/>
        <path d="M322 286 L406 270 L428 288 L344 304 Z"/>
      </g>
      <path d="M316 264 L412 260" stroke="${p.ink}" stroke-width="2" opacity="0.7"/>
    </g>
    <!-- 初号机单长角 -->
    <path d="M246 96 L322 108 L486 -22 L430 122 L330 152 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M322 108 L486 -22 L440 108 Z" fill="${p.armorLight}" fill-opacity="0.55"/>
    <path d="M138 128 L220 154 L238 116 L228 170 L166 182 Z" fill="url(#armorDark)" stroke="${p.ink}" stroke-width="3"/>`;
  return shellBase(p, eyes);
}

function headMari(p) {
  const eyes = `
    <g>
      <path d="M306 246 L428 232 L448 248 L334 262 Z" fill="${p.glow}" opacity="0.55" filter="url(#softGlow)"/>
      <g fill="${p.glow}" stroke="${p.ink}" stroke-width="2">
        <path d="M310 246 L420 233 L442 246 L340 258 Z"/>
        <path d="M314 266 L424 253 L444 266 L344 278 Z"/>
        <path d="M322 286 L428 273 L446 286 L352 298 Z"/>
        <path d="M334 306 L432 294 L446 306 L364 318 Z"/>
      </g>
      <circle cx="446" cy="250" r="7" fill="${p.trim}" stroke="${p.ink}" stroke-width="1.6"/>
    </g>
    <!-- 八号机细长冠 + 双叉额饰 -->
    <path d="M238 88 L316 106 L424 20 L368 128 L306 146 Z" fill="url(#armor)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M160 112 L240 146 L274 92 L248 160 L188 174 Z" fill="url(#armorDark)" stroke="${p.ink}" stroke-width="3"/>
    <path d="M316 106 L424 20 L368 128 Z" fill="${p.armorLight}" fill-opacity="0.45"/>
    <circle cx="268" cy="164" r="9" fill="${p.trim}" stroke="${p.ink}" stroke-width="2"/>`;
  return shellBase(p, eyes);
}

/* ── 右缘：同步率环 + 机体徽记。几何中心固定 (1300, 520)，半径 210 以内。 */

function ringFrame(p, inner) {
  return `
    <g transform="translate(1300 520)">
      <circle r="230" fill="none" stroke="${p.line}" stroke-width="1.5" stroke-opacity="0.5"/>
      <circle r="212" fill="none" stroke="${p.accent}" stroke-width="2" stroke-opacity="0.55" stroke-dasharray="14 10"/>
      <circle r="196" fill="none" stroke="${p.trim}" stroke-width="1.5" stroke-opacity="0.55"/>
      <g opacity="0.9">
        ${inner}
      </g>
      <circle r="156" fill="none" stroke="${p.accent}" stroke-width="1.2" stroke-opacity="0.35" stroke-dasharray="3 7"/>
    </g>`;
}

function emblemFourPetal(p) {
  const petal = (angle) => {
    return `<g transform="rotate(${angle})">
      <path d="M0 -18 L44 -74 L96 -64 L34 4 Z" fill="${p.accent}" fill-opacity="0.9" stroke="${p.ink}" stroke-width="2"/>
      <path d="M74 -58 L96 -64 L88 -44 Z" fill="${p.glow}"/>
    </g>`;
  };
  const inner = `
    ${[0, 90, 180, 270].map(petal).join("")}
    <circle r="30" fill="${p.glow}" opacity="0.7" filter="url(#softGlow)"/>
    <circle r="14" fill="${p.glow}" stroke="${p.ink}" stroke-width="2.4"/>
    <path d="M-120 0 L-70 0 M70 0 L120 0 M0 -120 L0 -72 M0 72 L0 120" stroke="${p.ink}" stroke-width="2" stroke-opacity="0.6"/>`;
  return ringFrame(p, inner);
}

function emblemIris(p) {
  const inner = `
    <circle r="112" fill="${p.glow}" opacity="0.35" filter="url(#softGlow)"/>
    <g stroke="${p.armor}" stroke-width="2" stroke-opacity="0.9">
      <circle r="104" fill="none"/><circle r="78" fill="none"/><circle r="52" fill="none"/>
    </g>
    <g stroke="${p.accent}" stroke-width="12" stroke-linecap="round" opacity="0.9">
      <path d="M-104 0 A104 104 0 0 1 0 -104"/>
      <path d="M104 0 A104 104 0 0 1 0 104"/>
    </g>
    <circle r="26" fill="${p.glow}" stroke="${p.ink}" stroke-width="2.6"/>
    <circle r="9" fill="${p.ink}" opacity="0.85"/>
    <g fill="${p.armorLight}" stroke="${p.ink}" stroke-width="1.8" opacity="0.9">
      <path d="M0 -168 L18 -128 L-18 -128 Z"/>
      <path d="M0 168 L18 128 L-18 128 Z"/>
      <path d="M-168 0 L-128 -18 L-128 18 Z"/>
      <path d="M168 0 L128 -18 L128 18 Z"/>
    </g>`;
  return ringFrame(p, inner);
}

function emblemSpear(p) {
  const inner = `
    <polygon points="0,-176 34,-128 34,140 0,178 -34,140 -34,-128" fill="none" stroke="${p.accent}" stroke-width="3"/>
    <path d="M0 -176 L0 178" stroke="${p.ink}" stroke-width="5" stroke-opacity="0.7"/>
    <rect x="-12" y="-124" width="24" height="212" fill="${p.glow}" opacity="0.45" filter="url(#softGlow)"/>
    <rect x="-8" y="-118" width="16" height="198" fill="${p.glow}" stroke="${p.ink}" stroke-width="2.2"/>
    <g stroke="${p.accent}" stroke-width="3" stroke-linecap="round">
      <path d="M-64 -100 L-34 -70"/><path d="M-70 -46 L-34 -16"/><path d="M-70 8 L-34 38"/><path d="M-64 62 L-34 92"/>
      <path d="M64 -100 L34 -70"/><path d="M70 -46 L34 -16"/><path d="M70 8 L34 38"/><path d="M64 62 L34 92"/>
    </g>
    <g fill="${p.armorLight}" stroke="${p.ink}" stroke-width="2" opacity="0.92">
      <path d="M0 -160 L14 -132 L0 -112 L-14 -132 Z"/>
      <path d="M0 160 L14 132 L0 112 L-14 132 Z"/>
    </g>`;
  return ringFrame(p, inner);
}

function emblemOrbit(p) {
  const inner = `
    <g fill="none" stroke-linecap="round">
      <ellipse rx="146" ry="98" transform="rotate(28)" stroke="${p.accent}" stroke-width="9" stroke-opacity="0.9"/>
      <ellipse rx="146" ry="98" transform="rotate(-28)" stroke="${p.trim}" stroke-width="9" stroke-opacity="0.9"/>
      <ellipse rx="146" ry="98" transform="rotate(28)" stroke="${p.armorLight}" stroke-width="2" stroke-opacity="0.8"/>
      <ellipse rx="146" ry="98" transform="rotate(-28)" stroke="${p.armorLight}" stroke-width="2" stroke-opacity="0.8"/>
    </g>
    <circle r="60" fill="${p.glow}" opacity="0.4" filter="url(#softGlow)"/>
    <circle r="24" fill="${p.glow}" stroke="${p.ink}" stroke-width="2.4"/>
    <g fill="${p.armorLight}" stroke="${p.ink}" stroke-width="2">
      <circle cx="126" cy="-52" r="9"/><circle cx="-126" cy="52" r="9"/>
    </g>
    <g fill="${p.trim}">
      <circle cx="-118" cy="-74" r="5"/><circle cx="118" cy="74" r="5"/>
      <circle cx="152" cy="24" r="4"/><circle cx="-152" cy="-24" r="4"/>
    </g>`;
  return ringFrame(p, inner);
}

function svgFor(unitKey, mode) {
  const unit = UNITS[unitKey];
  const p = PALETTES[unitKey][mode];
  const night = p.luma === "night";

  // 右缘警示带：只在最右 120px 竖条与底边一条，避开中间阅读区。
  const hazard = `
    <g opacity="${night ? 0.5 : 0.36}">
      <rect x="1428" y="0" width="108" height="1024" fill="url(#hazardStripes)"/>
      <rect x="1414" y="0" width="6" height="1024" fill="${p.ink}"/>
      <rect x="0" y="954" width="1536" height="70" fill="url(#hazardStripes)" opacity="0.3"/>
    </g>`;

  // 顶部/底部金属导轨
  const rails = `
    <rect x="0" y="0" width="1536" height="40" fill="url(#rail)" opacity="0.72"/>
    <rect x="0" y="40" width="1536" height="2" fill="${p.trim}" opacity="0.7"/>
    <rect x="0" y="982" width="1536" height="42" fill="url(#rail)" opacity="0.72"/>
    <rect x="0" y="980" width="1536" height="2" fill="${p.trim}" opacity="0.7"/>`;

  // 左缘编号哔标（不是文字，只是长短不一的刻度）
  const pips = Array.from({ length: unit.pips }, (_, i) => {
    const y = 900 - i * 14;
    return `<rect x="${58 - i * 6}" y="${y}" width="${52 + i * 12}" height="6" rx="3" fill="${p.trim}" opacity="${0.75 - i * 0.12}"/>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <!-- 墨宸原创自绘：EVA ${unit.name} · ${mode === "day" ? "昼" : "夜"}（2026-12-15）
       由 apps/desktop/scripts/gen-eva-svgs.mjs 生成；几何为原创抽象机体侧影与同步率环，
       不含任何上游版权线稿、可读文字、logo 或远程引用。 -->
  ${defs(p)}
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#aura)"/>
  <rect width="${W}" height="${H}" fill="url(#auraR)"/>
  <!-- 中段：极淡六边形网格 + 地平线，保持低信息量 -->
  <rect x="410" y="120" width="760" height="784" fill="url(#hex)" opacity="${night ? 0.55 : 0.5}"/>
  <path d="M430 724 L1150 724" stroke="${p.line}" stroke-width="1.4" stroke-opacity="0.38"/>
  <path d="M430 724 L1150 724" stroke="${p.glow}" stroke-width="8" stroke-opacity="0.1" filter="url(#softGlow)"/>
  <rect x="430" y="0" width="720" height="1024" fill="url(#quiet)"/>
  ${hazard}
  <!-- 右缘：同步率环与机体徽记 -->
  ${unit.buildEmblem(p)}
  <!-- 左缘：机体侧影 -->
  <g transform="translate(64 268)">
    <ellipse cx="240" cy="400" rx="300" ry="260" fill="${p.accent}" opacity="${night ? 0.28 : 0.2}" filter="url(#softGlow)"/>
    ${unit.buildHead(p)}
  </g>
  ${pips}
  <!-- 浮尘 -->
  <g fill="${p.glow}" opacity="${night ? 0.75 : 0.55}">
    <circle cx="512" cy="318" r="3"/><circle cx="606" cy="512" r="2"/><circle cx="700" cy="248" r="2.5"/>
    <circle cx="842" cy="612" r="2"/><circle cx="948" cy="356" r="3"/><circle cx="1032" cy="470" r="2"/>
    <circle cx="586" cy="742" r="2"/><circle cx="1098" cy="286" r="2.5"/><circle cx="1142" cy="668" r="2"/>
  </g>
  ${rails}
  <rect width="${W}" height="${H}" fill="url(#fadeBottom)" opacity="0.55"/>
  <rect width="${W}" height="${H}" fill="url(#vignette)"/>
</svg>
`;
}

const written = [];
for (const unitKey of Object.keys(UNITS)) {
  for (const mode of ["day", "night"]) {
    const name = `eva-${unitKey}-${mode}.svg`;
    const svg = svgFor(unitKey, mode);
    fs.writeFileSync(path.join(outDir, name), svg, "utf8");
    written.push(`${name} ${(Buffer.byteLength(svg) / 1024).toFixed(1)}KB`);
  }
}
console.log(written.join("\n"));

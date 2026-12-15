/**
 * 开机启动层的接线守卫（2026-12-14）。
 *
 * 这一层只做三件事：盖住首帧、按时间推进、播完记账卸载。它**必须**满足：
 *  - 挂在根组件最后（否则被某一枚浮层压住，用户看到半截界面）；
 *  - 两条退路都在（Esc/跳过 与 自动播完）都真的记账，否则重载会再播一次；
 *  - 只用墨宸自己的东西：不引 DSH 路由、不读第三方音频文件。
 *
 * 版式本身不在这里断言（那是截图与真机的事）；这里钉的是「接错一根线就红」。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const APP = readFileSync(`${SRC}App.vue`, "utf8");
const COMPONENT = readFileSync(`${SRC}components/BootSplash.vue`, "utf8");
const CSS = readFileSync(`${SRC}styles/boot-splash.css`, "utf8");

describe("开机启动层 · 接线", () => {
  it("挂在根组件，且排在命令面板之后（DOM 末位 + --z-boot 双保险）", () => {
    expect(APP).toContain('import BootSplash from "./components/BootSplash.vue"');
    const mountAt = APP.indexOf("<BootSplash />");
    expect(mountAt, "根组件里找不到 <BootSplash />").toBeGreaterThan(-1);
    expect(mountAt, "开机层挂在了命令面板之前").toBeGreaterThan(
      APP.indexOf("<CommandPalette v-if")
    );
  });

  it("首帧就有结论：播不播在 setup 里算，不等 onMounted", () => {
    expect(COMPONENT).toContain("bootShouldPlay(storage, reducedMotion, policy, prefStorage)");
    expect(COMPONENT).toMatch(/const phase = ref<Phase>\(/);
    expect(COMPONENT).toMatch(/onMounted\(\(\) => \{\s*if \(phase\.value === "done"\) return;/);
  });

  it("两条退路都记账：自动播完与跳过各调一次 markBootPlayed", () => {
    // 2026-12-14：第二个实参是长期偏好存储——`daily` 策略的日账记在那里，两处都得带上。
    const hits = COMPONENT.match(/markBootPlayed\(storage, prefStorage\)/g) ?? [];
    expect(hits.length, "自动播完 / 跳过 必须各记一次，少一处就会重播").toBe(2);
  });

  it("Esc 跳过、Enter / 空格 推进，且卸载时撤掉监听与定时器", () => {
    expect(COMPONENT).toContain('event.key === "Escape"');
    expect(COMPONENT).toContain('event.key === "Enter"');
    expect(COMPONENT).toContain('window.removeEventListener("keydown", onKeydown)');
    expect(COMPONENT).toContain("clearTimer()");
  });

  it("不依赖 DSH：没有 /dsh-startup 路由、没有插件包名、没有音频文件", () => {
    // 注释里会写「版式照 dsh-startup-screen」，那不是依赖；判的是真代码与真样式。
    const code = [COMPONENT, CSS.replace(/\/\*[\s\S]*?\*\//g, "")];
    for (const source of code) {
      expect(source).not.toContain("/dsh-startup");
      expect(source).not.toContain("dsh-startup-screen");
      expect(source).not.toMatch(/\.(mp3|wav|ogg)\b/);
    }
  });

  /**
   * SFX 开关（2026-12-14 补）：它原先是 `soundOn = !soundOn`，只翻内存里的 ref——
   * 用户按了 OFF，下次开机照响，那枚按钮等于假的。修法是把偏好落进**长期**存储，
   * 且与「这次会话播过了」分住两个 storage：会话账重载就该重来，偏好不好跟着重来。
   */
  it("SFX 开关落进长期偏好，且与会话账分住两个 storage", () => {
    expect(COMPONENT).toContain("bootSoundEnabled(prefStorage)");
    expect(COMPONENT).toContain("setBootSoundEnabled(prefStorage, soundOn.value)");
    expect(COMPONENT).toMatch(/@click\.stop="toggleSound"/);
    expect(COMPONENT).not.toContain("soundOn = !soundOn");
    // 会话账自己拿 sessionStorage；长期偏好只走 utils 那一个入口，组件不自己开 localStorage
    //（音效与播放策略两处偏好共用它，各写一份就会漂）。
    expect(COMPONENT).toContain("window.sessionStorage");
    expect(COMPONENT).toContain("bootPreferenceStorage()");
    expect(COMPONENT).not.toContain("window.localStorage");
  });

  /* 播放策略（2026-12-14 补）：每开一次 / 每天第一次 / 不播。
     这一格必须真的读到偏好再算——只在模板里藏一枚按钮而判据还写死「会话内一次」，
     三档就是三句空话。 */
  it("播放策略真的进了判据，不是模板里的装饰", () => {
    expect(COMPONENT).toContain("bootPolicy(prefStorage)");
    expect(COMPONENT).toContain("bootPreferenceStorage()");
    expect(COMPONENT).toContain("bootShouldPlay(storage, reducedMotion, policy, prefStorage)");
  });
});

describe("开机启动层 · 样式", () => {
  it("层级走 --z-boot，不写裸数字", () => {
    expect(CSS).toContain("z-index: var(--z-boot)");
    expect(CSS).not.toMatch(/z-index:\s*-?\d/);
  });

  it("四幕都有落点：黑幕是基态，洗白 / 正片 / 揭幕各有自己的 data-phase 规则", () => {
    expect(COMPONENT).toContain(':data-phase="phase"');
    for (const phase of ["wash", "steps", "reveal"]) {
      expect(CSS, `缺少 data-phase="${phase}" 的规则`).toContain(`[data-phase="${phase}"]`);
    }
  });

  it("自己的纸与墨是字面量，不偷主题色（换皮肤不能把这层染成别的颜色）", () => {
    expect(CSS).not.toMatch(/var\(--(?!z-boot)/);
  });
});

/**
 * 主题化（2026-12-15）：三套可选主题（档案授权 / 550C 终端 / 宣纸手稿）。
 *
 * 要钉三件事：主题真的被读进来并挂到根上（否则 CSS 永远只走默认档）、
 * 六步文案与提示音都从主题定义取（组件里不留第二份 BOOT_STEPS）、
 * 两套新主题的样式覆盖都在。
 */
describe("开机启动层 · 主题（2026-12-15）", () => {
  it("组件按偏好取主题定义，把主题 id 挂到根上，六步从主题读", () => {
    expect(COMPONENT).toContain('from "../utils/boot-themes"');
    expect(COMPONENT).toContain("bootThemeDef(bootTheme(prefStorage))");
    expect(COMPONENT).toContain(':data-boot-theme="theme.id"');
    expect(COMPONENT).not.toContain("BOOT_STEPS");
    expect(COMPONENT).toContain("theme.steps");
  });

  it("提示音也跟着主题走：波形与频率不写死在组件里", () => {
    expect(COMPONENT).toContain("theme.tone.type");
    expect(COMPONENT).toContain("theme.tone.high");
    expect(COMPONENT).toContain("theme.tone.low");
    expect(COMPONENT).not.toContain('osc.type = "sine"');
  });

  it("两套新主题的样式覆盖都在，且仍不偷主题 token", () => {
    for (const theme of ["terminal", "manuscript"]) {
      expect(CSS, `缺少 ${theme} 主题的样式`).toContain(`.boot-splash[data-boot-theme="${theme}"]`);
    }
    expect(CSS).toContain('.boot-splash[data-boot-theme="terminal"] .boot-dossier');
    expect(CSS).toContain('.boot-splash[data-boot-theme="manuscript"] .boot-dossier');
    expect(CSS).toContain('.boot-splash[data-boot-theme="manuscript"] .boot-glass');
    expect(CSS).not.toMatch(/var\(--(?!z-boot)/);
  });
});

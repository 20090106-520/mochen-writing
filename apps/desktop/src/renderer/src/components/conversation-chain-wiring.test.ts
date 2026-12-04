/**
 * 对话链（人机气泡链）与输入卡装饰的守卫（2026-10-17）。
 *
 * 用户原话：「对话框的装饰感觉不太行，还是缺少一些东西可以参考手机软件那种人机链对话框，
 * 反正就是要好看。你也可以直接使用开源的项目那种类型的组件，免费的组件使对话框更美观更好看」。
 *
 * **为什么这一类只能靠读源文件钉**：本仓零 jsdom / @vue/test-utils（见 `utils/vue-source-reader.ts`
 * 抬头那段），「自己的话在右、助手的话在左且带一枚头像」没有任何运行时可断言的落点——
 * 它是**两条 CSS 规则加一个模板元素**的静态关系，跑起来也只是一堆字符串。
 *
 * 取向也写在这里，免得下一个人以为「用户授权用开源组件」等于可以随手引库：
 * 本仓的输入卡与消息链是**同源结构 + 一套 token**（见 `ATTRIBUTION.md`），
 * 引 Naive UI / Element Plus 这类组件库会连带第二套 token 与第二份样式实现，
 * 与铁律「同一件事不留第二份实现」正面冲突，bundle 也白白胖一圈（现约 3.3MB）。
 * ⇒ 这一刀**借的是模式，不是依赖**：照着聊天链的骨架自己写这几条规则，零新依赖、零新色值。
 *
 * ⚠️ 改阈值/改断言之前先真机看一眼：气泡的观感是**目检项**，自动化只能钉住「这两条规则还在」，
 * 钉不住「好不好看」——这正是用户这一条反馈的原话（「感觉不太行」）。
 */
import { describe, expect, it } from "vitest";
import {
  countNeedle,
  ruleBlock,
  scriptSource,
  strippedStyleSource,
  styleSource,
  templateSource
} from "../utils/vue-source-reader";

const CARD = styleSource("agent-pane.css");

/** 色值字面量（十六进制 / rgb / rgba）——新规则一个都不许写，全走 token 与 color-mix。 */
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;

/** 阴影层数：`var(--shadow-color)` 在一段 box-shadow 里出现的次数。 */
function shadowLayers(block: string): number {
  return (block.match(/var\(--shadow-color\)/g) ?? []).length;
}

describe("对话链 · 文档流与单边气泡（2026-12-02 界面基准）", () => {
  it("对话流里没有任何头像：助手字标与用户圆标都不在模板里", () => {
    const tpl = templateSource("components/AgentTimeline.vue");
    expect(countNeedle('class="message-avatar"', tpl), "助手头像还在").toBe(0);
    expect(countNeedle('class="user-tag"', tpl), "用户头像还在").toBe(0);
    const script = scriptSource("components/AgentTimeline.vue");
    expect(script, "头像资产仍被引用").not.toContain("user-avatar.png");
  });

  it("自己的话靠右、助手正文靠左：位置承担「谁在说话」", () => {
    expect(
      ruleBlock(CARD, ".user-line"),
      "没有 row-reverse 时自己的话与助手的话都从左边开始"
    ).toContain("flex-direction: row-reverse");
    const line = ruleBlock(CARD, ".message-line");
    expect(line, "助手那一行不再需要 flex 排版").toContain("display: block");
    expect(line).not.toContain("display: flex");
  });

  it("助手无泡：正文顶格落在纸面上，行宽走 43rem 那个共用数", () => {
    const body = ruleBlock(CARD, ".message-line .message-body");
    expect(body).toContain("max-width: min(100%, var(--transcript-measure))");
    expect(body, "助手正文不许再套底色").toContain("background: transparent");
    expect(body).toContain("padding: 0");
    expect(styleSource("../styles.css")).toContain("--transcript-measure: 43rem");
  });

  it("用户气泡：中性暖灰、10/16、16 16 4 16、72% 上限", () => {
    const user = ruleBlock(CARD, ".user-text");
    expect(user).toContain("max-width: min(72%, 520px)");
    expect(user).toContain("padding: 10px 16px");
    expect(user).toContain("border-radius: 16px 16px 4px 16px");
    expect(user, "品牌色气泡会让整屏变成客服窗口").toContain("background: var(--surface-muted)");
    expect(user, "机制必需：掀掉 flex 的自动地板，粘过来的长链接才断得开").toContain(
      "min-width: 0"
    );
    expect(
      user,
      "断长词靠祖先那条 overflow-wrap: break-word；这里再写一条 anywhere 就是第二份实现"
    ).not.toContain("overflow-wrap: anywhere");
  });

  it("助手正文 15px / 1.75（写作工具要读得下去，不是扫得快）", () => {
    const text = ruleBlock(CARD, ".message-text");
    expect(text).toContain("font-size: 1.071429rem");
    expect(text).toContain("line-height: 1.75");
  });

  it("轮距 32px：同轮 12 + 用户块前 20", () => {
    expect(ruleBlock(CARD, ".agent-timeline")).toContain("gap: 12px");
    expect(
      ruleBlock(CARD, '.agent-block + .agent-block[data-kind="user"]'),
      "轮与轮之间没有拉开，长对话会糊成一片"
    ).toContain("margin-top: 20px");
  });

  it("轮首署名：模板挂一次，样式 12px 次要色", () => {
    const tpl = templateSource("components/AgentTimeline.vue");
    expect(tpl).toContain('class="message-name"');
    expect(tpl).toContain("{{ agentLabel }}");
    expect(templateSource("components/CenterColumn.vue")).toContain(':agent-label="agentLabel"');
    const name = ruleBlock(CARD, ".message-name");
    expect(name).toContain("font-size: 0.857143rem");
    expect(name).toContain("color: var(--text-faint)");
  });

  it("过程块与正文同一条左缘（头像撤掉后不再缩 44px）", () => {
    expect(
      ruleBlock(CARD, '.agent-block:not([data-kind="user"]):not([data-kind="message"])'),
      "思考/计划/工具卡还缩着 44px，而正文已经从 x=0 开始——一条链两种左边距"
    ).toContain("padding-left: 0");
  });

  it("动作条 hover 才显形且不占位（不再把 46px 的气泡撑到 78px）", () => {
    const actions = ruleBlock(CARD, ".message-actions");
    expect(actions).toContain("position: absolute");
    expect(actions).toContain("opacity: 0");
    expect(actions).toContain("pointer-events: none");
  });

  it("这几条新规则里零色值字面量（全走 token 与 color-mix）", () => {
    const selectors = [
      ".user-line",
      ".user-text",
      ".message-line",
      ".message-line .message-body",
      ".message-name"
    ];
    for (const selector of selectors) {
      expect(ruleBlock(CARD, selector), `${selector} 里写了色值字面量`).not.toMatch(COLOR_LITERAL);
    }
  });
});

describe("输入卡装饰 · 2026-10-17 用户裁定「缺少一些东西」", () => {
  it("卡面是三层阴影（贴沿 + 中景 + 远景），不是一层糊到底", () => {
    expect(
      shadowLayers(ruleBlock(CARD, ".composer-input-surface")),
      "阴影掉回两层时卡只有贴着边沿的一圈硬边，远处不扩散——屏上那张卡就「浮不起来」"
    ).toBeGreaterThanOrEqual(3);
  });

  it("聚焦态仍是同一条 box-shadow 规则、也有三层（主题层不许抢这层阴影）", () => {
    const focus = ruleBlock(CARD, ".composer:focus-within .composer-input-surface");
    expect(focus).toContain("box-shadow");
    expect(
      shadowLayers(focus),
      "聚焦只比常态多一点点的话，输入时看不出卡被「点亮」"
    ).toBeGreaterThanOrEqual(3);
  });

  it("2026-11-09 参考图②：卡内不再画正文与工具条的分区线", () => {
    // 2026-10-17 的发丝线曾被用来解决「上下同底色读成一块白板」；参考图②的形态是
    // 一块连续的玻璃面 + 20px 内边距分段，所以这一刀把线撤掉，改由内边距承担节奏。
    expect(
      ruleBlock(CARD, ".composer-toolbar"),
      "参考图②里输入区与工具行之间没有线；还有 border-top 就是两套形态叠在一起"
    ).not.toContain("border-top:");
  });

  it("发送键有手感：悬停抬一层、按下收回、还有 focus-visible 环", () => {
    const send = ruleBlock(CARD, ".send-button");
    expect(send).toContain("var(--neutral-solid)");
    expect(send).toContain("var(--neutral-solid-contrast)");
    expect(send).toContain("transition:");
    expect(CARD).toContain(".send-button:hover:not(:disabled)");
    expect(CARD).toContain(".send-button:active:not(:disabled)");
    expect(CARD, "键盘走到发送键时没有环，等于看不见焦点在哪").toContain(
      ".send-button:focus-visible"
    );
  });

  it("圆钮补上过渡与 focus-visible（两枚圆钮与发送键同一形状，不该只有一枚有手感）", () => {
    expect(ruleBlock(CARD, ".round-tool-button")).toContain("transition:");
    expect(CARD).toContain(".round-tool-button:focus-visible");
  });

  // ===== 2026-10-17 用户上传设计稿（「玻璃拟态梦幻版 AI 输入框」）· 原话「用这个对话框」=====
  // 只落地卡片本体：设计稿的极光背景 / 光斑 / 星点是演示页画布，归皮肤广场，不在这一刀。
  // 尺寸与形状照设计稿逐字，颜色一律 token / color-mix（卡段零色值字面量硬门禁）。

  it("2026-11-09 参考图②：卡是 16px 圆角的玻璃面，顶沿有一道高光，三层景深仍在", () => {
    const surface = ruleBlock(CARD, ".composer-input-surface");
    expect(surface, "参考图②的卡是 16px 圆角（原 28px 的胶囊感撤掉）").toContain(
      "border-radius: 16px"
    );
    expect(
      surface,
      "玻璃卡的顶沿高光（设计稿的 inset 0 1px 0 rgba(255,255,255,.7)）没落成 token 消费"
    ).toContain("var(--glass-highlight)");
    expect(shadowLayers(surface), "顶沿高光不许把三层景深挤掉").toBeGreaterThanOrEqual(3);
  });

  it("2026-11-09 参考图②＋用户裁定「间隔太大」：工具条 40px 高，卡内无分区线", () => {
    const bar = ruleBlock(CARD, ".composer-toolbar");
    expect(bar, "按钮行贴着输入区，工具条 48 再收到 40").toContain("min-height: 40px");
    expect(bar, "参考图②里没有分区线").not.toContain("border-top:");
  });

  it("参考图②：发送键 34×34、两枚圆钮 38×38（圆钮命中区不变）", () => {
    const send = ruleBlock(CARD, ".send-button");
    expect(send, "参考图②的发送键是与麦克风同档的圆钮，不是卡上最大的面").toContain("width: 34px");
    expect(send).toContain("height: 34px");
    const round = ruleBlock(CARD, ".round-tool-button");
    expect(round, "加号 / 麦克风的 38×38 命中区不动").toContain("width: 38px");
    expect(round).toContain("height: 38px");
  });

  it("输入行没有装饰斜杠（2026-10-24 用户点名撤掉）：模板与样式表两处都不许再有它", () => {
    const m = templateSource("components/ComposerBox.vue");
    // 设计稿那个 `/` 前缀原先挂在这里；真机上它读起来像「我自己打了一个斜杠」，故撤。
    expect(countNeedle('class="composer-prefix"', m)).toBe(0);
    expect(m, "前缀撤了，输入框得还在").toContain('class="composer-textarea"');
    // 反向：样式表里那条只为它存在的规则也要一起删干净（否则是没人消费的死规则）。
    // 用剥注释版读：那条规则旁边就写着「`.composer-prefix` 随之删除」，原文读法会被这句注释反咬。
    expect(strippedStyleSource("agent-pane.css")).not.toContain(".composer-prefix");
  });

  it("设计稿：玻璃落在主题层——surface 已移出不透明组，另起一条同特异性规则", () => {
    const theme = styleSource("theme-runtime.css");
    const block = ruleBlock(theme, "html[data-theme] .composer-input-surface");
    expect(block, "玻璃底色走皮肤运行时 token").toContain("var(--skin-glass-card-fill)");
    expect(block, "模糊要真的戴上").toContain("backdrop-filter");
    expect(block).toContain("var(--skin-glass-sheen, none)");
    // 反向钉：它不许再躺在那条不透明 `:where(...)` 组里（否则玻璃永远被压掉）。
    expect(theme).not.toMatch(/:where\(\s*\.composer-input-surface/);
  });

  it("设计稿：激活 chip 是发光胶囊，联网使用蓝色光晕", () => {
    const interaction = styleSource("interaction.css");
    const on = ruleBlock(interaction, '.composer-chip[aria-pressed="true"]');
    expect(on, "设计稿激活态是 999px 胶囊").toContain("border-radius: 999px");
    expect(on).toContain("var(--glass-highlight)");
    const net = ruleBlock(
      interaction,
      '.composer-chip[data-chip="web-search"][aria-pressed="true"]'
    );
    expect(net, "联网那一枚用 --glow-net 的蓝光晕").toContain("var(--glow-net)");
  });

  // ===== 2026-10-17 用户上传截图（框住占位文字的那圈青绿方框）· 原话「这个框，不要」=====
  // 病灶是**特异性**，不是「没写」：全局 `styles.css` 那条 `textarea:focus-visible`（0,1,1）压过
  // 卡段的 `.composer-textarea { outline: none }`（0,1,0），所以那句 outline: none 从来没生效过——
  // 鼠标一点输入行，Chromium 就照全局那条给 textarea 画一圈 2px 方框（真机读数：方角、offset 1px、
  // color-mix(--focus 55%)，正是用户截图上那一圈）。收在**同一级**（也带伪类）才压得回去。
  it("输入框自己不画焦点环：点一下不许在卡里弹出一圈方框", () => {
    expect(
      styleSource("../styles.css"),
      "全局那条 textarea 焦点环是对话框表单字段的，它得留着（对话框字段没有光标，环是唯一提示）"
    ).toContain("textarea:focus-visible");
    expect(
      ruleBlock(CARD, ".composer-textarea:focus-visible"),
      "本卡没在自己的这一级把环收掉：光写 `.composer-textarea { outline: none }` 压不住全局那条伪类规则，点一下输入行就会弹出一圈方框"
    ).toContain("outline: none");
  });
});

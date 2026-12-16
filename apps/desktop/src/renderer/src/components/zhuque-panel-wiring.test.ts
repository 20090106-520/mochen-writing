/// <reference types="node" />
/**
 * 朱雀 AI 文本检测内嵌面板的接线契约（2026-12-16）。
 *
 * 用户要的是「不要单开一个窗口，点击就能在软件里面用」：入口、面板、store、主进程
 * `WebContentsView` 与 IPC 通道必须一路接上，且旧的独立窗通道不能再被调回来。
 * 判定真身（域名白名单）仍由 `zhuque-navigation.test.ts` 钉住，这里只钉接线。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource } from "../utils/vue-source-reader";

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const appSource = read("../App.vue");
const navScript = scriptSource("components/ExtensionsNavRow.vue");
const navTpl = templateSource("components/ExtensionsNavRow.vue");
const panelScript = scriptSource("components/ZhuquePanel.vue");
const panelTpl = templateSource("components/ZhuquePanel.vue");
const panelCss = read("./zhuque-panel.css");
const storeSrc = read("../stores/useZhuqueStore.ts");
const mainSrc = read("../../../main/zhuque-detector.ts");
const readingSrc = read("../../../main/zhuque-reading.ts");
const agentSrc = read("../../../main/agent-service.ts");
const assemblySrc = read("../../../main/prompt-assembly.ts");
const promptUtilSrc = read("../utils/zhuque-prompt.ts");
const channelsSrc = read("../../../../../../packages/contracts/src/ipc-channels.ts");

describe("入口与挂载", () => {
  it("左栏「AI 味检测」只派发开面板事件，不再调旧的独立窗方法", () => {
    expect(navScript).toContain('window.dispatchEvent(new Event("mochen:open-zhuque"))');
    expect(navScript).not.toContain("openZhuqueDetector");
    expect(navTpl).toContain('data-nav-id="zhuque"');
    expect(navTpl).toContain("openZhuquePanel()");
  });

  it("App.vue 听事件、进整屏互斥表、挂面板", () => {
    expect(appSource).toContain('window.addEventListener("mochen:open-zhuque", openZhuque)');
    expect(appSource).toContain('window.removeEventListener("mochen:open-zhuque", openZhuque)');
    expect(appSource).toContain("zhuque: zhuqueOpen.value");
    expect(appSource).toContain('case "zhuque":');
    expect(appSource).toContain("<ZhuquePanel");
    expect(appSource).toContain('@close="zhuqueOpen = false"');
  });
});

describe("面板与内嵌视图", () => {
  it("面板量出 frame 矩形报给主进程，收起时也收视图", () => {
    expect(panelTpl).toContain('ref="frame"');
    expect(panelTpl).toContain("zhuque.uiOpen");
    expect(panelScript).toContain("getBoundingClientRect()");
    expect(panelScript).toContain("zhuque.openUi(rect())");
    expect(panelScript).toContain("zhuque.moveUi(rect())");
    expect(panelScript).toContain("zhuque.closeUi()");
    expect(panelScript).toContain("ResizeObserver");
    expect(panelScript).toContain("onUnmounted");
  });

  it("面板同档 --z-drawer，不另抬层", () => {
    expect(panelCss).toContain("z-index: var(--z-drawer)");
  });

  it("软件读数列：轮询读结果、列问题片段、可展开全文", () => {
    expect(panelTpl).toContain("zhuque-readout");
    expect(panelTpl).toContain("软件读数");
    expect(panelTpl).toContain("问题片段");
    expect(panelScript).toContain("zhuque.readUi()");
    expect(panelScript).toContain("setInterval");
    expect(panelScript).toContain("stopPolling");
    expect(promptUtilSrc).toContain('seg.level === "ai"');
    expect(promptUtilSrc).toContain('seg.level === "suspect"');
  });

  it("store 只调四条内嵌通道，不碰 URL", () => {
    expect(storeSrc).toContain("window.mochen.openZhuqueUi(rect)");
    expect(storeSrc).toContain("window.mochen.moveZhuqueUi(rect)");
    expect(storeSrc).toContain("window.mochen.closeZhuqueUi()");
    expect(storeSrc).toContain("window.mochen.readZhuqueUi()");
    expect(storeSrc).not.toContain("openZhuqueDetector");
  });
});

describe("主进程：WebContentsView 内嵌，不再另开窗", () => {
  it("视图挂在主窗口 contentView 上，安全口径照旧", () => {
    expect(mainSrc).toContain("new WebContentsView");
    expect(mainSrc).not.toContain("new BrowserWindow");
    expect(mainSrc).toContain('const PARTITION = "persist:zhuque"');
    expect(mainSrc).toContain("isZhuqueNavigationAllowed");
    expect(mainSrc).toContain("ZHUQUE_DETECTOR_URL");
    expect(mainSrc).toContain("installRemoteWindowGuards");
    expect(mainSrc).toContain("sandbox: true");
    expect(mainSrc).toContain("contentView.addChildView");
    expect(mainSrc).toContain("removeChildView");
  });

  it("四条通道都有登记，旧的开窗通道已撤", () => {
    expect(mainSrc).toContain("IPC_CHANNELS.zhuqueUiOpen");
    expect(mainSrc).toContain("IPC_CHANNELS.zhuqueUiMove");
    expect(mainSrc).toContain("IPC_CHANNELS.zhuqueUiClose");
    expect(mainSrc).toContain("IPC_CHANNELS.zhuqueUiRead");
    expect(mainSrc).toContain("executeJavaScript(ZHUQUE_PROBE_SCRIPT)");
    expect(channelsSrc).toContain('zhuqueUiOpen: "zhuque:ui-open"');
    expect(channelsSrc).toContain('zhuqueUiMove: "zhuque:ui-move"');
    expect(channelsSrc).toContain('zhuqueUiClose: "zhuque:ui-close"');
    expect(channelsSrc).toContain('zhuqueUiRead: "zhuque:ui-read"');
    expect(channelsSrc).not.toContain("app:open-zhuque-detector");
  });
});

describe("对话里的 AI 能直接读到检测结果并改（2026-12-16）", () => {
  it("主进程把可用读数按书根缓存，对话装配系统提示时取回", () => {
    expect(readingSrc).toContain("rememberZhuqueReading");
    expect(readingSrc).toContain("latestZhuqueReading");
    expect(readingSrc).toContain("installedChannelTrustDeps()?.currentBookRoot()");
    expect(mainSrc).toContain("rememberZhuqueReading(result.report, new Date().toISOString())");
    expect(agentSrc).toContain("deps.zhuqueReport ?? latestZhuqueReading");
    expect(assemblySrc).toContain("zhuqueReportBlock(context.zhuqueReport)");
  });

  it("面板有「交给 AI 改」按钮：只预填不自动发送，随面板收起回到对话", () => {
    expect(panelTpl).toContain("zhuque-ask-ai");
    expect(panelTpl).toContain("handToAi()");
    expect(panelScript).toContain("zhuqueFixPrompt(");
    expect(panelScript).toContain("agent.prefillComposer(");
    expect(panelScript).toContain('emit("close")');
    expect(panelScript).toContain("canHandToAi");
    expect(panelScript).not.toContain("startTurn");
  });
});

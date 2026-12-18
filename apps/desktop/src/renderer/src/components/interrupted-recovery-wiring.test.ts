/**
 * 打断后「存为草稿 / 接着写」的接线契约（2026-12-18）。
 *
 * 上一轮做了划选改写的衔接；这一轮补的是停止生成之后那半截正文的去处：
 * ① 只在「被打断且正文非空」的助手消息上出现（判定在 utils/interrupted-recovery.ts）；
 * ② 两枚动作都只走已有的 prefill 通道（填入输入框 + 聚焦），不直接改稿、不自动发送；
 * ③ 文案只在 utils 那一份，模板只渲染 action.label / action.title。
 */
import { describe, expect, it } from "vitest";
import {
  ruleBlock,
  scriptSource,
  styleSource,
  templateSource,
  typeScriptSource
} from "../utils/vue-source-reader";

const TIMELINE = "components/AgentTimeline.vue";
const CENTER = "components/CenterColumn.vue";
const STORE = "stores/useAgentStore.ts";

describe("打断后的恢复条目 · 模板", () => {
  const tpl = templateSource(TIMELINE);
  const script = scriptSource(TIMELINE);

  it("只在被打断的消息正文上出现，门槛走 utils 的判定", () => {
    expect(tpl).toContain('v-if="interruptedDraftOf(block) !== null"');
    expect(tpl).toContain('class="interrupted-recovery"');
    expect(script).toContain('from "../utils/interrupted-recovery"');
    expect(script).toContain("interruptedDraftOf");
  });

  it("两枚动作按清单渲染，文案不写死在模板里", () => {
    expect(tpl).toContain('v-for="recovery in INTERRUPTED_RECOVERY_ACTIONS"');
    expect(tpl).toContain("{{ recovery.label }}");
    expect(tpl).toContain(':title="recovery.title"');
    expect(tpl).not.toContain(">存为草稿<");
    expect(tpl).not.toContain(">接着写<");
  });

  it("点击走同一个入口：交给上装层填进输入框（不直接改稿、不自动发送）", () => {
    expect(tpl).toContain('@click="recoverFromInterrupted(recovery.id, block)"');
    expect(script).toContain("function recoverFromInterrupted(");
    expect(script).toContain('emit("prefill", recoveryTextOf(id, draft))');
    expect(script).not.toContain("send(");
    expect(script).not.toContain("onEdit");
  });
});

describe("打断后的恢复条目 · 上装层仍是同一条预填通道", () => {
  it("CenterColumn 接住 prefill，落点是 store.prefillComposer（不另造写草稿的路）", () => {
    expect(templateSource(CENTER)).toContain('@prefill="onPrefillFromTimeline"');
    expect(scriptSource(CENTER)).toContain("agent.prefillComposer(threadKey.value, text)");
  });

  it("预填成功会把光标抬进输入框（按回车即可接着写 / 发出草稿）", () => {
    const store = typeScriptSource(STORE);
    expect(store).toContain("composerFocusTick += 1");
    expect(scriptSource("components/ComposerBox.vue")).toContain("composerFocusTick");
  });
});

describe("打断后的恢复条目 · 样式", () => {
  const css = styleSource("agent-pane.css");

  it("与正文同一条版心，可折行", () => {
    const block = ruleBlock(css, ".interrupted-recovery");
    expect(block).toContain("display: flex");
    expect(block).toContain("flex-wrap: wrap");
    expect(block).toContain("max-width: 760px");
  });

  it("按钮 28px 命中高度，悬停只换描边与字色", () => {
    const button = ruleBlock(css, ".interrupted-recovery-button");
    expect(button).toContain("min-height: 28px");
    expect(button).toContain("border-radius: var(--radius-control)");
    const hover = ruleBlock(css, ".interrupted-recovery-button:hover");
    expect(hover).toContain("border-color: var(--accent)");
    expect(hover).toContain("color: var(--accent)");
  });
});

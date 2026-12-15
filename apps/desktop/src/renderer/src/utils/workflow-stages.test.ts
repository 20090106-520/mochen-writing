/// <reference types="node" />
import { describe, expect, it } from "vitest";
import {
  EMPTY_WORKFLOW_STATE,
  WORKFLOW_STAGES,
  advanceStage,
  clearedStageCount,
  isGateChecked,
  readWorkflow,
  retreatStage,
  sanitizeWorkflow,
  selectStage,
  stageCleared,
  stageUnlocked,
  toggleGate,
  workflowGateKey,
  workflowStagePrompt,
  workflowStorageKey,
  writeWorkflow,
  type WorkflowState
} from "./workflow-stages";

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    }
  };
}

function clearedFirst(state: WorkflowState): WorkflowState {
  const first = WORKFLOW_STAGES[0]!;
  return first.gates.reduce(
    (acc, _, index) => toggleGate(acc, WORKFLOW_STAGES, first.id, index, true),
    state
  );
}

describe("九阶段流程 · 骨架", () => {
  it("正好九段，id 与名称都不重复，每段都有门禁与指引", () => {
    expect(WORKFLOW_STAGES).toHaveLength(9);
    expect(new Set(WORKFLOW_STAGES.map((stage) => stage.id)).size).toBe(9);
    expect(new Set(WORKFLOW_STAGES.map((stage) => stage.name)).size).toBe(9);
    for (const stage of WORKFLOW_STAGES) {
      expect(stage.gates.length).toBeGreaterThanOrEqual(3);
      expect(stage.prompt.trim()).not.toBe("");
      expect(stage.summary.trim()).not.toBe("");
    }
  });
});

describe("九阶段流程 · 门禁与推进", () => {
  it("没全勾不能放行；全勾后放行并更新 reached", () => {
    let state = { ...EMPTY_WORKFLOW_STATE, checks: {} };
    const first = WORKFLOW_STAGES[0]!;
    state = toggleGate(state, WORKFLOW_STAGES, first.id, 0, true);
    expect(stageCleared(state, first)).toBe(false);
    expect(advanceStage(state)).toEqual(state);
    state = clearedFirst(state);
    expect(stageCleared(state, first)).toBe(true);
    const next = advanceStage(state);
    expect(next.stage).toBe(1);
    expect(next.reached).toBe(1);
    expect(clearedStageCount(next)).toBe(1);
  });

  it("放行前不能空降到后面的阶段；回退不丢 reached 与勾选", () => {
    const base = clearedFirst({ ...EMPTY_WORKFLOW_STATE, checks: {} });
    expect(stageUnlocked(base, 1)).toBe(false);
    expect(selectStage(base, WORKFLOW_STAGES, 2)).toEqual(base);
    const advanced = advanceStage(base);
    expect(stageUnlocked(advanced, 1)).toBe(true);
    expect(selectStage(advanced, WORKFLOW_STAGES, 0).stage).toBe(0);
    const back = retreatStage(advanced);
    expect(back.stage).toBe(0);
    expect(back.reached).toBe(1);
    expect(isGateChecked(back, WORKFLOW_STAGES[0]!.id, 0)).toBe(true);
  });

  it("取消一条门禁后，当前段不再算通过", () => {
    const state = clearedFirst({ ...EMPTY_WORKFLOW_STATE, checks: {} });
    const unchecked = toggleGate(state, WORKFLOW_STAGES, WORKFLOW_STAGES[0]!.id, 0, false);
    expect(stageCleared(unchecked, WORKFLOW_STAGES[0]!)).toBe(false);
    expect(workflowGateKey("idea", 0)).toBe("idea:0");
  });

  it("最后一段即使全勾也不再前进", () => {
    let state: WorkflowState = { stage: 8, reached: 8, checks: {} };
    for (const [index] of WORKFLOW_STAGES[8]!.gates.entries()) {
      state = toggleGate(state, WORKFLOW_STAGES, WORKFLOW_STAGES[8]!.id, index, true);
    }
    expect(advanceStage(state)).toEqual(state);
  });
});

describe("九阶段流程 · 偏好读写", () => {
  it("按书隔离；坏 JSON / 越界值都收成合法状态", () => {
    const storage = memoryStorage();
    const first = WORKFLOW_STAGES[0]!;
    const state = toggleGate(
      { ...EMPTY_WORKFLOW_STATE, checks: {} },
      WORKFLOW_STAGES,
      first.id,
      0,
      true
    );
    writeWorkflow(storage, "book-a", state);
    expect(isGateChecked(readWorkflow(storage, "book-a"), first.id, 0)).toBe(true);
    expect(isGateChecked(readWorkflow(storage, "book-b"), first.id, 0)).toBe(false);
    storage.setItem(workflowStorageKey("book-a"), "{bad");
    expect(readWorkflow(storage, "book-a")).toEqual(EMPTY_WORKFLOW_STATE);
  });

  it("越界 stage 夹回，reached 至少等于 stage，非 true 的勾选忽略", () => {
    const parsed = sanitizeWorkflow({
      stage: 99,
      reached: -3,
      checks: { "idea:0": true, "idea:1": "yes" }
    });
    expect(parsed.stage).toBe(8);
    expect(parsed.reached).toBe(8);
    expect(parsed.checks).toEqual({ "idea:0": true });
  });

  it("指引里带阶段号、门禁勾选状态与建议句", () => {
    const stage = WORKFLOW_STAGES[0]!;
    const checked = toggleGate(
      { ...EMPTY_WORKFLOW_STATE, checks: {} },
      WORKFLOW_STAGES,
      stage.id,
      0,
      true
    );
    const prompt = workflowStagePrompt(stage, 0, checked);
    expect(prompt).toContain("第 1/9 阶段「立意」");
    expect(prompt).toContain("- [x] " + stage.gates[0]);
    expect(prompt).toContain("- [ ] " + stage.gates[1]);
    expect(prompt).toContain(stage.prompt);
  });
});

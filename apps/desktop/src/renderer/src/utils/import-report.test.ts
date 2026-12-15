import { describe, expect, it } from "vitest";
import type { SkillPackImportDetail } from "@mochen/contracts";
import {
  copyFailedNote,
  detailsToggleLabel,
  droppedParts,
  missingParts,
  reportHead
} from "./import-report";

/** 造一条详情：默认是「装好了、丢了 0 个」。 */
function detail(patch: Partial<SkillPackImportDetail> = {}): SkillPackImportDetail {
  return {
    label: "scene-tool",
    ok: true,
    reason: "",
    entries: 12,
    files: 10,
    dropped: 0,
    droppedNames: [],
    missingNames: [],
    ...patch
  };
}

describe("导入详情的三行字（2026-12-12）", () => {
  it("成功项首行是「《名字》 · 写进去 N 个 / 丢了 M 个」", () => {
    expect(reportHead(detail({ files: 55, dropped: 20, droppedNames: ["a.py"] }))).toBe(
      "《scene-tool》 · 写进去 55 个 / 丢了 20 个"
    );
  });

  it("覆盖来的那份写「新增 / 改写 / 删除」，不说「写进去」（同一批文件那么说是假话）", () => {
    expect(reportHead(detail({ overwrite: { added: 2, changed: 10, removed: 3 } }))).toBe(
      "《scene-tool》 · 新增 2 个 / 改写 10 个 / 删除 3 个"
    );
  });

  it("失败项只写原因（一个都没进去，数字没意义）；空原因兜底成「没装成」", () => {
    expect(reportHead(detail({ ok: false, reason: "已有一份同名技能" }))).toBe(
      "《scene-tool》 · 已有一份同名技能"
    );
    expect(reportHead(detail({ ok: false }))).toBe("《scene-tool》 · 没装成");
  });

  it("丢掉的名单列 8 个封顶，其余写「等 N 个」", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `scripts/s${i}.py`);
    const { names, rest } = droppedParts(detail({ dropped: 10, droppedNames: ten }));
    expect(names).toHaveLength(8);
    expect(names[0]).toBe("scripts/s0.py");
    expect(names[7]).toBe("scripts/s7.py");
    expect(rest).toBe(2);
  });

  it("一个都没丢时名单是空的（模板按 droppedNames.length 决定渲染不渲染）", () => {
    expect(droppedParts(detail())).toEqual({ names: [], rest: 0 });
  });

  it("「说明里点到但没写进来」列 8 个封顶，其余写「等 N 个」（与丢掉的名单共用一把尺）", () => {
    // 真机那一句「（等 9 个）」：全量 12 个进契约，界面上摊 8 个 + 等 4 个。
    const twelve = Array.from({ length: 12 }, (_, i) => `scripts/run${i}.py`);
    const { names, rest } = missingParts(detail({ dropped: 20, missingNames: twelve }));
    expect(names).toHaveLength(8);
    expect(names[0]).toBe("scripts/run0.py");
    expect(names[7]).toBe("scripts/run7.py");
    expect(rest).toBe(4);
  });

  it("说明没点到任何一个（或失败项）时返回空名单：模板按 missingNames.length 决定渲染", () => {
    expect(missingParts(detail())).toEqual({ names: [], rest: 0 });
  });

  it("复制失败的话术点名那个名字，并给出「照着抄」这条退路", () => {
    // 复制失败必须看得见：复制没有任何可见副作用，静默失败会让用户去别处粘贴，
    // 粘出来的是上一条剪贴板内容——比什么都不做更坏。
    const note = copyFailedNote("scripts/anti-ai-scan.py");
    expect(note).toContain("scripts/anti-ai-scan.py");
    expect(note).toContain("复制不了");
    expect(note).toContain("照着抄");
  });

  it("钮的文案随份数变：一份「展开详情」、多份「展开详情（3 份）」、展开后「收起详情」", () => {
    expect(detailsToggleLabel(1, false)).toBe("展开详情");
    expect(detailsToggleLabel(3, false)).toBe("展开详情（3 份）");
    expect(detailsToggleLabel(3, true)).toBe("收起详情");
    // 一份时展开也走「收起」，不该冒出「收起详情（1 份）」。
    expect(detailsToggleLabel(1, true)).toBe("收起详情");
  });
});

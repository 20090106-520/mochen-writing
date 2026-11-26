import { describe, expect, it } from "vitest";
import type { BibleEntry } from "@mochen/contracts";
import { relationAuditGroupsOf, relationAuditOf } from "./relation-audit";

function entry(over: Partial<BibleEntry> & Pick<BibleEntry, "id" | "title">): BibleEntry {
  return { type: "character", content: "", createdAt: 0, updatedAt: 0, tags: [], ...over };
}

describe("全书关系体检（2026-11-26）", () => {
  it("干净的关系网：不报冲突，也不把人算成孤立", () => {
    const 林夜 = entry({
      id: "c1",
      title: "林夜",
      relations: [{ targetId: "c2", kind: "ally", known: true }]
    });
    const 苏晚 = entry({
      id: "c2",
      title: "苏晚",
      relations: [{ targetId: "c1", kind: "ally", known: true }]
    });
    const report = relationAuditOf([林夜, 苏晚]);

    expect(report.characters).toBe(2);
    expect(report.relationCount).toBe(2);
    expect(report.issues).toEqual([]);
    expect(report.isolated).toEqual([]);
  });

  it("一条关系都没写、也没人指向他 ⇒ 孤立人物", () => {
    const 林夜 = entry({
      id: "c1",
      title: "林夜",
      relations: [{ targetId: "c2", kind: "ally", known: true }]
    });
    const 苏晚 = entry({ id: "c2", title: "苏晚" });
    const 顾临 = entry({ id: "c3", title: "顾临" });
    const report = relationAuditOf([林夜, 苏晚, 顾临]);

    expect(report.isolated.map((one) => one.title)).toEqual(["顾临"]);
  });

  it("对象被删、对象已归档：两条都要报，且归档不算在场人物", () => {
    const 林夜 = entry({
      id: "c1",
      title: "林夜",
      relations: [
        { targetId: "gone", kind: "rival", known: true },
        { targetId: "c3", kind: "ally", known: true }
      ]
    });
    const 旧人 = entry({ id: "c3", title: "旧人", archived: true });
    const report = relationAuditOf([林夜, 旧人]);

    expect(report.characters).toBe(1);
    expect(report.issues.map((issue) => issue.kind).sort()).toEqual(["archived", "missing"]);
    expect(report.isolated).toEqual([]);
  });

  it("同一目标写两种关系、指向自己：各报一条，不因组内多条重复报", () => {
    const 顾临 = entry({
      id: "c4",
      title: "顾临",
      relations: [
        { targetId: "c2", kind: "ally", known: true },
        { targetId: "c2", kind: "rival", known: true },
        { targetId: "c4", kind: "family", known: true }
      ]
    });
    const 苏晚 = entry({ id: "c2", title: "苏晚" });
    const report = relationAuditOf([顾临, 苏晚]);

    expect(report.issues.filter((issue) => issue.kind === "duplicate")).toHaveLength(1);
    expect(report.issues.filter((issue) => issue.kind === "self")).toHaveLength(1);
  });

  it("两边类型不一致：从两边各看一次，各自都能看到对方写的是什么", () => {
    const 林夜 = entry({
      id: "c1",
      title: "林夜",
      relations: [{ targetId: "c2", kind: "ally", known: true }]
    });
    const 苏晚 = entry({
      id: "c2",
      title: "苏晚",
      relations: [{ targetId: "c1", kind: "rival", known: true }]
    });
    const report = relationAuditOf([林夜, 苏晚]);

    const mismatch = report.issues.filter((issue) => issue.kind === "mismatch");
    expect(mismatch.map((issue) => issue.ownerTitle)).toEqual(["林夜", "苏晚"]);
    expect(mismatch[0]?.text).toContain("「对手」");
    expect(mismatch[1]?.text).toContain("「盟友」");
  });

  it("任一边有按章变化：体检也不拿基础值报「两边不一致」", () => {
    const 林夜 = entry({
      id: "c1",
      title: "林夜",
      relations: [
        {
          targetId: "c2",
          kind: "ally",
          known: true,
          stages: [{ chapter: "chapters/01.md", kind: "rival", known: false }]
        }
      ]
    });
    const 苏晚 = entry({
      id: "c2",
      title: "苏晚",
      relations: [{ targetId: "c1", kind: "rival", known: true }]
    });
    const report = relationAuditOf([林夜, 苏晚]);
    expect(report.issues.some((issue) => issue.kind === "mismatch")).toBe(false);
  });

  it("两个人共用称呼：整份体检只报一次，不回两张卡各报一遍", () => {
    const 林夜 = entry({ id: "c1", title: "林夜", aliases: ["夜哥"] });
    const 夜莺 = entry({ id: "c3", title: "夜莺", aliases: ["夜哥"] });
    const report = relationAuditOf([林夜, 夜莺]);

    expect(report.issues.filter((issue) => issue.kind === "name")).toHaveLength(1);
    expect(report.issues[0]?.text).toContain("共用称呼「夜哥」");
  });

  it("按「去哪张卡改」分组：同一个人两处问题归到一组", () => {
    const 林夜 = entry({
      id: "c1",
      title: "林夜",
      relations: [
        { targetId: "gone", kind: "ally", known: true },
        { targetId: "c2", kind: "ally", known: true }
      ]
    });
    const 苏晚 = entry({
      id: "c2",
      title: "苏晚",
      relations: [{ targetId: "c1", kind: "rival", known: true }]
    });
    const groups = relationAuditGroupsOf(relationAuditOf([林夜, 苏晚]));

    expect(groups).toHaveLength(2);
    expect(groups.find((group) => group.ownerTitle === "林夜")?.issues).toHaveLength(2);
  });
});

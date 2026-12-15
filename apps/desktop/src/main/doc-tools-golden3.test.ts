import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { scanBook } from "@mochen/fs-store";
import type { DocRef, EditProposal } from "@mochen/contracts";
import { createDocToolHost } from "./doc-tools-host.js";

/**
 * `diagnose_golden3`（2026-12-15）：黄金三章诊断的宿主接线。
 * 判据本身在 packages/contracts/test/golden-three.test.ts；这里钉「默认取哪几章、显式路径怎么走、
 * 路径越界与读不到怎么拒、回执必须把『主角亮相不判』说清、一个提案都不生成」。
 */

let root = "";
let docs: DocRef[] = [];
let collected: EditProposal[] = [];

const CH1 = "chapters/01-开局.md";
const CH2 = "chapters/02-风波.md";
const CH3 = "chapters/03-反转.md";
const CH4 = "chapters/04-后话.md";

/** 一段平淡叙述：不靠词表里的悬念/冲突词，也没有引号与强标点。 */
const PLAIN =
  "江边有个小镇，镇上的人世代以织布为生，清晨开门，傍晚收摊，日子过得安静。" +
  "镇上的人每天做着同样的事，一年四季都是如此。";

function chapterText(repeat: number): string {
  return Array.from({ length: repeat }, () => PLAIN).join("\n");
}

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-golden3-"));
  await mkdir(path.join(root, "chapters"), { recursive: true });
  await mkdir(path.join(root, "characters"), { recursive: true });
  await writeFile(path.join(root, ...CH1.split("/")), chapterText(4), "utf8");
  await writeFile(path.join(root, ...CH2.split("/")), chapterText(4), "utf8");
  await writeFile(path.join(root, ...CH3.split("/")), chapterText(4), "utf8");
  await writeFile(path.join(root, ...CH4.split("/")), chapterText(4), "utf8");
  await writeFile(path.join(root, "characters", "李深.md"), "身份：守闸人\n", "utf8");
  docs = await scanBook(root);
});

beforeEach(async () => {
  collected = [];
  docs = await scanBook(root);
});

function host() {
  return createDocToolHost({
    root: () => root,
    docs: () => docs,
    context: () => ({
      docRelPath: CH1,
      permissionMode: "read-only",
      workMode: "act"
    }),
    onProposal: (proposal) => {
      collected.push(proposal);
    },
    newId: (() => {
      let n = 0;
      return () => `p${(n += 1)}`;
    })(),
    now: () => "2026-12-15T08:00:00.000Z",
    webSearch: async () => ({
      sourceId: "test",
      sourceLabel: "测试源",
      results: [],
      attempted: 1,
      skipped: [],
      deduped: 0
    }),
    webRead: async () => {
      throw new Error("not used");
    }
  });
}

describe("diagnose_golden3 · 默认取前三章", () => {
  it("默认只看前三章，回执带分数、分维、逐章统计与问题，并声明主角亮相不判", async () => {
    const out = await host().call("diagnose_golden3", {});
    expect(out.ok).toBe(true);
    expect(out.text).toContain("黄金三章诊断");
    expect(out.text).toContain("规则层得分");
    expect(out.text).toContain("每章字数目标 2000–4000 字");
    expect(out.text).toContain("开场钩子");
    expect(out.text).toContain("主角亮相 100");
    expect(out.text).toContain("规则层不判、固定 100");
    expect(out.text).toContain("第 1 章《开局》");
    expect(out.text).toContain("第 2 章《风波》");
    expect(out.text).toContain("第 3 章《反转》");
    expect(out.text).not.toContain("后话");
    expect(out.text).toContain("对话占比");
    expect(out.text).toContain("建议：");
    expect(out.text).toContain("不是终判");
    // 只读：不进提案管道、不碰设定提案回调。
    expect(out.proposals).toEqual([]);
    expect(collected).toEqual([]);
  });

  it("count 可以只诊断前几章；output 里的章号按文件名数字走", async () => {
    const out = await host().call("diagnose_golden3", { count: 2 });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("第 1 章《开局》");
    expect(out.text).toContain("第 2 章《风波》");
    expect(out.text).not.toContain("反转");
  });
});

describe("diagnose_golden3 · 指定章节", () => {
  it("显式 docs 按给定顺序诊断，章号认文件名里的数字", async () => {
    const out = await host().call("diagnose_golden3", { docs: [CH4, CH2] });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("第 4 章《后话》");
    expect(out.text).toContain("第 2 章《风波》");
    expect(out.text).not.toContain("开局");
    // 第 2 章不是第一章：不跑「第一章开场钩子」那条规则。
    expect(out.text).not.toContain("开场没进事件");
  });

  it("非法路径与读不到的章节当场拒绝，不编分数", async () => {
    const bad = await host().call("diagnose_golden3", {
      docs: ["../outside/chapters/01-开局.md"]
    });
    expect(bad.ok).toBe(false);
    expect(bad.text).toContain("非法路径");

    const missing = await host().call("diagnose_golden3", { docs: ["chapters/99-没有.md"] });
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain("读不到");
  });

  it("docs 不是字符串数组时明确拒绝", async () => {
    const out = await host().call("diagnose_golden3", { docs: [1, 2] });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("字符串");
  });

  it("字数目标下限大于上限时明确拒绝", async () => {
    const out = await host().call("diagnose_golden3", { min_chars: 5000, max_chars: 1000 });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("下限");
  });

  it("给 min_chars / max_chars 就按给定目标判字数", async () => {
    const out = await host().call("diagnose_golden3", { min_chars: 100000, max_chars: 200000 });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("每章字数目标 100000–200000 字");
    expect(out.text).toContain("字数不足");
  });
});

describe("diagnose_golden3 · 空章与空书", () => {
  it("选中的章节有空章就跳过并说明；全是空章则拒绝", async () => {
    await writeFile(path.join(root, ...CH2.split("/")), "  \n", "utf8");
    docs = await scanBook(root);
    const partial = await host().call("diagnose_golden3", {});
    expect(partial.ok).toBe(true);
    expect(partial.text).toContain("跳过：第 2 章《风波》是空的");

    const onlyEmpty = await host().call("diagnose_golden3", { docs: [CH2] });
    expect(onlyEmpty.ok).toBe(false);
    expect(onlyEmpty.text).toContain("都是空的");

    await writeFile(path.join(root, ...CH2.split("/")), chapterText(4), "utf8");
    docs = await scanBook(root);
  });

  it("没有章节文稿时明确拒绝", async () => {
    const noRoot = createDocToolHost({
      root: () => null,
      docs: () => [],
      context: () => ({ docRelPath: null, permissionMode: "read-only", workMode: "act" }),
      onProposal: () => undefined,
      newId: () => "p1",
      now: () => "2026-12-15T08:00:00.000Z",
      webSearch: async () => ({
        sourceId: "test",
        sourceLabel: "测试源",
        results: [],
        attempted: 1,
        skipped: [],
        deduped: 0
      }),
      webRead: async () => {
        throw new Error("not used");
      }
    });
    const out = await noRoot.call("diagnose_golden3", {});
    expect(out.ok).toBe(false);
    expect(out.text).toContain("尚未打开作品目录");
  });
});

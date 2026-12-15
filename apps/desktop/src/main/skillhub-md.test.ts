import { describe, expect, it } from "vitest";
import { hubList, normalizeSkillHubMd, parseLooseFrontmatter } from "./skillhub-md.js";

/**
 * SkillHub frontmatter 整理的纯函数用例（2026-12-15）。
 * 折叠块、竖线块、列表、引号与缺 frontmatter 的兜底都在这里钉住，
 * 服务层只负责取与写，不再重复判断。
 */

const META = { slug: "novel-x", detailName: "", detailSummary: "" };

describe("parseLooseFrontmatter：宽松读 YAML 常见写法", () => {
  it("折叠块 description 收成一行，竖线块保留换行", () => {
    const parsed = parseLooseFrontmatter(
      [
        "---",
        "description: >-",
        "  第一行",
        "  第二行",
        "notes: |",
        "  甲",
        "  乙",
        "---",
        "正文"
      ].join("\n")
    );
    expect(parsed.hadFence).toBe(true);
    expect(parsed.blockScalar).toBe(true);
    expect(parsed.values["description"]).toBe("第一行 第二行");
    expect(parsed.values["notes"]).toBe("甲\n乙");
    expect(parsed.body).toBe("正文");
  });

  it("缩进列表、内联列表与带引号的标量都认", () => {
    const parsed = parseLooseFrontmatter(
      [
        "---",
        "stage:",
        "  - 正文",
        "  - 审稿",
        "appliesTo: [正文, 大纲]",
        'name: "带引号的名字"',
        "---",
        "",
        "正文"
      ].join("\n")
    );
    expect(parsed.values["stage"]).toEqual(["正文", "审稿"]);
    expect(parsed.values["appliesTo"]).toEqual(["正文", "大纲"]);
    expect(parsed.values["name"]).toBe("带引号的名字");
  });

  it("没有 frontmatter 时把整段当正文返回", () => {
    const parsed = parseLooseFrontmatter("只是一段正文。\n");
    expect(parsed.hadFence).toBe(false);
    expect(parsed.body).toBe("只是一段正文。\n");
  });
});

describe("normalizeSkillHubMd：规范成墨宸读得懂的四格", () => {
  it("中文展示名优先，说明去掉折叠空白，正文一字不动", () => {
    const normalized = normalizeSkillHubMd(
      [
        "---",
        "name: novel-x",
        "displayName: 小说去AI味",
        "description: >-",
        "  第一行说明",
        "  第二行说明",
        "stage: 正文",
        "appliesTo: 正文、大纲",
        "---",
        "",
        "# 标题",
        "",
        "正文原样。"
      ].join("\n"),
      META
    );
    expect(normalized.displayName).toBe("小说去AI味");
    expect(normalized.description).toBe("第一行说明第二行说明");
    expect(normalized.stages).toEqual(["正文"]);
    expect(normalized.appliesTo).toEqual(["正文", "大纲"]);
    expect(normalized.skillMd.startsWith("---\nname: 小说去AI味\n")).toBe(true);
    expect(normalized.skillMd).not.toContain(">-");
    expect(normalized.skillMd).toContain("# 标题\n\n正文原样。");
    expect(normalized.synthesized).toBe(false);
  });

  it("上游没写 frontmatter 时用 SkillHub 详情补一层，并标 synthesized", () => {
    const normalized = normalizeSkillHubMd("正文第一句。", {
      slug: "novel-x",
      detailName: "详情里的名字",
      detailSummary: "详情里的说明"
    });
    expect(normalized.synthesized).toBe(true);
    expect(normalized.displayName).toBe("详情里的名字");
    expect(normalized.description).toBe("详情里的说明");
    expect(normalized.notice).toContain("没有 frontmatter");
    expect(normalized.skillMd).toContain("正文第一句。");
  });

  it("说明过长时截断并加省略号（不把几百字塞进技能卡）", () => {
    const long = "字".repeat(400);
    const normalized = normalizeSkillHubMd(`---\ndescription: ${long}\n---\n正文`, META);
    expect(normalized.description.length).toBe(280);
    expect(normalized.description.endsWith("…")).toBe(true);
  });
});

describe("hubList：列表字段的两种写法", () => {
  it("数组原样收，顿号/逗号分隔的标量拆开", () => {
    expect(hubList({ stage: ["正文", " 审稿 "] }, ["stage"])).toEqual(["正文", "审稿"]);
    expect(hubList({ stage: "正文、审稿，大纲" }, ["stage"])).toEqual(["正文", "审稿", "大纲"]);
    expect(hubList({}, ["stage"])).toEqual([]);
  });
});

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { docRefFor } from "../src/scan.js";
import { scanSkills } from "../src/skills.js";

let root = "";
afterEach(async () => {
  if (root !== "") await rm(root, { recursive: true, force: true });
  root = "";
});

describe("frontmatter category 落进扫描结果", () => {
  it("素材文稿的 category 进 DocRef；没写时 DocRef 上不出现这一格", async () => {
    root = await mkdtemp(path.join(tmpdir(), "mochen-category-"));
    await mkdir(path.join(root, "materials"), { recursive: true });
    await writeFile(
      path.join(root, "materials", "a.md"),
      "---\ntitle: 人物小传\ncategory: character\n---\n\n正文\n",
      "utf8"
    );
    await writeFile(
      path.join(root, "materials", "b.md"),
      "---\ntitle: 杂项\n---\n\n正文\n",
      "utf8"
    );
    expect((await docRefFor(root, "materials/a.md"))?.category).toBe("character");
    const plain = await docRefFor(root, "materials/b.md");
    expect(plain?.category).toBeUndefined();
  });

  it("技能的 category 进 SkillRef；没写 / 写成列表时不出现", async () => {
    root = await mkdtemp(path.join(tmpdir(), "mochen-skill-category-"));
    await mkdir(path.join(root, "style-x"), { recursive: true });
    await writeFile(
      path.join(root, "style-x", "SKILL.md"),
      "---\nname: 文风课\ncategory: style\n---\n\n正文\n",
      "utf8"
    );
    await mkdir(path.join(root, "plain-x"), { recursive: true });
    await writeFile(
      path.join(root, "plain-x", "SKILL.md"),
      "---\nname: 老技能\ncategory:\n  - plot\n---\n\n正文\n",
      "utf8"
    );
    const refs = await scanSkills(root, "global");
    expect(refs.find((ref) => ref.dirName === "style-x")?.category).toBe("style");
    expect(refs.find((ref) => ref.dirName === "plain-x")?.category).toBeUndefined();
  });
});

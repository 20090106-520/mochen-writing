import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { SKILL_CONTENT_MAX_BYTES, SKILL_FILE_NAME } from "@mochen/contracts";
import {
  listSkillFiles,
  mergeSkillRefs,
  readSkillFile,
  scanSkills,
  type SkillRef
} from "../src/skills.js";

const dirs: string[] = [];
async function tmp(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "mochen-skills-"));
  dirs.push(dir);
  return dir;
}

async function skill(
  root: string,
  dirName: string,
  front: string,
  body = "正文。\n"
): Promise<void> {
  const full = path.join(root, dirName);
  await mkdir(full, { recursive: true });
  await writeFile(path.join(full, SKILL_FILE_NAME), `---\n${front}\n---\n\n${body}`, "utf8");
}

afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

describe("scanSkills", () => {
  it("扫一层子目录，id 恒为 `${source}:${dirName}`，relPath 恒为 `<dirName>/SKILL.md`", async () => {
    const root = await tmp();
    await skill(root, "伏笔回收", "name: 伏笔回收术\ndescription: 提醒埋线与收线");
    const refs = await scanSkills(root, "global");
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({
      id: "global:伏笔回收",
      source: "global",
      dirName: "伏笔回收",
      displayName: "伏笔回收术",
      description: "提醒埋线与收线",
      relPath: `伏笔回收/${SKILL_FILE_NAME}`
    });
  });

  it("stage / appliesTo 的列表形状：YAML 列表与单值都收成字符串数组", async () => {
    const root = await tmp();
    await skill(root, "a", "name: A\nstage:\n  - 构思\n  - 正文\nappliesTo: chapters");
    await skill(root, "b", "name: B\nstage: 大纲\nappliesTo:\n  - outline");
    const byDir = new Map((await scanSkills(root, "global")).map((r) => [r.dirName, r]));
    expect(byDir.get("a")?.stages).toEqual(["构思", "正文"]);
    expect(byDir.get("a")?.appliesTo).toEqual(["chapters"]);
    expect(byDir.get("b")?.stages).toEqual(["大纲"]);
    expect(byDir.get("b")?.appliesTo).toEqual(["outline"]);
  });

  it("CRLF 写的 SKILL.md 照样认得出 frontmatter（Windows 上写的大概率是 CRLF）", async () => {
    // 2026-10-17 真机撞出（台账 §一百一十二）：CRLF 的 SKILL.md 旧实现整个 frontmatter 不认，
    // 显示名落回目录名、stage / appliesTo 全空 ⇒ 推荐条的两路硬信号失效。
    const root = await tmp();
    const full = path.join(root, "crlf");
    await mkdir(full, { recursive: true });
    await writeFile(
      path.join(full, SKILL_FILE_NAME),
      "---\r\nname: 伏笔收束\r\nstage: 正文\r\nappliesTo: chapter\r\n---\r\n\r\n说明一句。\r\n",
      "utf8"
    );
    const [ref] = await scanSkills(root, "global");
    expect(ref?.displayName).toBe("伏笔收束");
    expect(ref?.stages).toEqual(["正文"]);
    expect(ref?.appliesTo).toEqual(["chapter"]);
    expect(ref?.description).toBe("说明一句。");
  });

  it("没有 name / description 时退回目录名与正文首段，卡上不留空壳（标题行不算说明）", async () => {
    const root = await tmp();
    await skill(root, "无名氏", "", "## 标题行\n这一行是说明。\n- 这是要点。\n");
    const [ref] = await scanSkills(root, "global");
    expect(ref?.displayName).toBe("无名氏");
    expect(ref?.description).toBe("这一行是说明。 这是要点。");
  });

  it("坏技能只跳自己：没有 SKILL.md 的目录、点文件、隐藏目录都不进表", async () => {
    const root = await tmp();
    await skill(root, "好的", "name: 好的");
    await mkdir(path.join(root, "空的"), { recursive: true });
    await writeFile(path.join(root, "散file.md"), "x", "utf8");
    await mkdir(path.join(root, ".git"), { recursive: true });
    const refs = await scanSkills(root, "global");
    expect(refs.map((r) => r.dirName)).toEqual(["好的"]);
  });

  it("目录根本不存在 ⇒ 回空表，不抛：技能库空着是常态不是错误", async () => {
    const root = await tmp();
    await expect(scanSkills(path.join(root, "没有这个目录"), "global")).resolves.toEqual([]);
  });
});

describe("mergeSkillRefs", () => {
  const ref = (source: "global" | "book", dirName: string): SkillRef => ({
    id: `${source}:${dirName}`,
    source,
    dirName,
    displayName: dirName,
    description: "",
    stages: [],
    appliesTo: [],
    relPath: `${dirName}/${SKILL_FILE_NAME}`
  });

  it("同名时书内优先（用户在自己书里写的那份更贴这本书）", () => {
    const merged = mergeSkillRefs([ref("global", "伏笔")], [ref("book", "伏笔")]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.source).toBe("book");
  });

  it("不同名两份都在，且按目录名排序", () => {
    const merged = mergeSkillRefs([ref("global", "b")], [ref("book", "a")]);
    expect(merged.map((r) => r.dirName)).toEqual(["a", "b"]);
  });
});

describe("readSkillFile · 读取守卫三条", () => {
  it("形状对就读得到，truncated 为假", async () => {
    const root = await tmp();
    await skill(root, "伏笔", "name: 伏笔", "内容。\n");
    const got = await readSkillFile(root, `伏笔/${SKILL_FILE_NAME}`);
    expect(got.truncated).toBe(false);
    expect(got.content).toContain("内容。");
  });

  it("形状不对一律中文拒：超过三层的子路径 / 脚本扩展名 / 绝对路径 / ..", async () => {
    const root = await tmp();
    await skill(root, "伏笔", "name: 伏笔");
    // 2026-12-12 改判两次：`a/b/SKILL.md` 与 `伏笔/readme.md` 先被放行（附属文件的形状）；
    // 同一天拿真包试过之后 `a/b/c/…`（三层）也放行了——SkillHub 的包就是
    // `references/genres/xianxia.md` 这个深度，不放行等于整棵类目目录丢掉。
    // 拒的那一侧剩下：超过三层的子路径、白名单外的扩展名、绝对路径、穿越。
    const bad = [
      `a/b/c/d/${SKILL_FILE_NAME}`,
      "伏笔/scripts/run.js",
      "伏笔/install.ps1",
      "伏笔/../伏笔/SKILL.md",
      `${SKILL_FILE_NAME}`,
      path.join(root, "伏笔", SKILL_FILE_NAME),
      "伏笔/"
    ];
    for (const relPath of bad) {
      await expect(readSkillFile(root, relPath)).rejects.toThrow(/技能路径/);
    }
  });

  it("附属文件读得到：<目录>/references/a.md（子路径两层），SKILL.md 的旧路不变", async () => {
    const root = await tmp();
    await skill(root, "伏笔", "name: 伏笔", "正文。\n");
    const refs = path.join(root, "伏笔", "references");
    await mkdir(refs, { recursive: true });
    await writeFile(path.join(refs, "checklist.md"), "清单一条。\n", "utf8");
    await writeFile(path.join(root, "伏笔", "notes.txt"), "随手记。\n", "utf8");

    expect((await readSkillFile(root, `伏笔/${SKILL_FILE_NAME}`)).content).toContain("正文。");
    const got = await readSkillFile(root, "伏笔/references/checklist.md");
    expect(got.relPath).toBe("伏笔/references/checklist.md");
    expect(got.content).toBe("清单一条。\n");
    expect(got.truncated).toBe(false);
    expect((await readSkillFile(root, "伏笔/notes.txt")).content).toBe("随手记。\n");
  });

  it("附属文件也走同一条越界守卫：怎么拼都不许出技能目录", async () => {
    const root = await tmp();
    await skill(root, "伏笔", "name: 伏笔");
    const bad = [
      "../secrets.md",
      "伏笔/../../secrets.md",
      "伏笔/..\\..\\secrets.md",
      "/etc/passwd.md",
      "C:/windows/a.md"
    ];
    for (const relPath of bad) {
      await expect(readSkillFile(root, relPath)).rejects.toThrow(/技能路径/);
    }
  });

  it("符号链接把 SKILL.md 指到目录外 ⇒ 拒绝（形状对也不放行）", async () => {
    const root = await tmp();
    const outside = await tmp();
    await writeFile(path.join(outside, "secret.md"), "不该被读到", "utf8");
    const dir = path.join(root, "越界");
    await mkdir(dir, { recursive: true });
    try {
      await symlink(path.join(outside, "secret.md"), path.join(dir, SKILL_FILE_NAME));
    } catch {
      // Windows 未开开发者模式时建不了符号链接（EPERM）。守卫本身是 realpath 那一行，
      // 这里跳过的只是「造得出软链」这个前提，跳过要说清楚而不是静默通过。
      return;
    }
    // 沙箱里有软链 shim：symlink() 不报错但也**没真建出符号链接**（lstat 认不出 S_IFLNK）。
    // 那种环境下这条守卫读到的是书里的普通文件，「读得到」反而是对的——断言在这儿只会假红。
    // 真链在不在，lstat 一眼可辨：不在就说明这一条在本机没验到（与 ipc-guard 同款口径）。
    const { lstat } = await import("node:fs/promises");
    const st = await lstat(path.join(dir, SKILL_FILE_NAME));
    if (!st.isSymbolicLink()) {
      console.warn("[环境噪音] symlink() 静默没建出真软链（shim），软链越界那条没验到");
      return;
    }
    await expect(readSkillFile(root, `越界/${SKILL_FILE_NAME}`)).rejects.toThrow(/技能路径越界/);
  });

  it("超过 64 KB ⇒ 截断并标 truncated，且截在字符边界上不留半个字", async () => {
    const root = await tmp();
    const huge = "字".repeat(Math.ceil((SKILL_CONTENT_MAX_BYTES * 2) / 3));
    await skill(root, "大", "name: 大", huge);
    const got = await readSkillFile(root, `大/${SKILL_FILE_NAME}`);
    expect(got.truncated).toBe(true);
    expect(got.content).not.toContain("�");
    expect(Buffer.byteLength(got.content, "utf8")).toBeLessThanOrEqual(SKILL_CONTENT_MAX_BYTES);
  });

  it("读不到的文件给一句中文，不把 ENOENT 抛给渲染层", async () => {
    const root = await tmp();
    await expect(readSkillFile(root, `没有/${SKILL_FILE_NAME}`)).rejects.toThrow(
      `读不到这份技能：没有/${SKILL_FILE_NAME}`
    );
  });
});

describe("listSkillFiles · 附属文件清单", () => {
  it("只列 SKILL.md 之外的文本文件，路径相对技能根、可直接回填给 readSkillFile", async () => {
    const root = await tmp();
    await skill(root, "伏笔", "name: 伏笔");
    await mkdir(path.join(root, "伏笔", "references"), { recursive: true });
    await writeFile(path.join(root, "伏笔", "references", "a.md"), "甲", "utf8");
    await writeFile(path.join(root, "伏笔", "references", "b.yaml"), "乙", "utf8");
    await writeFile(path.join(root, "伏笔", "notes.txt"), "丙", "utf8");

    const files = await listSkillFiles(root, "伏笔");
    expect(files).toEqual(["伏笔/notes.txt", "伏笔/references/a.md", "伏笔/references/b.yaml"]);
    // 清单里的每一条都必须真读得到——清单与读的口径是同一份判据，不一致就会「说了却没有」。
    for (const relPath of files) {
      await expect(readSkillFile(root, relPath)).resolves.toBeTruthy();
    }
  });

  it("脚本、可执行、超深目录、点目录与非文本扩展名都不进清单", async () => {
    const root = await tmp();
    await skill(root, "伏笔", "name: 伏笔");
    const dir = path.join(root, "伏笔");
    // 2026-12-12 第二次改判：`references/deep/x.md`（三层）现在合法（SkillHub 的真包就是这个深度），
    // 所以夹具往下再挖一层，用四层来守「有上限」这件事。
    await mkdir(path.join(dir, "references", "deep", "more"), { recursive: true });
    await writeFile(path.join(dir, "references", "deep", "more", "x.md"), "太深了", "utf8");
    await mkdir(path.join(dir, ".git"), { recursive: true });
    await writeFile(path.join(dir, ".git", "config.md"), "点目录", "utf8");
    await writeFile(path.join(dir, "run.js"), "alert(1)", "utf8");
    await writeFile(path.join(dir, "tool.exe"), "MZ", "utf8");

    expect(await listSkillFiles(root, "伏笔")).toEqual([]);
  });

  it("技能目录不存在 / 目录名带路径 ⇒ 空表，不抛", async () => {
    const root = await tmp();
    await expect(listSkillFiles(root, "没有这个技能")).resolves.toEqual([]);
    await expect(listSkillFiles(root, "../etc")).resolves.toEqual([]);
  });
});

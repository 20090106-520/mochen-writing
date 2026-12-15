import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSkillRemoteService,
  type FetchLike,
  type FetchResponseLike
} from "./skill-remote-service.js";

/**
 * 在线技能源的主进程用例（2026-11-10）。
 *
 * 【为什么注入 fetch 而不是打真网】
 * 这一层要验的是**判定**：列出来的是哪些、取不到时回退到哪儿、同名时是不是真的不覆盖。
 * 打真网会让用例随 GitHub 的限流与网络抖动红绿不定，那是最没有信息量的红。
 * 注入一个按 url 分派的假 fetch，三种失败路径（接口错、raw 不可达、镜像可达）都能精确构造。
 */

let root = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-skill-remote-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function reply(body: string, status = 200): FetchResponseLike {
  return { ok: status >= 200 && status < 300, status, text: async () => body };
}

/** 一份带 frontmatter 的上游正文。 */
const UPSTREAM_MD = [
  "---",
  "name: 文档共创",
  "description: 和你一起把文档写出来",
  "stage: 正文",
  "---",
  "",
  "先问清楚要写给谁看。",
  ""
].join("\n");

function service(handler: (url: string) => Promise<FetchResponseLike>) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = (url) => {
    calls.push(url);
    return handler(url);
  };
  return {
    calls,
    service: createSkillRemoteService({
      dirOf: (source) => (source === "global" ? root : null),
      fetchImpl
    })
  };
}

describe("list：从仓库树里找出带 SKILL.md 的那些目录", () => {
  it("只有含 SKILL.md 的目录进列表，并带上可直接点开的地址", async () => {
    const { service: remote } = service(async (url) => {
      if (url.includes("/git/trees/")) {
        return reply(
          JSON.stringify({
            tree: [
              { path: "skills/docx/SKILL.md" },
              { path: "skills/docx/scripts/a.py" },
              { path: "skills/pdf/SKILL.md" },
              { path: "README.md" }
            ]
          })
        );
      }
      return reply("{}", 404);
    });
    const result = await remote.list("https://github.com/o/r/tree/main/skills");
    expect(result.listed).toBe(true);
    expect(result.entries.map((one) => one.label)).toEqual(["docx", "pdf"]);
    expect(result.entries[0]!.url).toBe("https://github.com/o/r/tree/main/skills/docx");
    expect(result.entries.every((one) => one.installed === false)).toBe(true);
  });

  it("地址里没写分支时先问仓库默认分支——否则列得出来、点开却取不到正文", async () => {
    const { calls, service: remote } = service(async (url) => {
      if (url === "https://api.github.com/repos/o/r") return reply('{"default_branch":"trunk"}');
      if (url.includes("/git/trees/trunk?")) return reply('{"tree":[{"path":"x/SKILL.md"}]}');
      return reply("{}", 404);
    });
    const result = await remote.list("https://github.com/o/r");
    expect(result.listed).toBe(true);
    expect(result.entries[0]!.url).toContain("/tree/trunk/x");
    expect(calls.some((one) => one.endsWith("/repos/o/r"))).toBe(true);
  });

  it("一条都没有时说清是「这里没有 SKILL.md」，而不是空表了事", async () => {
    const { service: remote } = service(async () => reply('{"tree":[]}'));
    const result = await remote.list("https://github.com/o/r/tree/main/x");
    expect(result.listed).toBe(true);
    expect(result.entries).toEqual([]);
    expect(result.notice).toContain("SKILL.md");
  });

  it("网络/接口错时 listed=false，并把理由交回去", async () => {
    const { service: remote } = service(async () =>
      reply('{"message":"API rate limit exceeded"}', 403)
    );
    const result = await remote.list("https://github.com/o/r");
    expect(result.listed).toBe(false);
    expect(result.notice).toContain("403");
  });

  it("非 https 地址在解析这一步就拒，不发任何请求", async () => {
    const { calls, service: remote } = service(async () => reply("{}"));
    const result = await remote.list("file:///C:/secrets");
    expect(result.listed).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("preview：正文按需取，缺 frontmatter 就补一层", () => {
  it("contents 接口给 base64 时直接用，解析出名字与说明", async () => {
    const { service: remote } = service(async (url) => {
      if (url.includes("/contents/")) {
        return reply(
          JSON.stringify({
            name: "SKILL.md",
            encoding: "base64",
            content: Buffer.from(UPSTREAM_MD, "utf8").toString("base64")
          })
        );
      }
      return reply("{}", 404);
    });
    const preview = await remote.preview("https://github.com/o/r/tree/main/skills/docx");
    expect(preview.ok).toBe(true);
    expect(preview.displayName).toBe("文档共创");
    expect(preview.description).toBe("和你一起把文档写出来");
    expect(preview.stages).toEqual(["正文"]);
    expect(preview.synthesized).toBe(false);
    expect(preview.skillMd).toContain("先问清楚要写给谁看。");
  });

  it("contents 挂了就回退 raw，再挂就回退镜像——并把实际取到的地址报出来", async () => {
    const { service: remote } = service(async (url) => {
      if (url.includes("api.github.com")) return reply('{"message":"boom"}', 500);
      if (url.startsWith("https://raw.githubusercontent.com")) throw new Error("ENOTFOUND");
      if (url.startsWith("https://ghproxy.net/")) {
        return reply(`---\nname: 镜像来的\ndescription: 从镜像取到\n---\n\n正文\n`);
      }
      return reply("{}", 404);
    });
    const preview = await remote.preview("https://github.com/o/r/blob/main/skills/x/SKILL.md");
    expect(preview.ok).toBe(true);
    expect(preview.displayName).toBe("镜像来的");
    expect(preview.fetchedFrom.startsWith("https://ghproxy.net/")).toBe(true);
  });

  it("三条路都不通时给一句能照做的中文，不返回半截预览", async () => {
    const { service: remote } = service(async () => {
      throw new Error("ECONNREFUSED");
    });
    const preview = await remote.preview("https://github.com/o/r/tree/main/skills/x");
    expect(preview.ok).toBe(false);
    expect(preview.notice).toContain("ECONNREFUSED");
    expect(preview.skillMd).toBe("");
  });

  it("上游没有 frontmatter 时补一层，并如实说补过", async () => {
    const { service: remote } = service(async () => reply("这是一段没有围栏的说明。\n"));
    const preview = await remote.preview(
      "https://raw.githubusercontent.com/o/r/main/skills/my-skill/SKILL.md"
    );
    expect(preview.ok).toBe(true);
    expect(preview.synthesized).toBe(true);
    expect(preview.skillMd.startsWith("---\nname: my-skill")).toBe(true);
    expect(preview.notice).toContain("frontmatter");
  });
});

describe("install：只写全局目录，同名绝不覆盖", () => {
  async function previewOk() {
    return service(async (url) => {
      if (url.includes("/contents/")) {
        return reply(
          JSON.stringify({
            encoding: "base64",
            content: Buffer.from(UPSTREAM_MD, "utf8").toString("base64")
          })
        );
      }
      return reply("{}", 404);
    });
  }

  it("装出来的文件与预览里那份逐字一致", async () => {
    const { service: remote } = await previewOk();
    const url = "https://github.com/o/r/tree/main/skills/docx";
    const preview = await remote.preview(url);
    const result = await remote.install(url);
    expect(result.ok).toBe(true);
    const written = await readFile(path.join(root, preview.dirName, "SKILL.md"), "utf8");
    expect(written).toBe(preview.skillMd);
  });

  it("已经装过就拒，且盘上那份一个字节都不动", async () => {
    const { service: remote } = await previewOk();
    const url = "https://github.com/o/r/tree/main/skills/docx";
    const preview = await remote.preview(url);
    const dir = path.join(root, preview.dirName);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "SKILL.md"), "我自己改过的那份", "utf8");

    const result = await remote.install(url);
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("已经装过");
    expect(await readFile(path.join(dir, "SKILL.md"), "utf8")).toBe("我自己改过的那份");
  });

  it("全局目录没配好时不写盘，也不装作成功", async () => {
    const remote = createSkillRemoteService({
      dirOf: () => null,
      fetchImpl: async () => reply("{}", 404)
    });
    const result = await remote.install("https://github.com/o/r/tree/main/skills/x");
    expect(result.ok).toBe(false);
  });
});

describe("SkillHub 技能源：榜单 / 折叠 frontmatter / 参考附件（2026-12-15）", () => {
  const PAGE = "https://skillhub.cn/skills/user_x/novel-deai";
  const FOLDED_MD = [
    "---",
    "name: novel-deai",
    "slug: novel-deai",
    "displayName: 小说去AI味",
    "description: >-",
    "  第一行说明",
    "  第二行说明",
    "stage:",
    "  - 正文",
    "appliesTo: 正文、大纲",
    "---",
    "",
    "# 标题",
    "",
    "正文原样。",
    ""
  ].join("\n");

  function hubHandler(overrides: { failExtra?: boolean } = {}) {
    return async (url: string): Promise<FetchResponseLike> => {
      if (url.startsWith("https://api.skillhub.cn/api/skills?")) {
        return reply(
          JSON.stringify({
            data: {
              skills: [
                { name: "小说去AI味", slug: "novel-deai", namespace: { handle: "user_x" } },
                { name: "小说评分", slug: "novel-eval", ownerName: "user_y" }
              ]
            }
          })
        );
      }
      if (url.includes("/files")) {
        return reply(
          JSON.stringify({
            count: 5,
            files: [
              { path: "SKILL.md", size: FOLDED_MD.length },
              { path: "references/a.md", size: 12 },
              { path: "scripts/run.py", size: 10 },
              { path: "../evil.md", size: 10 },
              { path: "references/big.md", size: 999999 }
            ]
          })
        );
      }
      if (url.includes("/file?path=references/a.md")) {
        if (overrides.failExtra === true) throw new Error("boom");
        return reply("参考内容\n");
      }
      if (url.includes("/file?path=SKILL.md")) return reply(FOLDED_MD);
      if (url.includes("/api/v1/skills/novel-deai?")) {
        return reply(
          JSON.stringify({
            skill: { displayName: "小说去AI味以及过审", summary_zh: "详情里的说明" }
          })
        );
      }
      return reply("{}", 404);
    };
  }

  it("SkillHub 技能榜预设：把榜单条目映射成可点开的技能页地址", async () => {
    const { service: remote } = service(hubHandler());
    const result = await remote.list("skillhub-novel");
    expect(result.listed).toBe(true);
    expect(result.entries.map((one) => one.label)).toEqual(["小说去AI味", "小说评分"]);
    expect(result.entries[0]).toMatchObject({
      url: "https://skillhub.cn/skills/user_x/novel-deai",
      path: "user_x/novel-deai",
      dirName: "novel-deai",
      installed: false
    });
    expect(result.entries[1]!.url).toBe("https://skillhub.cn/skills/user_y/novel-eval");
  });

  it("粘一个 SkillHub 技能页地址：列出一条候选，地址归一成规范页链", async () => {
    const { service: remote } = service(hubHandler());
    const result = await remote.list("https://skillhub.cn/skills/user_x/novel-deai?from=share");
    expect(result.listed).toBe(true);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]!.url).toBe(PAGE);
  });

  it("折叠块 frontmatter 被规范成单行四格，正文原样保留", async () => {
    const { service: remote } = service(hubHandler());
    const preview = await remote.preview(PAGE);
    expect(preview.ok).toBe(true);
    expect(preview.displayName).toBe("小说去AI味");
    expect(preview.description).toContain("第一行说明");
    expect(preview.description).toContain("第二行说明");
    expect(preview.stages).toEqual(["正文"]);
    expect(preview.appliesTo).toEqual(["正文", "大纲"]);
    expect(preview.synthesized).toBe(false);
    expect(preview.skillMd.startsWith("---\nname: 小说去AI味\n")).toBe(true);
    expect(preview.skillMd).not.toContain(">-");
    expect(preview.skillMd).toContain("# 标题\n\n正文原样。");
    expect(preview.notice).toContain("frontmatter");
  });

  it("SkillHub 插件页不是技能地址：预览直接拒并说清", async () => {
    const { service: remote } = service(hubHandler());
    const preview = await remote.preview("https://skillhub.cn/plugins/o/n");
    expect(preview.ok).toBe(false);
    expect(preview.notice).toContain("技能页地址");
  });

  it("装进来时带上参考文档，脚本与越界/超限文件不收且如实计数", async () => {
    const { service: remote } = service(hubHandler());
    const preview = await remote.preview(PAGE);
    const result = await remote.install(PAGE);
    expect(result.ok).toBe(true);
    expect(result.notice).toContain("3 个非文本或超限文件未收");
    expect(result.notice).toContain("2 个文件");
    expect(await readFile(path.join(root, "novel-deai", "SKILL.md"), "utf8")).toBe(preview.skillMd);
    expect(await readFile(path.join(root, "novel-deai", "references", "a.md"), "utf8")).toBe(
      "参考内容\n"
    );
    await expect(
      readFile(path.join(root, "novel-deai", "scripts", "run.py"), "utf8")
    ).rejects.toThrow();
  });

  it("同名目录已存在就拒装，原文件不动", async () => {
    const { service: remote } = service(hubHandler());
    const dir = path.join(root, "novel-deai");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "SKILL.md"), "我自己改过的那份", "utf8");
    const result = await remote.install(PAGE);
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("已经装过");
    expect(await readFile(path.join(dir, "SKILL.md"), "utf8")).toBe("我自己改过的那份");
  });

  it("参考文档取失败时整份不落盘（不留半截技能）", async () => {
    const { service: remote } = service(hubHandler({ failExtra: true }));
    const result = await remote.install(PAGE);
    expect(result.ok).toBe(false);
    expect(result.notice).toContain("参考文档");
    await expect(readFile(path.join(root, "novel-deai", "SKILL.md"), "utf8")).rejects.toThrow();
  });
});

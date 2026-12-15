import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { scanBook } from "@mochen/fs-store";
import {
  type AgentProfile,
  type BibleEntry,
  type BibleProposal,
  type DocRef,
  type EditProposal,
  type PermissionMode
} from "@mochen/contracts";
import { createDocToolHost } from "./doc-tools-host.js";
import type { WebSearchResult } from "./web-search.js";
import { WebSearchError } from "./web-search.js";
import { WebReadError, type WebReadOutcome } from "./web-read.js";

let root = "";
let docs: DocRef[] = [];
const CHAPTER = "chapters/01-开局.md";
const CHAPTER_TEXT = "第一段\n雾从海面涌上来。\n第三段\n雾又从海面涌上来。\n";
// 书外的真文件：路径尾巴和可写目录同形（chapters/*.md），且真实可读——
// 用它把「绝对路径的拒」钉成「既没进提案管道（baselines 空）、也没被改写（末尾再读一次）」，
// 而不是只对着一个不存在的路径形状自说自话。
let outsideRoot = "";
const OUTSIDE_REL = "chapters/01-开局.md";
const OUTSIDE_TEXT = "盘外之书：这段正文不属于本书，host 永远不该读到它。\n";
let collected: EditProposal[] = [];
let baselines: string[] = [];
/** 设定提案（2026-11-20）：独立回调，与正文提案分开收。 */
let bibleCollected: BibleProposal[] = [];
/** 设定库现状（2026-12-05 去重用）：默认空库，用例自己往里放条目。 */
let library: BibleEntry[] = [];
let mode: PermissionMode = "read-only";
// P0-1：这一轮档案。null = 不传，走 ToolContext 的既有兜底（主笔），既有用例一字不动。
let profile: AgentProfile | null = null;
// web_search 的假实现按用例换装：默认空手而归；要测失败就置 webSearchError / webSearchRawError。
let webSearchResults: WebSearchResult[] = [];
let webSearchAttempted = 1;
let webSearchError: string | null = null;
let webSearchErrorKind: "unavailable" | "empty" = "unavailable";
/** 非 WebSearchError 的异常（模拟将来有人在源链里 new Error("fetch failed")）。 */
let webSearchRawError: Error | null = null;
// web_read 的假实现同理（2026-10-11）。
let webReadOutcome: WebReadOutcome | null = null;
let webReadError: WebReadError | null = null;
let webReadRawError: Error | null = null;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "mochen-host-"));
  await mkdir(path.join(root, "chapters"), { recursive: true });
  await mkdir(path.join(root, "characters"), { recursive: true });
  await writeFile(path.join(root, CHAPTER), CHAPTER_TEXT, "utf8");
  await writeFile(path.join(root, "characters", "李深.md"), "身份：守闸人\n", "utf8");
  docs = await scanBook(root);
  outsideRoot = await mkdtemp(path.join(tmpdir(), "mochen-outside-"));
  await mkdir(path.join(outsideRoot, "chapters"), { recursive: true });
  await writeFile(path.join(outsideRoot, OUTSIDE_REL), OUTSIDE_TEXT, "utf8");
});
beforeEach(async () => {
  await writeFile(path.join(root, ...CHAPTER.split("/")), CHAPTER_TEXT, "utf8");
  collected = [];
  baselines = [];
  bibleCollected = [];
  library = [];
  mode = "read-only";
  profile = null;
  webSearchResults = [];
  webSearchAttempted = 1;
  webSearchError = null;
  webSearchErrorKind = "unavailable";
  webSearchRawError = null;
  webReadOutcome = null;
  webReadError = null;
  webReadRawError = null;
});

/** 传 `false` 时**不**接设定提案回调：模拟「这一轮没接上通道」那支。 */
function host(withBible = true) {
  return createDocToolHost({
    root: () => root,
    docs: () => docs,
    context: () => ({
      docRelPath: CHAPTER,
      permissionMode: mode,
      workMode: "act",
      ...(profile === null ? {} : { profile })
    }),
    onProposal: (proposal, baseline) => {
      collected.push(proposal);
      baselines.push(baseline);
    },
    ...(withBible
      ? {
          onBibleProposal: (proposal: BibleProposal) => {
            bibleCollected.push(proposal);
          },
          // 设定库现状（2026-12-05）：propose_bible 拿它查「库里是不是已经有这条」。
          bible: async () => library
        }
      : {}),
    newId: (() => {
      let n = 0;
      return () => `p${(n += 1)}`;
    })(),
    now: () => "2026-10-01T08:00:00.000Z",
    webSearch: async () => {
      if (webSearchRawError !== null) throw webSearchRawError;
      if (webSearchError !== null) throw new WebSearchError(webSearchError, webSearchErrorKind);
      return {
        sourceId: "test",
        sourceLabel: "测试源",
        results: webSearchResults,
        attempted: webSearchAttempted,
        skipped: [],
        deduped: 0
      };
    },
    webRead: async () => {
      if (webReadRawError !== null) throw webReadRawError;
      if (webReadError !== null) throw webReadError;
      return webReadOutcome as WebReadOutcome;
    }
  });
}

describe("read_doc / list_docs / search_docs", () => {
  it("read_doc 返回全文与字数", async () => {
    const out = await host().call("read_doc", { doc: CHAPTER });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("雾从海面涌上来。");
    expect(out.proposals).toEqual([]);
  });

  it("长文按 6000 字截断并说明被截断", async () => {
    await writeFile(path.join(root, ...CHAPTER.split("/")), "雾".repeat(9000), "utf8");
    const out = await host().call("read_doc", { doc: CHAPTER });
    expect(out.text).toContain("已截断");
    expect(out.text.length).toBeLessThan(9000);
  });

  it("恰好 6000 字是边界：不截断、原样返回全文", async () => {
    await writeFile(path.join(root, ...CHAPTER.split("/")), "雾".repeat(6000), "utf8");
    const out = await host().call("read_doc", { doc: CHAPTER });
    expect(out.ok).toBe(true);
    expect(out.text).not.toContain("已截断");
    expect(out.text).toBe("雾".repeat(6000));
  });

  it("read_doc 可按行接着读：from + lines 只给这一段，头部写明行范围", async () => {
    const body = Array.from({ length: 60 }, (_, i) => `第${i + 1}行`).join("\n");
    await writeFile(path.join(root, ...CHAPTER.split("/")), body, "utf8");
    const out = await host().call("read_doc", { doc: CHAPTER, from: 51, lines: 10 });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("第 51–60 行（共 60 行）");
    expect(out.text).toContain("第51行");
    expect(out.text).toContain("第60行");
    expect(out.text).not.toContain("第50行");
    expect(out.text).not.toContain("第61行");
  });

  it("from 超出总行数时给中文拒绝并报总行数", async () => {
    const body = Array.from({ length: 60 }, (_, i) => `第${i + 1}行`).join("\n");
    await writeFile(path.join(root, ...CHAPTER.split("/")), body, "utf8");
    const out = await host().call("read_doc", { doc: CHAPTER, from: 999 });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("超出范围");
    expect(out.text).toContain("60 行");
  });

  it("长文 + from 被截断时，提示从哪一行接着读", async () => {
    await writeFile(path.join(root, ...CHAPTER.split("/")), "雾".repeat(9000), "utf8");
    const out = await host().call("read_doc", { doc: CHAPTER, from: 1 });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("已截断");
    expect(out.text).toContain("from=");
  });

  it("未知路径给出可读错误并提示可用清单", async () => {
    const out = await host().call("read_doc", { doc: "chapters/不存在.md" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("读不到");
  });

  it("list_docs 按类型过滤", async () => {
    const all = await host().call("list_docs", {});
    const characters = await host().call("list_docs", { kind: "character" });
    expect(all.text).toContain(CHAPTER);
    expect(characters.text).toContain("characters/李深.md");
    expect(characters.text).not.toContain(CHAPTER);
  });
});

describe("check_vitality（2026-12-05：写完自查的只读读数）", () => {
  it("不带参数就量当前章：给活性三枚与质感三枚读数、声明只作相对比较，一个提案都不生成", async () => {
    const out = await host().call("check_vitality", {});
    expect(out.ok).toBe(true);
    expect(out.text).toContain("活性自查");
    expect(out.text).toContain(CHAPTER);
    expect(out.text).toContain("字串熵");
    expect(out.text).toContain("句长突发度");
    expect(out.text).toContain("字多样性");
    // 2026-12-05 补质感三枚：段落错落 + 具体性（只出读数，不设及格线）。
    expect(out.text).toContain("段落长度突发度");
    expect(out.text).toContain("模糊限定词密度");
    expect(out.text).toContain("身体与数字锚点密度");
    // 2026-12-05 补密度两枚：解释性起手 + 交代性连接词（只量引号外的叙述，不设及格线）。
    expect(out.text).toContain("解释性起手密度");
    expect(out.text).toContain("交代性连接词密度");
    // 2026-12-05 补声音两枚：对白与叙述的句长差 + 对白里的书面连接词（只量引号内，不设及格线）。
    expect(out.text).toContain("对白与叙述句长差");
    expect(out.text).toContain("对白书面连接词密度");
    expect(out.text).toContain("只作相对比较");
    // 只读：不进提案管道、不碰盘。
    expect(out.proposals).toEqual([]);
    expect(collected).toEqual([]);
    expect(bibleCollected).toEqual([]);
  });

  it("给 text 就量那段文字，给 doc 就量那份文稿", async () => {
    const given = await host().call("check_vitality", { text: "他来了。她没抬头。灯芯爆了一下。" });
    expect(given.ok).toBe(true);
    expect(given.text).toContain("你给的这段文字");
    const doc = await host().call("check_vitality", { doc: CHAPTER });
    expect(doc.ok).toBe(true);
    expect(doc.text).toContain(CHAPTER);
  });

  it("非法路径与读不到的文稿都当场拒绝，不编读数", async () => {
    const bad = await host().call("check_vitality", { doc: "../outside/chapters/01-开局.md" });
    expect(bad.ok).toBe(false);
    expect(bad.text).toContain("非法路径");
    const missing = await host().call("check_vitality", { doc: "chapters/99-没有.md" });
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain("读不到");
  });

  it("只给空白的 text 视同没给：照样量当前章；空白文稿不量", async () => {
    const out = await host().call("check_vitality", { text: "   " });
    expect(out.ok).toBe(true);
    expect(out.text).toContain(CHAPTER);
    await writeFile(path.join(root, "chapters", "03-空章.md"), "  \n", "utf8");
    const empty = await host().call("check_vitality", { doc: "chapters/03-空章.md" });
    expect(empty.ok).toBe(false);
    expect(empty.text).toContain("没有量");
  });

  it("量一段外来文字时，本书已完稿章节进对比区间，并说清长度偏差", async () => {
    const out = await host().call("check_vitality", {
      text: Array.from({ length: 30 }, (_, i) => `第${i + 1}句，长短不一的一句。`).join("\n")
    });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("本书已完稿正文（1 章）");
    expect(out.text).toContain("随文本变长而偏高");
  });
});

describe("propose_bible（2026-11-20：模型提出新设定，等用户批准）", () => {
  const args = {
    type: "character",
    title: "阿雾",
    content: "雾里出现的摆渡人，说话像潮水。",
    why: "第七章要她开口，设定库里还没有她。"
  };

  it("生成一条设定提案并交回调，回执说明「还没写进设定库」", async () => {
    const out = await host().call("propose_bible", args);
    expect(out.ok).toBe(true);
    expect(out.text).toContain("等待用户批准");
    expect(out.text).toContain("人物");
    expect(bibleCollected).toHaveLength(1);
    expect(bibleCollected[0]).toMatchObject({
      type: "character",
      title: "阿雾",
      content: args.content,
      why: args.why
    });
    // 设定提案不碰正文：正文那条收集器必须空着。
    expect(collected).toEqual([]);
  });

  it("只读档也能提（提案不落盘），但通道没接上时给中文拒绝", async () => {
    mode = "read-only";
    const out = await host().call("propose_bible", args);
    expect(out.ok).toBe(true);
    const bare = host(false);
    const denied = await bare.call("propose_bible", args);
    expect(denied.ok).toBe(false);
    expect(denied.text).toContain("设定提案通道");
  });

  it("作者立场（2026-12-05）走同一条通道：type=stance 能提，回执带中文类名", async () => {
    const out = await host().call("propose_bible", {
      type: "stance",
      title: "对权力的看法",
      content: "我站在被抢的人一边。",
      why: "这本书的立场还没记下来，批准后每一轮都会自动带上。"
    });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("作者立场");
    expect(bibleCollected.at(-1)).toMatchObject({ type: "stance", title: "对权力的看法" });
  });

  it("库里已有同名同类的条目 → 不重复提案（2026-12-05），要改就在面板里改", async () => {
    library = [
      {
        id: "b1",
        type: "stance",
        title: "对权力的看法",
        content: "我站在被抢的人一边。",
        createdAt: 1,
        updatedAt: 1,
        tags: []
      }
    ];
    const same = await host().call("propose_bible", {
      type: "stance",
      title: "对权力的看法",
      content: "换个说法再提一遍。",
      why: "我以为还没记。"
    });
    expect(same.ok).toBe(false);
    expect(same.text).toContain("设定库里已经有");
    expect(same.text).toContain("作者立场");
    expect(bibleCollected).toEqual([]);
    // 同名不同类、已归档的条目都不算撞车：只按「类型:名称」这一把键判。
    const other = await host().call("propose_bible", {
      type: "character",
      title: "对权力的看法",
      content: "一个名字恰好叫这个的人物。",
      why: "新人物。"
    });
    expect(other.ok).toBe(true);
    expect(bibleCollected).toHaveLength(1);
  });

  it("类型不在四类里、标题或理由为空都当场拒绝", async () => {
    const badType = await host().call("propose_bible", { ...args, type: "item" });
    expect(badType.ok).toBe(false);
    expect(badType.text).toContain("人物");
    const noTitle = await host().call("propose_bible", { ...args, title: "  " });
    expect(noTitle.ok).toBe(false);
    const noWhy = await host().call("propose_bible", { ...args, why: "" });
    expect(noWhy.ok).toBe(false);
    expect(bibleCollected).toEqual([]);
  });

  it("人物提案带上语言指纹两格（2026-12-05），别的类型带了会在回执里说明没带", async () => {
    const out = await host().call("propose_bible", {
      ...args,
      voice: "  句子短，急起来会打断人  ",
      taboo: "绝不会说「对不起」"
    });
    expect(out.ok).toBe(true);
    expect(bibleCollected.at(-1)).toMatchObject({
      type: "character",
      // 去首尾空白后原样带走：库里那格念给模型听时，多余的空格只会让指纹更难认。
      voice: "句子短，急起来会打断人",
      taboo: "绝不会说「对不起」"
    });
    // 没写就不带这一格（不是空串）——老提案与不写指纹的人物逐字不变。
    await host().call("propose_bible", { ...args, title: "阿雾的哥哥" });
    expect(bibleCollected.at(-1)).not.toHaveProperty("voice");
    expect(bibleCollected.at(-1)).not.toHaveProperty("taboo");
    // 地点/时间线/立场带这两格没有意义：不悄悄丢，回执直说。
    const other = await host().call("propose_bible", {
      type: "location",
      title: "雾港",
      content: "海边的一座旧港。",
      why: "第七章要写到它。",
      voice: "不该带的一格"
    });
    expect(other.ok).toBe(true);
    expect(other.text).toContain("只对人物有意义");
    expect(bibleCollected.at(-1)).not.toHaveProperty("voice");
  });
});

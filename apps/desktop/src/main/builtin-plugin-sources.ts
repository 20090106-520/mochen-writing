/**
 * 后三个内置插件的源码（2026-12-12 批次）。
 *
 * 【为什么另开一份文件】
 * `builtin-plugins.ts` 里已经躺着 rhythm / outline / roster 三份源码，再往里塞三个会顶破
 * 800 行预算（tools/check-source-line-budget.mjs）。源码是**数据**（一整个 JS 字符串），
 * 清单是**结构**——把数据搬出来，清单那一份只留「谁叫什么、版本几、源码从哪来」。
 *
 * 【为什么补的是这三样，而不是再补一份词频榜】
 * 书稿体检（renderer 的 doc-checkup）已经把术语疑似 / 标点硬伤 / 重复句 / 角色出场 /
 * AI 味 / 对白占比 / 腔调漂移 / 口头禅榜 / 逐章读数都数过一遍了。同一件事再数第二遍，
 * 就是两份判据（铁律 6）——而两份判据迟早会给两个数。
 * 所以这里补的全是**书稿体检没有的那几样横向体检**：
 * ① timeline：相对时间词按章累加出的时间线（书稿体检里没有「时间走到了第几天」）。
 * ② chapterend：每章最后一句，以及「没有问号、没有惊叹、没有省略号、也不是对白」的平收章。
 * ③ pov：叙述部分的人称占比（对白先摘掉），点出忽然换人称的章。
 *
 * 共同判据仍然是「模型自己算不动、插件能把全书过一遍」：这三样都要求横着看几十章，
 * 而模型手里的上下文只有眼前那几千字。
 */

/**
 * 时间线体检（timeline）。
 *
 * 【为什么不装历法】绝对日期（三月初七）与季节不做换算——那要一本真正的历法，
 * 而这个插件的价值是「把看不过来的那一眼替你看了」。回执末尾如实写明折算规则。
 */
export const TIMELINE_SOURCE = `// 墨宸内置插件：时间线体检。
// 长篇写到几十章之后，「这一章是故事的第几天」模型自己记不住：它只看得到眼前这一章。
// 这一份把全书的相对时间词过一遍，按章累加，只把「哪一章推进了几天、累计到第几天、
// 哪一章往回退」交回模型。
import { defineTool } from "@deepseek-ai/cordis";

export const name = "timeline";
export const inject = ["tools", "docs"];

/** 单位 → 折算成「天」。一个时辰按两小时、一个月按三十天、一年按三百六十五天。 */
const UNIT_DAYS = {
  秒: 1 / 86400,
  分钟: 1 / 1440,
  刻: 1 / 96,
  刻钟: 1 / 96,
  时辰: 1 / 12,
  小时: 1 / 24,
  天: 1,
  日: 1,
  周: 7,
  礼拜: 7,
  月: 30,
  年: 365
};

/** 中文数字（含「半」「数」「几」）折成数。认不出的一律按 1：宁可少算，不要多算。 */
function numeral(word) {
  if (word === undefined || word === "") return 1;
  if (word === "半") return 0.5;
  // 「数日后」「几天后」是模糊的：给个中位数比给 0 更有用，回执末尾会写明这条规则。
  if (word === "数" || word === "几") return 3;
  if (/^[0-9]+$/.test(word)) return Number(word);
  const digits = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0;
  let current = 0;
  for (const ch of word) {
    if (ch === "十") {
      total += (current === 0 ? 1 : current) * 10;
      current = 0;
    } else if (ch === "百") {
      total += (current === 0 ? 1 : current) * 100;
      current = 0;
    } else if (digits[ch] !== undefined) {
      current = digits[ch];
    }
  }
  return total + current;
}

// 「次日」「当晚」这类定值词：不用数，直接给天数。负数是往回指（回忆、倒叙）。
const FIXED = [
  ["次日", 1],
  ["翌日", 1],
  ["第二天", 1],
  ["隔天", 1],
  ["转天", 1],
  ["第三天", 2],
  ["当晚", 0],
  ["当夜", 0],
  ["是夜", 0],
  ["当天", 0],
  ["同日", 0],
  ["昨天", -1],
  ["昨日", -1],
  ["昨晚", -1],
  ["前天", -2],
  ["上个月", -30],
  ["去年", -365]
];

const UNIT_PATTERN = "个?时辰|个小时|小时|刻钟|刻|分钟|秒|个月|月|天|日|周|礼拜|年";
const NUMBER_PATTERN = "半|数|几|[0-9]+|[一二两三四五六七八九十百]+";
const FORWARD_RE = new RegExp("(" + NUMBER_PATTERN + ")?(" + UNIT_PATTERN + ")(?:之后|以后|后)", "g");
const BACKWARD_RE = new RegExp("(" + NUMBER_PATTERN + ")?(" + UNIT_PATTERN + ")(?:之前|以前|前)", "g");

/** 一章里扫到的全部时间词：推进为正、回退为负。 */
function marksOf(text) {
  const marks = [];
  for (const [word, days] of FIXED) {
    let at = text.indexOf(word);
    while (at !== -1) {
      marks.push({ at, word, days });
      at = text.indexOf(word, at + word.length);
    }
  }
  const scan = (re, sign) => {
    // 全局正则的 lastIndex 是跨调用留下的状态，每次扫之前必须自己归零。
    re.lastIndex = 0;
    let hit = re.exec(text);
    while (hit !== null) {
      const unit = hit[2].replace(/^个/, "");
      const amount = numeral(hit[1]) * (UNIT_DAYS[unit] || 0);
      marks.push({ at: hit.index, word: hit[0], days: sign * amount });
      hit = re.exec(text);
    }
  };
  scan(FORWARD_RE, 1);
  scan(BACKWARD_RE, -1);
  // 按出现顺序排：回执里取前三个词时，读起来才与正文同序。
  marks.sort((a, b) => a.at - b.at);
  return marks;
}

function fmt(days) {
  return String(Math.round(days * 10) / 10);
}

export function apply(ctx) {
  const docs = ctx.get("docs");

  ctx.tools.register(
    defineTool({
      name: "book_timeline",
      description:
        "把全书按章过一遍，抓出「次日」「当晚」「三天后」「半个月前」这类相对时间词，" +
        "折算成天数按章累加：每章推进了多少天、累计到故事第几天、哪几章往回退、哪几章跳得特别远。" +
        "用来查长线时间线有没有崩。只认相对时间词，不做绝对日期的历法换算。",
      parameters: { type: "object", properties: {} },
      async execute() {
        const title = docs.bookTitle();
        if (title === null) {
          return { ok: true, text: "还没打开作品，排不了时间线。" };
        }
        const chapters = docs.list().filter((one) => one.relPath.startsWith("chapters/"));
        if (chapters.length === 0) {
          return { ok: true, text: "这本书还没有章节，时间线要拿章节正文来排。" };
        }

        const rows = [];
        const unread = [];
        let cursor = 0;
        let stamped = 0;
        for (const one of chapters) {
          const body = await docs.read(one.relPath);
          if (body === null) {
            unread.push(one.relPath);
            continue;
          }
          const marks = marksOf(body);
          if (marks.length === 0) {
            rows.push({ relPath: one.relPath, words: [], delta: 0, cursor });
            continue;
          }
          stamped += 1;
          let delta = 0;
          for (const mark of marks) delta += mark.days;
          cursor += delta;
          rows.push({ relPath: one.relPath, words: marks.map((m) => m.word).slice(0, 3), delta, cursor });
        }

        if (stamped === 0) {
          return {
            ok: true,
            text:
              "《" +
              title +
              "》里没有扫到相对时间词（次日 / 当晚 / 三天后 / 半个月前 这一类）。" +
              "要么这本书用的是绝对日期（三月初七、崇祯五年），要么时间推进写在别处——" +
              "本插件只折算相对时间词，不装历法。"
          };
        }

        const lines = ["《" + title + "》时间线（相对时间词按章累加，单位：天）："];
        const back = [];
        const jumps = [];
        const silent = [];
        for (const row of rows) {
          if (row.words.length === 0) {
            silent.push(row.relPath);
            lines.push("- " + row.relPath + "：没扫到时间词（沿用上一章的第 " + fmt(row.cursor) + " 天）");
            continue;
          }
          lines.push(
            "- " +
              row.relPath +
              "：" +
              (row.delta >= 0 ? "+" : "") +
              fmt(row.delta) +
              " 天 → 故事第 " +
              fmt(row.cursor) +
              " 天（" +
              row.words.join("、") +
              "）"
          );
          if (row.delta < 0) back.push(row.relPath + "（往回退 " + fmt(-row.delta) + " 天）");
          if (row.delta > 90) jumps.push(row.relPath + "（一下推进 " + fmt(row.delta) + " 天）");
        }
        lines.push("累计到最后一章：故事第 " + fmt(cursor) + " 天。");
        if (back.length > 0) {
          lines.push(
            "时间往回退：" + back.join("、") + "。倒叙与回忆都会这样，不一定错；" +
              "但如果那一章不是有意的回顾，读者会觉得时间塌了。"
          );
        }
        if (jumps.length > 0) {
          lines.push("跨度偏大：" + jumps.join("、") + "。确认中间是不是漏写了过渡。");
        }
        if (silent.length > 0) {
          lines.push("整章没有时间词：" + silent.join("、") + "。它们可能用的是绝对日期，或压根没交代过了多久。");
        }
        if (unread.length > 0) {
          lines.push("注意：" + unread.length + " 章没读到（" + unread.join("、") + "），以上数字不含它们。");
        }
        lines.push("口径：数 / 几按 3 算，一个时辰按两小时、一个月按 30 天、一年按 365 天；这是词面折算，不是历法。");
        return { ok: true, text: lines.join("\\n") };
      }
    })
  );
}
`;

/**
 * 章尾体检（chapterend）。
 *
 * 【为什么它值得存在】章尾是不是平的，要横着看几十章才看得出来；而模型只看得到当前这一章。
 * 这一份不做「这一章结尾不好」的判定，只把结尾摘出来、把平收的那几章单独列一遍——
 * 是不是真平由人判。有的平收是刻意的，所以回执里明说「不是必须改」。
 */
export const CHAPTEREND_SOURCE = `// 墨宸内置插件：章尾体检。
// 每章最后一句是什么，模型只看得到当前这一章；而「这一卷的章尾是不是都平收」
// 要横着看几十章才看得出来。这一份把每章的结尾摘出来，并把
// 「没有问号、没有惊叹、没有省略号、也不是对白」的那几章单独点出来。
import { defineTool } from "@deepseek-ai/cordis";

export const name = "chapterend";
export const inject = ["tools", "docs"];

/** 段末的收尾符号：它们不是句子的一部分，判定之前先摘掉。 */
const CLOSERS = ["”", "」", "』", "）", ")"];

function paragraphsOf(text) {
  return text
    .split(/\\n\\s*\\n/)
    .map((one) => one.trim())
    .filter((one) => one !== "");
}

/** 一段的最后一句：从段末往前找句末标点，切掉它之前的部分。 */
function lastSentence(para) {
  const bare = para.replace(/[\\s”」』）)]+$/, "");
  // 从倒数第二个字符往前找：最后一个字符通常就是那个标点本身。
  for (let i = bare.length - 2; i >= 0; i -= 1) {
    if ("。！？…".indexOf(bare[i]) !== -1) return para.slice(i + 1).trim();
  }
  // 找不到前一个句末标点 ⇒ 整段就是一句。这里返回**原段**而不是剥掉收尾符号的那份：
  // 剥过的那份会把对白句末的右引号吃掉，摘出来的章尾就少了半个引号。
  return para.trim();
}

/** 一句里真正有字的字数（标点与引号不算）。用来判「最后一句只剩一串标点」。 */
function proseLen(sentence) {
  return sentence.replace(/[。！？…，、；：,.;:!?"“”「」『』（）()\\s]/g, "").length;
}

/**
 * 这一句是怎么收的。
 *
 * 【为什么要把「对白」单列】**落在对白上**与**落在叙述上**是两回事：
 * 前者通常本身就带钩子（话说一半、被谁打断），后者才容易是平收。
 * 混成一档的话，一本书里绝大多数以对白收尾的章都会被点成「平收」。
 */
function endingOf(sentence, closedByQuote) {
  const bare = sentence.replace(/[”」』）)]+$/, "");
  const last = bare.slice(-1);
  if (last === "？" || last === "?") return "问句";
  if (last === "！" || last === "!") return "感叹";
  if (last === "…") return "省略";
  if (last === "。" || last === ".") return closedByQuote ? "对白" : "平收";
  return "断句";
}

export function apply(ctx) {
  const docs = ctx.get("docs");

  ctx.tools.register(
    defineTool({
      name: "book_endings",
      description:
        "把全书每一章的最后一句摘出来，并分类成对白 / 问句 / 感叹 / 省略 / 平收 / 断句，" +
        "单独点出「平收」的那几章（没有问号、没有惊叹、没有省略号、也不是对白）。" +
        "用于检查这一卷的章尾是不是都收得太平。是平收还是刻意收束，由人判。",
      parameters: { type: "object", properties: {} },
      async execute() {
        const title = docs.bookTitle();
        if (title === null) {
          return { ok: true, text: "还没打开作品，看不了章尾。" };
        }
        const chapters = docs.list().filter((one) => one.relPath.startsWith("chapters/"));
        if (chapters.length === 0) {
          return { ok: true, text: "这本书还没有章节，章尾体检要拿章节正文来读。" };
        }

        const rows = [];
        const unread = [];
        for (const one of chapters) {
          const body = await docs.read(one.relPath);
          if (body === null) {
            unread.push(one.relPath);
            continue;
          }
          const paras = paragraphsOf(body);
          if (paras.length === 0) {
            rows.push({ relPath: one.relPath, kind: "空章", last: "", para: "" });
            continue;
          }
          const para = paras[paras.length - 1];
          const closedByQuote = CLOSERS.indexOf(para.slice(-1)) !== -1;
          const sentence = lastSentence(para);
          rows.push({
            relPath: one.relPath,
            kind: endingOf(sentence, closedByQuote),
            last: sentence,
            para
          });
        }

        if (rows.length === 0) {
          return { ok: true, text: "没读到任何章节：" + unread.join("、") + "。" };
        }

        const lines = ["《" + title + "》章尾体检：" + rows.length + " 章。"];
        const flat = [];
        const tally = {};
        for (const row of rows) {
          tally[row.kind] = (tally[row.kind] || 0) + 1;
          if (row.kind === "平收") flat.push(row.relPath);
          // 最后一句只剩一串标点（「灯灭了……」切出个「…」）时退回整段末 40 字：
          // 摆一行的东西只有省略号，读的人会以为插件坏了。
          const sentence = proseLen(row.last) === 0 ? row.para.slice(-40) : row.last;
          const shown = sentence.length > 40 ? sentence.slice(0, 40) + "…" : sentence;
          lines.push("- " + row.relPath + " · " + row.kind + (shown === "" ? "" : "：「" + shown + "」"));
        }
        const parts = [];
        for (const kind of ["平收", "对白", "问句", "感叹", "省略", "断句", "空章"]) {
          if (tally[kind]) parts.push(kind + " " + tally[kind] + " 章");
        }
        lines.push("统计：" + parts.join("、") + "。");
        if (flat.length > 0) {
          lines.push(
            "可能是平收：" + flat.join("、") + "。看一眼就行——有的章就是收在一句安静的叙述上，" +
              "那是对的；连着好几章都这样时，读者就没有往下翻的理由了。"
          );
        } else {
          lines.push("没有平收的章：每一章都落在对白、问句、感叹或省略号上。");
        }
        if (unread.length > 0) {
          lines.push("注意：" + unread.length + " 章没读到（" + unread.join("、") + "），以上不含它们。");
        }
        return { ok: true, text: lines.join("\\n") };
      }
    })
  );
}
`;

/**
 * 人称体检（pov）。
 *
 * 【为什么不做「视角审计」那种判定】「有没有写进人物的心里」要靠读，不是数得出来的。
 * 这里只数一件说得清的事：叙述部分（对白先摘掉）里第一人称与第三人称各出现多少次，
 * 以及哪一章与全书的主调相反。那是「忽然换了人称」这一种最刺眼的漂移。
 */
export const POV_SOURCE = `// 墨宸内置插件：人称体检。
// 「这一章忽然变成第一人称了」——模型只看得到当前这一章，它不知道前三十章都是第三人称。
// 这一份把全书数一遍，只做一件事：叙述部分里我 / 他各出现几次。
import { defineTool } from "@deepseek-ai/cordis";

export const name = "pov";
export const inject = ["tools", "docs"];

// 对白必须先摘掉：第一人称台词在第三人称的书里到处都是（「我」在引号里很正常），
// 不摘就会把「人物在说话」数成「叙述换了人称」。
const QUOTED_RE = /[“"][^”"]*[”"]|「[^」]*」|『[^』]*』/g;

/** 叙述部分的第一人称 / 第三人称各几次。 */
function countsOf(text) {
  const narration = text.replace(QUOTED_RE, "").replace(/其他|其它/g, "");
  let first = 0;
  let third = 0;
  for (const ch of narration) {
    if (ch === "我" || ch === "咱") first += 1;
    // 「他」与「她」分开数没有意义：这一栏问的是「叙述站在第几人称」。
    else if (ch === "他" || ch === "她") third += 1;
  }
  return { first, third };
}

/** 第一人称占叙述人称的几成。没有样本时给 0，由调用方判「样本太少」。 */
function shareOf(first, third) {
  const total = first + third;
  return total === 0 ? 0 : first / total;
}

function pct(value) {
  return Math.round(value * 100) + "%";
}

export function apply(ctx) {
  const docs = ctx.get("docs");

  ctx.tools.register(
    defineTool({
      name: "book_pov",
      description:
        "数全书叙述部分的人称：每一章「我 / 咱」出现几次、「他 / 她」出现几次（对白已摘掉），" +
        "算出全书以第几人称为主，并点出与全书主调相反、疑似忽然换了人称的章。" +
        "只数次数，不判断写得好不好。",
      parameters: { type: "object", properties: {} },
      async execute() {
        const title = docs.bookTitle();
        if (title === null) {
          return { ok: true, text: "还没打开作品，数不了人称。" };
        }
        const chapters = docs.list().filter((one) => one.relPath.startsWith("chapters/"));
        if (chapters.length === 0) {
          return { ok: true, text: "这本书还没有章节，人称体检要拿章节正文来数。" };
        }

        const rows = [];
        const unread = [];
        let allFirst = 0;
        let allThird = 0;
        for (const one of chapters) {
          const body = await docs.read(one.relPath);
          if (body === null) {
            unread.push(one.relPath);
            continue;
          }
          const hit = countsOf(body);
          allFirst += hit.first;
          allThird += hit.third;
          rows.push({ relPath: one.relPath, first: hit.first, third: hit.third });
        }

        const total = allFirst + allThird;
        if (total === 0) {
          return {
            ok: true,
            text: "《" + title + "》的叙述部分里没数到人称代词（我 / 他 / 她 一个都没有），这一栏没有可用样本。"
          };
        }

        const bookShare = shareOf(allFirst, allThird);
        const main = bookShare >= 0.5 ? "第一人称" : "第三人称";
        // 【为什么要分「主调明确」与「本来就在混」】人称本来就在两种之间来回的书
        // （多视角、书信体）不该被一条阈值判成「全是错误」。混着写的书只报数字，不点名。
        const clear = bookShare <= 0.3 || bookShare >= 0.7;

        const lines = [
          "《" + title + "》人称体检（只数叙述部分，对白已摘掉）：",
          "全书：我 / 咱 " + allFirst + " 次，他 / 她 " + allThird + " 次 → " + main + "为主（我占 " + pct(bookShare) + "）。"
        ];
        for (const row of rows) {
          lines.push("- " + row.relPath + "：我 " + row.first + " 次 / 他 " + row.third + " 次");
        }

        if (clear) {
          const odd = [];
          for (const row of rows) {
            const mine = row.first + row.third;
            // 样本太少时比例没有意义：一章里三个人称代词，谁多谁少都可能是巧合。
            if (mine < 5) continue;
            const share = shareOf(row.first, row.third);
            if (bookShare <= 0.3 && share >= 0.6) {
              odd.push(row.relPath + "（我 " + row.first + " 次 / 他 " + row.third + " 次）");
            } else if (bookShare >= 0.7 && share <= 0.2) {
              odd.push(row.relPath + "（我 " + row.first + " 次 / 他 " + row.third + " 次）");
            }
          }
          if (odd.length > 0) {
            lines.push(
              "疑似换了人称（全书是" + main + "）：" + odd.join("、") + "。" +
                "闪回、书信、他人视角都会这样，不一定错；但如果不打算换，那就是视角漏了。"
            );
          } else {
            lines.push("没有与全书主调相反的人称漂移。");
          }
        } else {
          lines.push("全书本身就在两种人称之间来回（我占 " + pct(bookShare) + "），这一栏只报数字，不点名。");
        }
        if (unread.length > 0) {
          lines.push("注意：" + unread.length + " 章没读到（" + unread.join("、") + "），以上数字不含它们。");
        }
        lines.push("口径：按字符数「我 / 咱」与「他 / 她」，先把引号里的对白与「其他 / 其它」排掉；一行没说出口的心里话也会把「我」数上去，所以要点回原文看。");
        return { ok: true, text: lines.join("\\n") };
      }
    })
  );
}
`;

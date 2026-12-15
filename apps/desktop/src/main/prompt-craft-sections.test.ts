import { describe, expect, it } from "vitest";
import { findProfile, type DocRef } from "@mochen/contracts";
// 七段从**真身**（prompt-craft.ts）引：这里守的是那几张正文，不是装配层的转出。
// defaultPromptFor 仍从装配层引——作用域前言要在一份真的系统提示里数出现次数。
import { defaultPromptFor } from "./prompt-assembly.js";
import {
  AI_FLAVOR_INSTRUCTION,
  DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
  DETAIL_AND_BEAT_INSTRUCTION,
  HUMAN_CRAFT_INSTRUCTION,
  HUMAN_DIALOGUE_INSTRUCTION,
  NARRATIVE_CRAFT_INSTRUCTION,
  QUALITY_INSTRUCTION,
  REVISION_CRAFT_LEAD
} from "./prompt-craft.js";

/**
 * 写正文那七段的**形态**守卫（2026-11-12）。
 *
 * 起因是量出来的两个数：七段合计 3919 字，占整份系统提示七成；而「（写小说正文时遵守）」
 * 这句限定语在五段标题里各出现一遍。它们是历轮按用户抱怨一条条加上来的，
 * 每条单独看都有据可查——问题是没人管总量与重复，于是提示词本身长成了「一本教材」：
 * 四十来条编号规矩。模型拿到这样一份提示词，回复的形态就会被它带偏
 * （连「这个人物动机我拿不准」也端着写小说的架子），这正是用户说的「AI 味」在
 * 提示词这一侧的来源。
 *
 * 这里钉四件事：① 段与段之间不许再有逐字重复的句子；② 作用域只说一次；
 * ③ 段头不再复述限定语；④ 每段与合计都有字数预算，以后加规矩得先删旧的。
 */
const SECTIONS: Record<string, string> = {
  文风硬约束: AI_FLAVOR_INSTRUCTION,
  结构级去味: DE_AI_FLAVOR_STRUCTURE_INSTRUCTION,
  细腻度要求: QUALITY_INSTRUCTION,
  叙事手法要求: NARRATIVE_CRAFT_INSTRUCTION,
  人性化创作: HUMAN_CRAFT_INSTRUCTION,
  对话写法要求: HUMAN_DIALOGUE_INSTRUCTION,
  用笔处置: DETAIL_AND_BEAT_INSTRUCTION
};

/** 两段之间最长的逐字重合。中文没有词边界，只能按字比；600 字的段两两比也只有几十万次。 */
function longestSharedRun(a: string, b: string): string {
  let best = "";
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      let k = 0;
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k += 1;
      if (k > best.length) best = a.slice(i, i + k);
    }
  }
  return best;
}

/**
 * 比之前先把段名抹掉：段与段之间点名引用是**对的**（「见对话写法第 1 条」），
 * 那是交叉引用不是复述。抹成同一个占位符后，剩下的重合才是真复述。
 */
const SECTION_NAMES = [
  "文风硬约束",
  "结构级去味",
  "细腻度要求",
  "叙事手法要求",
  "人性化创作",
  "对话写法要求",
  "用笔处置",
  "对话回复口径"
];

function withoutNames(text: string): string {
  return SECTION_NAMES.reduce((acc, name) => acc.split(name).join("§"), text);
}

describe("写正文七段 · 段间不许逐字复述", () => {
  const names = Object.keys(SECTIONS);

  it("任意两段之间，逐字重合不超过 12 字", () => {
    for (let i = 0; i < names.length; i += 1) {
      for (let j = i + 1; j < names.length; j += 1) {
        const run = longestSharedRun(
          withoutNames(SECTIONS[names[i]!]!),
          withoutNames(SECTIONS[names[j]!]!)
        );
        expect(run.length, `${names[i]} 与 ${names[j]} 逐字重合：「${run}」`).toBeLessThan(13);
      }
    }
  });

  it("三个曾经各写两遍的例子只剩一处", () => {
    const all = Object.values(SECTIONS).join("\n");
    // 「她把茶杯推过去。『喝吧。』」原在细腻度第 3 条与对话写法第 1 条同时出现。
    expect(all.split("她把茶杯推过去").length - 1).toBe(1);
    // 「夜色深沉」在文风段的**词表**里有一份（那是禁用词清单，该有），
    // 但它不该再同时当结构级去味 ⑦ 的开篇反例、叙事手法 3 的环境反例——两处例句合成一处。
    expect(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION).not.toContain("夜色深沉");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("夜色深沉");
    // 章末该落在什么上：结构级去味 ⑥ 与用笔处置 2 原各写一遍完整说法。
    expect(all.split("一件没接完的物件").length - 1).toBe(1);
  });
});

/**
 * 同一件事说过三四遍，模型就学成模板（2026-11-12）。
 *
 * 前一轮清的是**逐字**重复（上面那一组）。这一组守的是**换个说法说同一件事**——
 * 逐字比对抓不到，但它们对模型的效果一样：同一件事读四遍，写出来就是照着那个句式填。
 * 三处都是真数出来的：
 * ①「句子长短」原来在文风硬约束（「要有长有短」）与人性化创作第 4 条（「紧张处短、舒缓处长」）各一份，
 *    泛的那份删了，具体的留一处；
 * ②「该慢的多写两拍」原在人性化创作第 3 条与用笔处置第 1 条的「展」各一份——删前者的后半句，
 *    改成交叉引用（详略三测本来就归用笔处置管）；
 * ③ 结构级去味原 ⑧「引号加戏」与 ⑨「反差模板」分两条，其实都是「替读者划重点」，并成一条。
 *
 * 腾出来的位置补了叙事手法第 6 条「视角」——翻遍整份提示词，「视角」原本一次都没出现过。
 */
describe("写正文七段 · 同一件事只说一处", () => {
  it("句子长短只在一处说（跟着情绪那条）", () => {
    expect(AI_FLAVOR_INSTRUCTION).not.toContain("句长要有长有短");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("紧张处用短句");
    // 叙事手法第 5 条管的是**篇幅**（哪里放慢、哪里收紧），不许再管句式长短。
    expect(NARRATIVE_CRAFT_INSTRUCTION).not.toContain("用短句");
  });

  it("详略的「展」只归用笔处置，人性化创作自足不跨档引用", () => {
    expect(HUMAN_CRAFT_INSTRUCTION).not.toContain("多写两拍");
    // 2026-12-04 ①：用笔处置搬到 revise 档，write 档里这句引用会指不到，改自足说法。
    expect(HUMAN_CRAFT_INSTRUCTION).not.toContain("「用笔处置」第 1 条");
    // 2026-12-05：压缩「该详该略自己拿捏」这半句后，自足口径留在「该省的直接跳」里。
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("该省的直接跳");
    expect(DETAIL_AND_BEAT_INSTRUCTION).toContain("多写两拍");
  });

  it("结构级去味十条编号一个不多一个不少（⑧⑨ 并条后补回 ⑩ 后置神态）", () => {
    // 并条/补条时最容易漏改的是末条编号（⑩ 留在原地，前面却只剩 ⑧）。
    const marks = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
    const used = marks.filter((m) => DE_AI_FLAVOR_STRUCTURE_INSTRUCTION.includes(m));
    expect(used).toEqual(marks);
    // ⑩ 是 2026-12-11 补的后置神态，与扫描端 `AI_FLAVOR_POSTURE_LABEL` 同一批、写明上限「一章最多一处」。
    expect(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION).toContain("一章最多一处");
  });

  it("「视角」只在叙事手法一段里说，且落在第 6 条", () => {
    // 同段里「视角」出现三次是对的（视角不越界 / 一个视角人物 / 全知视角），
    // 要守的是**别的段不许再开一份口径**：两处讲同一件事，模型就只记得住措辞最短那份。
    const sectionsWithPov = Object.entries(SECTIONS)
      .filter(([, text]) => text.includes("视角"))
      .map(([name]) => name);
    expect(sectionsWithPov).toEqual(["叙事手法要求"]);
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("6. 视角不越界");
    // 三个判据缺一不可：能写谁的（别人的心理不写）、叙述者不许越权（不替他把话挑明）、
    // 信息按人物此刻该知道的给（他还不知道的事只写看不见的那一面）。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("别人的心理一概不写");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("也不替他把话挑明");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("只写他看不见的那一面");
  });
});

describe("写正文七段 · 配额不许平均发", () => {
  it("感官、场次、闲话都不按章摊派，也不按每场发", () => {
    // 2026-12-04：这些「每场/每段都…」的配额，单看是质量要求，合起来就是清单：
    // 每场两种感官、每场一个转折、每场对话都塞闲话——模型照做，整章均匀得像表格。
    // 人写长篇是挑着写的：有的场浓、有的场淡，有的对话全是正事；也不按「一章几处」摊。
    expect(QUALITY_INSTRUCTION).toContain("不必按章摊派");
    expect(QUALITY_INSTRUCTION).not.toContain("一章挑两三处");
    expect(QUALITY_INSTRUCTION).not.toContain("每场戏至少");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("要紧的场次都要有事发生");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("过场可以不翻盘");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("连着几场都不翻");
    expect(HUMAN_CRAFT_INSTRUCTION).not.toContain("每场戏都要有事发生");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("无意义的质感");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("无关紧要的日子可以一句跳");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("可以硬切");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("不必每章排一遍快慢表");
    expect(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION).toContain("天气、环境也可起手");
    expect(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION).not.toContain("开篇不写天气");
    expect(DETAIL_AND_BEAT_INSTRUCTION).toContain("不必逐段过");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("但不必每场都塞");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("也不必按章摊派");
    expect(HUMAN_DIALOGUE_INSTRUCTION).not.toContain("一章挑一两场");
    expect(HUMAN_DIALOGUE_INSTRUCTION).not.toContain("一场对话里至少");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("段落长度跟着内容走");
    expect(HUMAN_DIALOGUE_INSTRUCTION).not.toContain("长段短段交替");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("也可以只写「他说」");
    expect(QUALITY_INSTRUCTION).toContain("不必句句绕");
    expect(DETAIL_AND_BEAT_INSTRUCTION).toContain("写时不必逐条套");
  });
});

/**
 * 2026-12-05：补开头、节奏铺开、对话来路三块——都不是再堆禁令，而是给「往哪儿写」的落点。
 * 开头原先只有「别写什么」（结构级去味 ⑦、各章开头防套路），没有正向的第一句；
 * 节奏原先只有快慢，没说哪几处值得慢；对话原先只管形式，没管「跟谁说话、想要什么」。
 */
describe("写正文七段 · 2026-12-05 补的三块落点", () => {
  it("开头有正向进法：先给正在发生的事，再给环境", () => {
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("7. 开头先给正在发生的事");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("让人先看见事，再看见环境");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("别拿醒来、天亮、回忆或空泛的天气概括起手");
  });

  it("节奏说清哪些地方值得铺开，不只剩快慢", () => {
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("铺开要挑地方");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("读者刚拿到新信息");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("人物要下决定");
  });

  it("对话补「跟谁说话、想得到什么」，不再只管句式", () => {
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("5. 对话得带人物的处境与关系");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("想从对方那里得到什么");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("同一句话换个人说");
  });

  it("对话补一条：别让人物互相解释两个人都知道的事", () => {
    // 2026-12-05：设定/前情靠人物对白集中交代（As you know, Bob），是比句式更常见的假。
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("6. 别让人物互相解释两个人都知道的事");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("争执、隐瞒或说漏嘴");
  });

  it("段落不许连续空转，但单场只加气味仍被允许", () => {
    // 2026-12-05：场次有事发生管的是「一场」，这一段补「连续几段都没事」——
    // 「一场只加气味」的许可只留这一处（文风段原先也有一份，同日删掉，见下一组）。
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("连续两三段只有氛围或心理");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("没有新动作或新信息");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("一场过场可以只加气味");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("段段如此，读者会跳");
  });

  it("群像同场与伏笔两头（2026-12-11 补的两条真空白）", () => {
    // 群像：三人以上同场时模型爱让人轮流发言、每人一句完整台词，像开会议纪要——
    // 这一段此前一整个场景调度都没提，只在「对话写法」里管单人。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("8. 三人以上同场");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("只让一个人推进");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("各说一句完整台词");
    // 换人推进（2026-12-11）：群戏里同一个人从头推到尾，其余人只是背景板；
    // 「一段只一个人推进」管的是同一拍的镜头，这一句管整场——推进的人隔几拍换一个。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("隔几拍换个人接手");
    // 伏笔：细节功能表里原有「呼应前文」，但只管回收不管埋——
    // 埋时点破（「这块玉以后会救他」）与回收时解释（「原来那是……」）都是把读者当外人。
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("伏笔埋的时候别点破");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("原来那是");
  });

  it("出场不念档案、动作带方位（2026-12-11）", () => {
    // 出场：模型爱在人物第一次露面时报年龄、身世、性格标签，像简历朗读；先给动作与物件，
    // 档案留给后文一点点露。
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("人物第一次出场，别念档案");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("年龄、身世、性格标签后面一点点露");
    // 动作：拆了节拍却不给方位，读者只知道「有事发生」，不知道谁在哪边、朝哪、隔多远——
    // 打斗与追逐最先塌的就是这一层，此前第 2 条只讲先后与拍数。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("动作带方位");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("谁在哪边、朝哪、隔多远");
    // 距离：模型写打斗爱让两人贴在一处原地互抡，远、近、贴身三个距离档一成不变，
    // 读者感觉不到「谁在逼近、谁退了」。距离变化本身就是动作戏的节拍。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("打斗让距离变");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("远、近、贴身");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("别原地混战");
    // 两侧交替：两人对打时模型只写主角这一侧，对手只挨打、只当沙包，出手没有来回；
    // 距离虽在变，镜头却一直对着一个人。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("两边交替出手");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("别只写一方出招");
    // 受击反应与代价：模型爱让人挨完照旧——不踉跄、不喘、伤一会儿自动好，
    // 下一段又生龙活虎。反应是当下的，代价是往后的，两头都得写。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("挨打要写反应与代价");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("谁挨了、伤在哪、下一拍怎么变");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("伤留到后文");
    // 判断与失误：模型写的两方都像开了上帝视角——对手刚抬手就被看穿、脚下永远站稳、
    // 出手永远不多不少。真人交手是猜的、会滑、会收不住。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("打斗里人会误判");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("看错对手出招");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("脚下打滑");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("出手过了头");
    // 对手也会算：此前对手只当沙包——不试探、不判断、打不过也硬撑到被打倒。
    // 让他占不到便宜就退，主角的胜利才有分量。
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("对手也会算");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("打不过就退");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("不硬拼");
  });

  it("怕坏的东西、旁人不问、章尾回环（2026-12-11 二批）", () => {
    // 怕坏的东西：「人物在乎什么」此前只有「选择要留下代价」这半句，代价写了、在乎没写。
    // 让他先护一件怕坏的物件，护不住才算代价——比写「他很在意」实在。
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("给人物一件怕坏的东西");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("先护它");
    // 比喻也要有来路：模型爱写「像被抽走了骨架」这类通用比喻，谁的比喻都一样。
    // 比喻取人物见过的东西（船工拿潮水比，农人拿墒情比），人和喻一起立住。
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("比喻也从人物见过的东西里取");
    // 旁人不问：第 9 条管当事人不答，这一条管旁观者看见痕迹也不追问；
    // 借旁人之口解释（「您这伤是方才那伙人打的吧」）是最常见的假。
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("旁人看见痕迹可以不问");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("添炭就是回话");
    // 章尾回环：原来只说这一拍落在已建立的东西上，没说可以回到开头那个声音/物件。
    expect(DETAIL_AND_BEAT_INSTRUCTION).toContain("回到开头那个声音或物件");
  });

  it("声音分层：先给底噪，不拿「静得可怕」概括安静（2026-12-11）", () => {
    // 细腻度第 1 条管看/闻/摸/疼，声音一处没提；模型写安静只剩「静得可怕」这类概括。
    // 先给一层底噪（雨、风、远处的车），要紧的声音从里面冒出来——安静就写清哪种声音没了。
    expect(QUALITY_INSTRUCTION).toContain("6. 声音分层");
    expect(QUALITY_INSTRUCTION).toContain("先给底噪");
    expect(QUALITY_INSTRUCTION).toContain("静得可怕");
  });

  it("人性化规则保留有限信息、选择代价和细节功能", () => {
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("只能根据当下看见、听见、记得的东西判断");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain("人物的选择要留下代价");
    expect(HUMAN_CRAFT_INSTRUCTION).toContain(
      "细节至少要暴露人物、提供信息、制造阻碍、呼应前文中的一种"
    );
  });

  it("对白规则要求台词产生后果", () => {
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("对话要有可追踪的后果");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("完全不改变任何东西的对白");
  });

  it("沉默也是台词（2026-12-11）", () => {
    // 此前对白段只写了改口、闲话与后果，没写「不回答」：模型遇到要害问题一律给定满的回答，
    // 问什么答什么，像审讯笔录。真人可以不接话、岔开、去做别的事，也可以让沉默替自己说。
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("沉默也是台词");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("没接话、岔开、倒水都行");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("别让谁替他说完");
  });
});

/**
 * 2026-12-05（第七条）：对话补「别用叙述腔」——扫描端 `dialogue-voice.ts` 已把这一层量成两枚读数，
 * 生成端一条都没有，两端对不齐。补一条要字：七段合计正好卡在 3800，所以先删三处「同一件事说了两遍」
 * 的旧句。这一组钉两头：新条在、删掉的确实只留一处。
 */
describe("写正文七段 · 2026-12-05 对白补「别用叙述腔」并删三处冗余", () => {
  it("对话第 7 条在，且与扫描端两枚读数同口径", () => {
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("7. 人物开口别用叙述腔");
    // 句长差那一枚：人写的对白比叙述短、常常不完整。
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("对白的句子比叙述短");
    // 书面连接词那一枚：叙述用的连接词别进人物嘴里。
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("这类书面连接词是叙述用的");
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("别进人物嘴里");
  });

  it("书面连接词只在对话这一条里点名，别处不许再开一份清单", () => {
    const others = Object.entries(SECTIONS)
      .filter(([name]) => name !== "对话写法要求")
      .map(([, text]) => text);
    for (const text of others) expect(text).not.toContain("书面连接词");
  });

  it("认知转述怎么演只留在叙事手法，文风段只留禁令", () => {
    // 文风段原先带着「（心理活动用动作、对话和细节演出来，别直接汇报）」，
    // 与叙事手法第 1 条「心理靠演不靠说」是同一件事的两份措辞。
    expect(AI_FLAVOR_INSTRUCTION).toContain("这类认知转述开头");
    expect(AI_FLAVOR_INSTRUCTION).not.toContain("心理活动用动作");
    expect(NARRATIVE_CRAFT_INSTRUCTION).toContain("1. 心理靠演不靠说");
  });

  it("「只加气味的过场」与空泛天气反例各只留一处", () => {
    // 许可只留人性化创作第 2 条尾句（带「段段如此，读者会跳」那处）。
    expect(AI_FLAVOR_INSTRUCTION).not.toContain("一场只加气味的过场");
    // 空泛天气起手只留叙事手法第 7 条；结构级去味 ⑦ 只管「天气、环境也可起手」这个许可。
    expect(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION).toContain("天气、环境也可起手");
    expect(DE_AI_FLAVOR_STRUCTURE_INSTRUCTION).not.toContain("雾下了三天");
  });

  it("对话标签的例句只留动作切的那一半", () => {
    expect(HUMAN_DIALOGUE_INSTRUCTION).toContain("她把茶杯推过去");
    expect(HUMAN_DIALOGUE_INSTRUCTION).not.toContain("她说道");
  });
});

describe("写正文七段 · 作用域只说一次", () => {
  it("段头不再各带一个「（写小说正文时遵守）」", () => {
    for (const [name, text] of Object.entries(SECTIONS)) {
      expect(text, `${name} 的段头还在复述限定语`).not.toContain("写小说正文时遵守");
    }
  });

  it("改稿前言恰好出现一次，且在七段之前", () => {
    // 2026-12-04 ① 分档后主笔拿到的是 WRITE_CRAFT_LEAD，七段全量只有审稿拿得到；
    // 这一族守卫守的是七段形态，所以用 reviewer 装配才能数到旧的那枚公共前言。
    const text = defaultPromptFor({
      title: "雾港",
      stageName: "修订",
      chapter: { relPath: "chapters/01-开局.md", kind: "chapter", title: "开局" } as DocRef,
      permissionLabel: "全开",
      workModeLabel: "直接动手",
      profile: findProfile("reviewer")!,
      context: { items: [], chars: 0, approxTokens: 0 },
      webSearchEnabled: false
    });
    expect(text.split(REVISION_CRAFT_LEAD).length - 1).toBe(1);
    expect(text.indexOf(REVISION_CRAFT_LEAD)).toBeLessThan(text.indexOf(AI_FLAVOR_INSTRUCTION));
    expect(text.indexOf(REVISION_CRAFT_LEAD)).toBeLessThan(text.indexOf(QUALITY_INSTRUCTION));
  });

  it("聊天那半句留在对话口径里，文风段只管正文", () => {
    // AI_FLAVOR 原以「这条对你在对话里的回复同样生效」收尾，与段头作用域自相矛盾。
    expect(AI_FLAVOR_INSTRUCTION).not.toContain("对你在对话里的回复同样生效");
    expect(AI_FLAVOR_INSTRUCTION).toContain("AI 味闸");
  });
});

/**
 * 段与段之间互相点名（「见『对话写法要求』第 1 条」），这是**对的**——同一件事只说一处，
 * 另一处该指过去而不是再写一遍。代价是引用会漂：今天就把「人性化创作」的尾句改成
 * 「按『用笔处置』第 1 条过一遍」，把结构级去味的末条从 ⑩ 改成 ⑨。
 * 引用写错（指向不存在的段、或那个段根本没有第 N 条）在屏上完全看不出来——
 * 模型读到的是「见某处第 3 条」，回头找不到，只好自己编一套。
 */
describe("写正文七段 · 交叉引用都指得到", () => {
  const REF = /「([^」]+)」第 (\d+) 条/g;
  const refs = [...Object.values(SECTIONS).join("\n").matchAll(REF)].map((one) => ({
    name: one[1]!,
    n: Number(one[2]!)
  }));

  it("守卫自己不许空转：七段里确实有几处编号引用", () => {
    // 2026-12-04 ①：C-4 删掉人性化创作第 3 条的跨档引用后剩两处（细腻度→对话写法、
    // 结构级去味→用笔处置），两处都在同一档里，仍够守卫不空转。
    expect(refs.length).toBeGreaterThanOrEqual(2);
  });

  it("每一处引用的段名都真的是一段", () => {
    const known = new Set(Object.keys(SECTIONS));
    for (const ref of refs) {
      expect(known.has(ref.name), `引用了不存在的段「${ref.name}」`).toBe(true);
    }
  });

  it("每一处引用的条号，在目标段里真有那一条", () => {
    for (const ref of refs) {
      const target = SECTIONS[ref.name] ?? "";
      // 条目在段里写成「3. …」（行首编号 + 点 + 空格），与正文里的读法一致。
      const has = new RegExp(`^${ref.n}\\. `, "m").test(target);
      expect(has, `「${ref.name}」里没有第 ${ref.n} 条`).toBe(true);
    }
  });
});

describe("写正文七段 · 字数预算", () => {
  const BUDGET_PER_SECTION = 760;
  const BUDGET_TOTAL = 3800;

  it("每段都有自己的上限：加规矩得先删旧的", () => {
    for (const [name, text] of Object.entries(SECTIONS)) {
      expect([...text].length, `${name} 超预算`).toBeLessThanOrEqual(BUDGET_PER_SECTION);
    }
  });

  it("七段合计不超过 3800 字（2026-12-04 拆配额后仍在 3700 多）", () => {
    // 3774 → 3786 是「并三条泛话、补一条视角」之后的净账；2026-12-04 拆平均配额后
    // 停在 3700 多字，仍没靠扩容解决。以后再加规矩，还是得先删旧的——这条预算就是那根尺。
    const total = Object.values(SECTIONS).reduce((sum, text) => sum + [...text].length, 0);
    expect(total).toBeLessThanOrEqual(BUDGET_TOTAL);
  });
});

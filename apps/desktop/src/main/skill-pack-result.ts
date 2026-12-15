/**
 * 导入回执的构造函数与「一次装好几份」的汇总（2026-12-12）。
 *
 * 【为什么单独一份文件】批量导入把「一句回执」变成了「一句汇总 + 每份一个短原因」，
 * 这段逻辑与「怎么解包、怎么写盘」没有关系；留在 `skill-pack-import-service.ts` 里
 * 会把那个文件顶过 800 行预算（`tools/check-source-line-budget.mjs` 会红）。
 * 判据仍然只有一份：`notice` 由逐份导入写，这里只负责把它们拼成一句话。
 */
import type { SkillPackImportDetail, SkillPackImportResult } from "@mochen/contracts";
import { rememberRestoreTargets, type RestoreTarget } from "./skill-restore-memory.js";

export function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function ok(notice: string, dirName: string, files: number): SkillPackImportResult {
  return { ok: true, notice, dirName, files };
}

/**
 * 失败回执 + 一句**短原因**（2026-12-12）。
 *
 * 短原因是给批量汇总那句括号用的：「e（SKILL.md 缺 name）」。不从 `notice` 里截，
 * 因为那是给人读的整句，截出来是第二份判据；而回执的字一改，汇总就会说错话。
 * 单份导入时它不出现（`summarize` 只有一份就原样返回），所以旧文案一个字没动。
 */
export function no(notice: string, reason = ""): SkillPackImportResult {
  const result: SkillPackImportResult = { ok: false, notice, dirName: "", files: 0 };
  // 空原因就不带这一格：单份回执的旧形状（`toEqual` 级别的断言）不该因为批量而多出一个空字段。
  return reason === "" ? result : { ...result, reason };
}

/**
 * 导入里的一份结果：`label` 是用户认得的那一份叫法（压缩包名 / 目录名）。
 *
 * 【为什么单份也要有 stats（2026-12-12 真机）】真机上单份导入只上屏「丢了 20 个非文本文件」，
 * 用户再去问「是哪 20 个」，页面上根本没有入口能回答——因为详情只在批量时才填。
 * 现在只要这一份**有丢弃或失败**，它就带 stats，界面就有「展开详情」可点。
 */
export interface PackOutcome {
  label: string;
  result: SkillPackImportResult;
  stats: {
    entries: number;
    files: number;
    dropped: number;
    /** 被丢掉的文件名（直接用 `DroppedCounts.names`，不再扫一遍目录）。 */
    droppedNames: string[];
    /**
     * 「说明里点到、但没写进来」的文件名，**全量**（2026-12-13）。
     * 回执只点 3 个 + 「等 N 个」；那 N 个要是只留在回执里，界面上永远查不到。
     */
    missingMentions: string[];
    /** 覆盖导入时的改动计数；首次安装时没有这一格。 */
    overwrite?: { added: number; changed: number; removed: number };
  };
}

/** 详情面板要的那一组数（导出成名字，导入服务那边三个函数签名都用它，免得三处各写一遍）。 */
export type PackStats = PackOutcome["stats"];

/**
 * 详情那组数的起点（2026-12-13）：两张名字表都空着，跟着写盘结果填。
 *
 * 【为什么要有这个构造器】两个导入入口（zip / 目录）各要一份一模一样的五格字面量，
 * 而 `skill-pack-import-service.ts` 贴着 800 行预算；一处一份写法，也省得下次加一格时漏掉一边。
 * 每次要一个**新对象**（stats 是会被写的），所以它是个函数而不是常量。
 */
export function emptyStats(): PackStats {
  return { entries: 0, files: 0, dropped: 0, droppedNames: [], missingMentions: [] };
}

/** 一次最多导入几份（2026-12-12）：再多就不是「顺手装几个包」，而是一次搬一整个库进来。 */
export const SKILL_PACK_BATCH_MAX = 20;

/**
 * 批量条数上限（2026-12-12）。
 *
 * 【为什么先判、且一份都不动手】边装边数，用户会看到「装好了 20 份」，剩下 5 份却在
 * 没有任何回执的情况下消失——他得自己数哪 5 份没装。超了就整批拒，说清选了几份。
 */
export function batchLimitProblem(count: number): string | null {
  if (count <= SKILL_PACK_BATCH_MAX) return null;
  return `一次最多 ${SKILL_PACK_BATCH_MAX} 份，这次选了 ${count} 份。分几批来，或者一次少选几个。`;
}

/**
 * 把逐份结果收成一句汇总（2026-12-12）。
 *
 * 【为什么只有一份时原样返回】单份回执已经写到「哪个文件被扣下、哪几步要自己做」；
 * 再包一层汇总会把它挤成「装好了 1 份：a」，等于把最有用的半句话删掉。
 * 一份 = 旧的语义，一个字都不改。
 *
 * 【为什么失败必须带原因】批量里「2 份没装」等于没说：用户不知道是重名、缺 name，
 * 还是选错了文件。原因由每一份自己带回（`reason`），不在这里读回执文字去猜。
 */
export function summarize(outcomes: readonly PackOutcome[]): SkillPackImportResult {
  rememberOverwritten(outcomes);
  if (outcomes.length === 1) {
    const one = outcomes[0]!;
    // 单份时回执原样返回，但两样东西要补：
    // ①「同名被拒」→ `canOverwrite`（用户最常遇到的正是单份撞名，少了它那颗钮永不出现）；
    // ②「有丢弃或有失败」→ `details`（2026-12-12 真机：只说「丢了 20 个」却不给查是哪 20 个，
    //    等于把最有用的那半句留在主进程里）。**全都完美时一个字段都不加**，界面也就没有那颗钮。
    const extras: Partial<SkillPackImportResult> = {};
    if (one.result.reason === "已有一份同名技能") extras.canOverwrite = true;
    if (hasNoise(outcomes)) extras.details = [toDetail(one)];
    return Object.keys(extras).length === 0 ? one.result : { ...one.result, ...extras };
  }
  const done = outcomes.filter((one) => one.result.ok);
  const failed = outcomes.filter((one) => !one.result.ok);
  const failList = failed
    .map((one) => `${one.label}（${one.result.reason || "没装成"}）`)
    .join("、");
  const dirName = done[0]?.result.dirName ?? "";
  const files = done.reduce((sum, one) => sum + one.result.files, 0);
  const okPart = `装好了 ${done.length} 份：${done.map((one) => one.label).join("、")}。`;
  // 全败：把每一份的原因摊开；混合：两段都说；全成：说结果与下一步。
  let notice = `这 ${outcomes.length} 份都没装上：${failList}。`;
  if (done.length > 0 && failed.length > 0)
    notice = `${okPart}${failed.length} 份没装：${failList}。`;
  else if (done.length > 0)
    notice = `${okPart}技能库里已经能看到它们，点「挂入」带进这一轮的上下文。`;
  return {
    ok: done.length > 0,
    notice,
    dirName,
    files,
    // 详情给全部逐份（成功项也有数：写进去几个、丢了几个），失败的排在前面——
    // 「哪几份没成」是用户点开详情的唯一理由。
    // 但**全都完美**（没失败、没丢一个）时一条都不带：那时候详情里全是「丢了 0 个」，
    // 多一颗「展开详情」的钮只是噪音，而回执已经把该说的说完了（2026-12-12）。
    ...(hasNoise(outcomes) ? { details: [...failed, ...done].map(toDetail) } : {}),
    // 有没有「同名被拒」决定了界面上要不要给「覆盖」那颗钮：别的失败覆盖也没用。
    // 没有就不带这一格（与单份那条一致：成功的结果不该多出一个恒为 false 的字段）。
    ...(failed.some((one) => one.result.reason === "已有一份同名技能")
      ? { canOverwrite: true }
      : {}),
    // 这一批里有没有覆盖（2026-12-12）：页面上「打开留档目录」只在这时为真。
    // 单份那条不用管——它原样返回 `one.result`，`backedUp` 早就由写盘那头带上了。
    ...(outcomes.some((one) => one.result.backedUp === true) ? { backedUp: true } : {})
  };
}

/**
 * 把「这一批覆盖了谁、旧版各自在哪」记进本次会话（2026-12-13），供「恢复上一版」用。
 *
 * 【为什么记在这里】`summarize` 是唯一看得到**整批**结果的地方，而每份的 `backupDir` 正躺
 * 在各自的结果里。写在写盘那一步（逐份）的话，同一批里的后一份会把前一份顶掉——
 * 批量覆盖后点「恢复」，回来的就只剩最后那个技能。
 *
 * 【为什么空表时什么都不做】一次普通导入（没覆盖）不该抹掉「还能恢复上一次覆盖」这件事：
 * 用户先覆盖、又顺手装了别的包，再想撤销那次覆盖时，那颗钮还得有用。
 */
function rememberOverwritten(outcomes: readonly PackOutcome[]): void {
  const targets: RestoreTarget[] = [];
  for (const one of outcomes) {
    const { backedUp, backupDir, dirName } = one.result;
    // 三样都要有才记：没覆盖 / 没留档路径 / 没目录名，都拼不出可恢复的一份。
    if (backedUp === true && backupDir !== undefined && dirName !== "")
      targets.push({ dirName, backupDir });
  }
  if (targets.length > 0) rememberRestoreTargets(targets);
}

/**
 * 这一批里有没有「值得点开看」的东西（2026-12-12）：有失败、有文件被丢，或这一份是**覆盖**。
 *
 * 覆盖也算：覆盖会删掉旧版里的文件（新增/改写/删除三个数），用户得能查「我那 12 个资料
 * 被换掉几个」——只在回执里说一句不够，那三个数在一句话里很难核对。
 * 三者都没有时，详情里只会是一串「写进去 N 个 / 丢了 0 个」——那不是信息，是噪音。
 */
function hasNoise(outcomes: readonly PackOutcome[]): boolean {
  return outcomes.some(
    (one) => !one.result.ok || one.stats.dropped > 0 || one.stats.overwrite !== undefined
  );
}

function toDetail(one: PackOutcome): SkillPackImportDetail {
  return {
    // 装成了就用**技能自己的名字**（目录名），而不是压缩包名（2026-12-12 真机）：
    // 详情那一行原本写的是「《pack》 · 新增 0 个…」——用户手里那份 zip 叫 pack.zip，
    // 而装进来的技能叫 novel-assistant-pro，两行并排放在一起像是两样东西。
    // 【失败时也优先用它（2026-12-13）】同名那一档手里有冲突的目录名（`dirName` 非空），
    // 那时写压缩包名会造出同样的错觉：「回执说 novel-assistant-pro，详情说 pack」。
    // 其余失败没有落点可言，退回 `label`——那是用户此刻唯一认得的标识。
    label: one.result.dirName !== "" ? one.result.dirName : one.label,
    ok: one.result.ok,
    reason: one.result.reason ?? "",
    entries: one.stats.entries,
    files: one.stats.files,
    dropped: one.stats.dropped,
    droppedNames: one.stats.droppedNames,
    // 【失败项给空表（2026-12-13）】没装成时一个文件都没落盘，说「说明里点到的那 9 个没写进来」
    // 是句半真半假的话——真正的原因是这一份压根没进去（首行已经写了原因）。
    // 写盘失败（`writePack` 的 catch）同样给空表，见那里的注释。
    missingNames: one.result.ok ? one.stats.missingMentions : [],
    ...(one.stats.overwrite === undefined ? {} : { overwrite: one.stats.overwrite })
  };
}

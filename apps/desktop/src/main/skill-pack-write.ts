/**
 * 把收好的文件写进技能根，并给出「写进去之后怎么回话」（2026-12-12）。
 *
 * 【为什么单独一份文件】覆盖导入这一轮给写盘加了两件事：旧目录先留档、改动按路径计数。
 * 这些与「解包 / 认目录名 / 判上限」无关；留在 `skill-pack-import-service.ts` 里会把它顶过
 * 800 行预算。判据仍然只有一份：**收什么文件**在导入服务里定，**怎么落盘**只在这里。
 */
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isPathUnderRoot, listSkillFiles } from "@mochen/fs-store";
import { SKILL_FILE_NAME, type SkillPackImportResult } from "@mochen/contracts";
import { no, ok, reasonOf } from "./skill-pack-result.js";

/** 待写的一份文本文件：`rel` 是相对技能目录的 posix 路径。 */
export interface PackFile {
  rel: string;
  data: Uint8Array;
}

/** 被丢下的条目（计数 + 名字，名字用来回答「说明里点到了哪个没写进来的文件」）。 */
export interface DroppedCounts {
  /** 扩展名不在白名单：脚本 / 可执行 / 图片等。 */
  nonText: number;
  /** 文件名在 Windows 上写不下去。 */
  illegalName: number;
  /** 与先出现的条目只差大小写。 */
  duplicate: number;
  /** 被丢下的文件名（相对技能目录）。 */
  names: string[];
}

export function noDrops(): DroppedCounts {
  return { nonText: 0, illegalName: 0, duplicate: 0, names: [] };
}

/**
 * 覆盖导入时旧目录挪去哪儿（2026-12-12）：`<技能根>/.backup/<dir>-<时间戳>/`。
 *
 * 【为什么留档是硬要求】覆盖会把「包里没有、但用户自己加过 / 改过」的文件一起抹掉。
 * 这个应用里技能是用户可以手改的资产（真机上就有人改过 SKILL.md 的触发语），
 * 静默抹掉等于替他删文件。留档之后回执把路径写出来，他随时能捞回来。
 * 【为什么不做「只有存在包外文件才留档」的省事版】那要先知道哪些算「包外」，
 * 而判断依据只能是上一版包——会话里没有它。为省一次 rename 去猜，不如一律留档。
 */
export const SKILL_BACKUP_DIR_NAME = ".backup";

/**
 * 同一个技能最多留几份留档（2026-12-12）。
 *
 * 【为什么必须有个上限】留档目录名带时间戳，覆盖几次就攒几份。用户每改一版导一次，
 * 一个月下来 `.backup` 里躺着几十份完整的旧技能——盘上的增长没人看得见，也没人会去清。
 * 三份足够回答「我上一次、上上次改的是什么」；更早的那几版真要用，用户本该另存一份。
 */
export const SKILL_BACKUP_KEEP = 3;

/**
 * 这个名字是不是「某个技能的留档目录」（2026-12-12）。
 *
 * 【为什么不能 `startsWith(\`${skill}-\`)` 了事】技能名里可以带短横线（`a-b` 很常见）。
 * 清 `a` 的旧档时，`a-b-2026-…` 逐字满足 `startsWith("a-")`——那是**另一个技能**唯一的退路，
 * 删掉它就等于替用户销毁了别人的历史。所以前缀之后那一段必须**整体**长得像时间戳
 * （`stashOld` 用 ISO 拼的：冒号与点都换成短横线）才算自己的。
 */
function isBackupOf(entryName: string, skill: string): boolean {
  const prefix = `${skill}-`;
  return entryName.startsWith(prefix) && STAMP_SHAPE.test(entryName.slice(prefix.length));
}

/** 留档目录名里那段时间戳的形状（与 `stashOld` 拼法同源，见那里的 `toISOString`）。 */
const STAMP_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

/**
 * 只留最近 `SKILL_BACKUP_KEEP` 份留档，返回**真的删掉**了几份（2026-12-12）。
 *
 * 范围只有 `<技能根>/.backup` 这一层、且只碰名字匹配该技能的那几个目录：不递归、不进技能目录。
 * 删失败了不算「清掉了」——回执里那个数字只说成功的，否则用户按它去数会少一份。
 *
 * 【为什么恢复那一版也复用它（2026-12-13）】恢复同样会往 `.backup` 里多放一份（当前这一版），
 * 上限就该是同一个数：「最多留 3 份」是留档目录的规矩，不是覆盖那条路自己的规矩。
 */
export async function pruneBackups(root: string, skill: string): Promise<number> {
  const backupRoot = path.join(root, SKILL_BACKUP_DIR_NAME);
  const entries = await readdir(backupRoot, { withFileTypes: true }).catch(() => []);
  // 时间戳是 ISO 形状：字典序就是时间序，最旧的在前面，不必再解析成 Date 去比。
  const mine = entries
    .filter((entry) => entry.isDirectory() && isBackupOf(entry.name, skill))
    .map((entry) => entry.name)
    .sort();
  const doomed = mine.slice(0, Math.max(0, mine.length - SKILL_BACKUP_KEEP));
  let removed = 0;
  for (const name of doomed) {
    const done = await rm(path.join(backupRoot, name), { recursive: true, force: true }).then(
      () => true,
      () => false
    );
    if (done) removed += 1;
  }
  return removed;
}

/** 回执里「说明点到了、但没写进来」最多点几个（2026-12-12）：回执不是文件清单。 */
const REFERENCED_SHOWN = 3;

export interface WriteOptions {
  /** 技能根（留档要建在它下面）；调用方已经判过非空。 */
  root: string;
  /** 目标目录已经存在 = 这一次是覆盖（旧目录先留档，再整体替换）。 */
  overwrite: boolean;
}

export interface WriteOutcome {
  result: SkillPackImportResult;
  /** 改动计数（只有覆盖时有意义，首次安装三个数都是「新增」）。 */
  added: number;
  changed: number;
  removed: number;
  /** 旧目录留档位置；没覆盖时是空串。 */
  backupDir: string;
  /**
   * 「说明里点到、但没写进来」的文件名，**全量**（2026-12-13）。
   * 回执只点 3 个 + 「等 N 个」，而那个数字在界面上必须查得到——否则用户只能自己
   * 回 SKILL.md 正文里逐个核对，哪几个是「说明点到的」（真机上就是这么卡住的）。
   */
  missingMentions: string[];
}

/**
 * 写盘：一条一条落，写之前每一条都再判一次「还在目标目录之下」（realpath 级）。
 */
export async function writePack(
  dir: string,
  dirName: string,
  displayName: string,
  files: readonly PackFile[],
  dropped: DroppedCounts,
  /** 技能入口正文：只为回答「说明里点到了哪个没写进来的文件」，不写盘、不进正文。 */
  skillText: string,
  opts: WriteOptions
): Promise<WriteOutcome> {
  let stash: {
    backupDir: string;
    added: number;
    changed: number;
    removed: number;
    /** 这一次顺手清掉了几个更早的留档（0 = 没清，回执里也就不提）。 */
    pruned: number;
  } | null = null;
  try {
    if (opts.overwrite) stash = await stashOld(opts.root, dir, files);
    await mkdir(dir, { recursive: true });
    for (const file of files) {
      const full = path.join(dir, ...file.rel.split("/"));
      // 形状闸（层数 / 穿越 / 扩展名）在上游已经过了一遍，这里再判「真实位置」：
      // 目标目录里若有人预先埋了一个指向别处的软链，只有 realpath 才看得穿。
      if (!(await isPathUnderRoot(full, dir))) throw new Error(`技能路径越界：${file.rel}`);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, file.data);
    }
  } catch (err) {
    return {
      result: no(`装不上这个技能包：${reasonOf(err)}`, "写盘失败"),
      added: 0,
      changed: 0,
      removed: 0,
      backupDir: stash?.backupDir ?? "",
      // 一个文件都没落地，就谈不上「说明里点到的哪个没写进来」：给全量也没意义。
      missingMentions: []
    };
  }
  // 回执里带上 frontmatter 里的名字：技能库那张卡显示的是它，只说目录名的话
  // 用户在一屏卡片里找不到刚落下来的那一份（目录名是 slug，常常对不上眼睛看到的字）。
  const label =
    displayName === dirName ? `《${displayName}》` : `《${displayName}》（目录 ${dirName}）`;
  const head =
    stash === null
      ? `装好了${label}：写进去 ${files.length} 个文本文件。`
      : `覆盖了${label}：新增 ${stash.added} 个文件、改写 ${stash.changed} 个、` +
        `删除 ${stash.removed} 个（按路径计）。`;
  // 「说明点到、但没写进来」的全量先算出来（2026-12-13）：回执只点 3 个，剩下的那半句
  // 「（等 N 个）」必须有地方查——它就是这一份清单，随 `missingMentions` 交给详情。
  const missingMentions = referencedDropped(dropped.names, skillText);
  const result = ok(
    head +
      droppedNote(dropped) +
      referencedDroppedNote(missingMentions) +
      (stash === null
        ? // 「装好 ≠ 这一轮生效」与市场那条口径一致：用户真正缺的信息是下一步按哪颗钮。
          // 干净装进来的技能默认就是可用的（不在本书停用清单里），缺的只是「挂进这一轮」这一步。
          "技能库里已经能看到它，这张卡上点「挂入」就带进这一轮的上下文。"
        : `\n旧的那份留档在 ${stash.backupDir}（只存在于旧版里的内容从这儿取）。` +
          (stash.pruned > 0
            ? `\n已清掉更早的 ${stash.pruned} 份留档（这个技能最多留 ${SKILL_BACKUP_KEEP} 份）。`
            : "") +
          "技能库里还是那一条卡，不是两条。"),
    dirName,
    files.length
  );
  return {
    // 留档路径也进契约（2026-12-12）：界面上光有回执里那一句还不够，
    // 「打开留档目录」那颗钮要有个依据（`backedUp`），而不是回去解析中文。
    result: stash === null ? result : { ...result, backupDir: stash.backupDir, backedUp: true },
    added: stash?.added ?? files.length,
    changed: stash?.changed ?? 0,
    removed: stash?.removed ?? 0,
    backupDir: stash?.backupDir ?? "",
    missingMentions
  };
}

/**
 * 旧目录挪去留档，并算出「新增 / 改写 / 删除」（2026-12-12）。
 *
 * 三个数按**路径**算，不是按字节：用户要的是「我原来那 12 份资料，这次被换掉了几个」。
 * 改写只算**内容真的变了**的同名路径——同一份包再导一次时，说「改写了 12 个」是假话。
 * 旧目录的清单借 `listSkillFiles`（全仓唯一那份「技能目录里有什么」的判定），
 * 不在这里另写一遍遍历。
 */
async function stashOld(
  root: string,
  dir: string,
  files: readonly PackFile[]
): Promise<{ backupDir: string; added: number; changed: number; removed: number; pruned: number }> {
  // 时间戳进目录名：同一分钟内覆盖两次也不会撞（撞了 rename 会失败，而失败不该是常态）。
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = path.basename(dir);
  const backupDir = path.join(root, SKILL_BACKUP_DIR_NAME, `${base}-${stamp}`);
  await mkdir(path.dirname(backupDir), { recursive: true });
  await rename(dir, backupDir);
  // 清旧档放在统计之前：清的只是**更早的**那几份，刚 rename 出来的这一份不受影响。
  const pruned = await pruneBackups(root, base);

  const listed = await listSkillFiles(path.dirname(backupDir), path.basename(backupDir));
  const prefix = `${path.basename(backupDir)}/`;
  const oldRels = new Set(listed.map((one) => one.slice(prefix.length)));
  // `listSkillFiles` 的口径是「**附属**文件」，入口那份 SKILL.md 不在里面（它由
  // skillReadFile 单独读）。可改动计数得说清「SKILL.md 也被改写了」，所以把入口补进来；
  // 旧目录里的真名可能是 `skill.md`（落盘收紧是 2026-12-12 才统一的），认名字不认大小写。
  const entryName = (await readdir(backupDir).catch(() => [] as string[])).find(
    (one) => one.toLowerCase() === SKILL_FILE_NAME.toLowerCase()
  );
  if (entryName !== undefined && (await stat(path.join(backupDir, entryName)).catch(() => null)))
    oldRels.add(SKILL_FILE_NAME);
  const newRels = new Set(files.map((one) => one.rel));
  let added = 0;
  let changed = 0;
  for (const file of files) {
    if (!oldRels.has(file.rel)) {
      added += 1;
      continue;
    }
    const before = await readFile(path.join(backupDir, ...file.rel.split("/"))).catch(() => null);
    if (before === null || !before.equals(Buffer.from(file.data))) changed += 1;
  }
  let removed = 0;
  for (const rel of oldRels) if (!newRels.has(rel)) removed += 1;
  return { backupDir, added, changed, removed, pruned };
}

/** 丢掉的条目那一句：没有就没有，别在回执里补一句「丢了 0 个」。 */
function droppedNote(dropped: DroppedCounts): string {
  const total = dropped.nonText + dropped.illegalName + dropped.duplicate;
  if (total === 0) return "";
  // 只有非文本这一档时保留原来那句话：同一件事不必换一种说法。
  if (dropped.illegalName === 0 && dropped.duplicate === 0)
    return `丢了 ${total} 个非文本文件，未写入。`;
  const parts: string[] = [];
  if (dropped.nonText > 0) parts.push(`${dropped.nonText} 个非文本文件`);
  if (dropped.illegalName > 0) parts.push(`${dropped.illegalName} 个文件名里有 Windows 不认的字符`);
  if (dropped.duplicate > 0) parts.push(`${dropped.duplicate} 个与先出现的只差大小写`);
  return `丢了 ${total} 个文件，未写入（${parts.join("、")}）。`;
}

/**
 * 「说明里点到、但没写进来」的文件名，**全量**（2026-12-13）。
 *
 * 判据（与 2026-12-12 那一版一字不变）：basename 在正文里出现过、按 basename 去重、
 * 保持导入时的原序。**为什么不按整条路径判**：SKILL.md 里写的是 `scripts/anti-ai-scan.py`
 * 也可能是 `./scripts/anti-ai-scan.py`，甚至只说文件名——按 basename 才认得出是同一件事。
 *
 * 【为什么抽成单独一个函数】回执按 3 个截断，而「截断」是**界面**的决定：
 * 主进程必须先把全量交出去，用户点开详情才能看到「等 9 个」里的那 9 个是哪 9 个。
 * 上一版把全量算完就丢掉，只留 3 个进回执——真机上那句「（等 9 个）」于是无处可查，
 * 用户得自己回正文里逐个核对哪几个是「说明点到的」（他手里 20 个被丢文件）。
 */
function referencedDropped(names: readonly string[], skillText: string): string[] {
  const hit: string[] = [];
  const seen = new Set<string>();
  for (const rel of names) {
    const base = path.posix.basename(rel);
    if (base === "" || !skillText.includes(base)) continue;
    const key = base.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    hit.push(rel);
  }
  return hit;
}

/**
 * 回执里「说明点到了、但没写进来」那一句（2026-12-12）。
 *
 * 【为什么补这一句】用户看到的只是「丢了 20 个非文本文件」，那是个数字，等于什么都没说；
 * 而这份技能的 SKILL.md 里写着「运行 scripts/anti-ai-scan.py」。数字与正文一对不上，
 * 用户只能自己去翻包、再猜哪些步骤现在做不了了。点出名字，他一眼知道少的是哪几步。
 *
 * 【为什么按 basename 在正文里出现过才点名】包里的脚本常有一半是作者自用的工具
 * （打包脚本、测试脚本），正文一个字都没提；全点名会把「无害」也说得像损失。
 *
 * 上限 3 个，多的写「等 N 个」：回执不是文件清单——那 N 个去哪儿查，见 `missingMentions`。
 */
function referencedDroppedNote(hit: readonly string[]): string {
  if (hit.length === 0) return "";
  const shown = hit.slice(0, REFERENCED_SHOWN);
  const rest = hit.length - shown.length;
  const tail = rest > 0 ? `（等 ${rest} 个）` : "";
  return (
    `\n这份技能的说明里点到的这几个文件没写进来：${shown.join("、")}${tail}。` +
    "依赖它们的步骤会退化成纯提示词，需要你自己做。"
  );
}

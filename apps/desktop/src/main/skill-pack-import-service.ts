import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  SKILL_FILE_NAME,
  marketTargetDir,
  type SkillPackImportResult
} from "@mochen/contracts";
import {
  isSkillTextFile,
  parseSkillRelPath,
  readArchiveZip,
  SKILL_SUB_PATH_MAX_DEPTH,
  SKILL_TEXT_EXTENSIONS
} from "@mochen/fs-store";
import { safeEntryName } from "./book-archive.js";
import { handleTrusted } from "./ipc-guard.js";
import {
  batchLimitProblem,
  emptyStats,
  no,
  reasonOf,
  summarize,
  type PackOutcome,
  type PackStats
} from "./skill-pack-result.js";
import {
  depthOfEntry,
  exists,
  findSkillFile,
  frontmatterName,
  hasWindowsIllegalName,
  isDir,
  isFile,
  isJunkEntry,
  isSkillMdName,
  missingFieldsNotice,
  missingFrontmatterFields,
  pickDirName
} from "./skill-pack-names.js";
import {
  noDrops,
  writePack,
  type DroppedCounts,
  type PackFile,
  type WriteOutcome
} from "./skill-pack-write.js";

/** electron 的 ipcMain.handle 的窄形状（与 skill-market-service 同款）：装配处传进来，测试处传注册表。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

/**
 * 技能包导入（2026-12-12）。
 *
 * 【这件事为什么必须只写在主进程】用户手里的技能是 SkillHub 上一个 zip，或者解压出来的一
 * 个文件夹。渲染层既读不了盘也弹不出对话框，这两件事本来就只能在这里做；更要紧的是
 * **写盘落点**：落点由这里按 SKILL.md 的目录名自己拼，渲染层连一个路径都递不进来。
 *
 * 【与 `skill-market-service.ts` 同一条纪律，逐条照抄】
 * 1. 只往全局技能目录写，绝不碰书目录（书是用户的作品，应用不往里塞文件）。
 * 2. 目录名必须过 `MARKET_DIR_NAME_RE`（拼绝对路径前唯一的安全线，规则住在 contracts 的
 *    `marketTargetDir`——这里不另写一份正则）。
 * 3. 同名目录已存在就**拒**，不覆盖：覆盖会毁掉用户自己改过的那份技能。
 * 4. 回执永远是一句中文（成功也是），UI 有统一的落点。
 *
 * 【两条硬闸：只收文本、单包有上限】
 * - **只留 `.md .txt .json .yaml .yml`**：技能包里常带 `install.ps1`、`run.js` 这类东西，
 *   把可执行/脚本落进用户的机器是这条通路最不能犯的错。白名单住在 fs-store 的
 *   `SKILL_TEXT_EXTENSIONS`，与「读得到哪些文件」是同一份判据（导入收进来、读却拒掉，
 *   就是「明明在里面，模型说没有」）。丢掉的个数在回执里**如实说**，不静默。
 * - **条目 ≤ 200、总字节 ≤ 5 MB**：技能是提示词文本，正常一份几十 KB。超了不是技能包，
 *   而超限的两种情况要说清是哪一条超了——一句「导入失败」等于让用户自己去猜。
 *
 * 【路径安全】包里的名字一律先过 `safeEntryName`（zip 那条，与整本备份同一份穿越判据），
 * 再拼进目标目录前过 `isPathUnderRoot`（realpath 级，看得穿软链）。两道都不新造。
 *
 * 【包里「不属于技能」的东西，逐类分开处理（2026-12-12）】
 * - 目录条目（名字以 `/` 结尾）、macOS 的 `__MACOSX/` 与 `._xxx`、点开头的目录与文件：
 *   **直接丢，也不计入「丢了几个」**。它们不是用户以为会丢的资料，混进同一个数字里，
 *   用户会以为自己的参考资料少了半截。
 * - 扩展名不在白名单（脚本 / 可执行 / 图片）：丢并计数——这一类真的是「你给了、我不收」。
 * - 文件名在 Windows 上不合法（`:` `*` `?` `"` `<` `>` `|`，或段尾是空格 / 点）：丢并计数。
 *   不丢就会写盘失败或者被系统悄悄改名（`a.md.` 变成 `a.md`），用户拿到一份缺页的技能。
 * - 与先出现的条目只差大小写的同名文件：丢并计数。Windows 的文件名不分大小写，
 *   后写的那份会静默盖掉前一份，而回执里还写着两个文件都收进来了。
 *
 * 【一个包只认一份 SKILL.md —— 认层级最浅的那份（2026-12-12）】
 * 真实技能包常带 `references/templates/SKILL.md` 这类**示例模板**；旧实现见到两份就整包拒，
 * 于是最正常的那类包一个都导不进来。现在按层级取最浅的一份当技能根，只有**同一层出现多份**
 * 才算错（那才真的分不清谁是入口），且报错里逐条列出路径。
 *
 * 【上限按「解压后的全部条目」算（2026-12-12）】
 * 200 条 / 5 MB 是「这个包本身有多大」的闸，不是「我收了多少文件」的账。系统垃圾与目录条目
 * 虽然不写盘、也不计入「丢了几个」，但它们照样是解压时要过一遍的东西；按「收下来的文件数」算，
 * 一个塞了三百条 `__MACOSX` 的包就绕过了条数上限（解压与读盘的开销已经花掉了）。
 * 于是两本账分开：闸看全部条目，回执只说真的丢了的那几类。
 *
 * 【技能入口的名字：识别放宽，落盘收紧（2026-12-12）】
 * 认得 `SKILL.md` / `skill.md` / `Skill.md`（大小写不敏感），但落盘统一改写成 `SKILL.md`。
 * 扫描器与读取路径只认这一个名字；识别放宽之后，那两处不必再各开一条「大小写不敏感」的岔路，
 * 判据仍然只有一份。而这类包真不少：手写的、记事本另存的、别家规范各一套。
 */

/** 单包能收的文件条目数上限：技能是一份方法 + 几页参考资料，两百条已经宽到离谱。 */
export const SKILL_PACK_MAX_ENTRIES = 200;
/** 单包解压后总字节上限（5 MB）：与 `SKILL_CONTENT_MAX_BYTES` 同量级的口径，只是按整包算。 */
export const SKILL_PACK_MAX_BYTES = 5 * 1024 * 1024;

/** 与 pick-directory / import-service 同形的窄接口：dialog 的重载签名不好直接对接可测试的窄面。 */
export interface SkillPackDialogLike {
  showOpenDialog(options: {
    title: string;
    filters: { name: string; extensions: string[] }[];
    // 只声明本服务真会用的三档：类型收窄之后装配层可以把 options 原样递给 Electron 的
    // `showOpenDialog(win, options)`，不必在那边再写一次 `as` 断言（断言会把拼错的属性吞掉）。
    // `multiSelections`（2026-12-12）：zip 那条要能一次选好几个包，见 fromZip。
    properties: ("openFile" | "openDirectory" | "multiSelections")[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface SkillPackImportServiceDeps {
  /**
   * 全局技能根。**借只读那套的 `dirOf("global")`** 递进来（装配处把 `skillService.dirOf` 接上）：
   * `<appData>/…/skills` 这一处路径全仓只许拼一次，这里再拼一份就是第二份「技能在哪」的判定。
   * 返回 null = 装配漏了，一律拒，不猜一个目录去写。
   */
  globalSkillsDir: () => string | null;
  dialog: SkillPackDialogLike;
  /** 读文件字节（测试缝；默认 fs.readFile）。 */
  readBytes?: (filePath: string) => Promise<Buffer>;
}

export interface SkillPackImportService {
  /** 选一个或多个 zip，逐个解包导入（2026-12-12 起多选，上限见 `SKILL_PACK_BATCH_MAX`）。 */
  fromZip(): Promise<SkillPackImportResult>;
  /** 选一个目录：它自带 SKILL.md，或下面多个技能子目录（后者逐个导入）。 */
  fromFolder(): Promise<SkillPackImportResult>;
  /**
   * 覆盖重导（2026-12-12）：只认「上一批里因同名被拒」的那几份，旧目录先留档再整体替换。
   * 没有可覆盖的对象时回一句中文（`ok: false`）——不弹框、不猜路径。
   */
  fromOverwrite(): Promise<SkillPackImportResult>;
}

/** 会话里的「刚才被同名拒掉的那一份」（2026-12-12）：不落盘、不进 IPC 参数。 */
interface SameNameReject {
  kind: "zip" | "folder";
  /** 源：zip 的绝对路径，或那个技能子目录的绝对路径。 */
  source: string;
  /** 汇总里点名用（压缩包名去扩展名 / 目录名）。 */
  label: string;
}

export function createSkillPackImportService(
  deps: SkillPackImportServiceDeps
): SkillPackImportService {
  const readBytes = deps.readBytes ?? ((p: string) => readFile(p));

  /**
   * 「刚才被同名拒掉」的那几份（2026-12-12）。**只在内存里**：它是「重试刚才那一下」的凭据，
   * 进程重启后自然消失——把绝对路径落进盘就等于开了一条「记住任意路径」的旁路。
   */
  const sameName: SameNameReject[] = [];

  /** 全局技能根；没配好返回 null（调用方拒，不猜路径）。 */
  function rootDir(): string | null {
    const dir = deps.globalSkillsDir();
    return dir === null || dir.trim() === "" ? null : dir;
  }

  /**
   * 落点与「同名」判定。
   *
   * 【为什么这里用 stat 而不是 `scanSkills`】市场那边问的是「有没有装过**一条技能**」
   * （有同名目录且读得到 SKILL.md），这里问的是「这个名字占没占上」——目录在就占上了。
   * 拿 scanSkills 判的话，一个没有 SKILL.md 的同名目录会被当成「没装过」然后被写进去。
   *
   * `allowExisting`（2026-12-12）：只有「覆盖刚才被同名拒掉的那一份」这一条路会传 true。
   * 它不改变判据，只是把「同名」从拒绝改成「我知道它在那儿，交给写盘那头先留档」。
   */
  async function targetOf(
    dirName: string,
    allowExisting: boolean
  ): Promise<
    | { ok: true; dir: string; root: string; existed: boolean }
    | { ok: false; result: SkillPackImportResult }
  > {
    const root = rootDir();
    if (root === null)
      return {
        ok: false,
        result: no("装不上这个技能包：全局技能目录没配好。", "全局技能目录没配好")
      };
    // 三个候选都没取到名字：路径拼不出来，这一步与「名字不合法」是同一档拒绝。
    if (dirName === "")
      return {
        ok: false,
        result: no(
          "这个技能包取不出合法的目录名：技能名、文件夹名、压缩包文件名里都没有英文或数字。" +
            "改成英文名再导入一次（不会替你编一个名字）。",
          "取不出合法的目录名"
        )
      };
    const dir = marketTargetDir(root, dirName);
    if (dir === null)
      return {
        ok: false,
        result: no(
          `装不上这个技能包：「${dirName}」不是合法的目录名（只能用小写英文、数字、点、下划线、短横线），` +
            "把文件夹改成英文名再导入一次。",
          "目录名不合法"
        )
      };
    const existed = await exists(dir);
    if (existed && !allowExisting)
      return {
        ok: false,
        // 带上 dirName（2026-12-13）：这一档是**唯一**「失败也知道落点叫什么」的情况。
        // 真机上 zip 叫 pack.zip、技能叫 novel-assistant-pro，详情只写「《pack》」会让人
        // 以为冲突的是另一份东西（回执里那个名字才是真正撞上的）。
        result: {
          ...no(
            `已经有一份同名的技能（${dirName}）了，不会覆盖你手里那份。` +
              "要换成新的：点回执下面那颗「覆盖同名技能」，旧的那份会先留档，再整体换成这个包。",
            "已有一份同名技能"
          ),
          dirName
        }
      };
    return { ok: true, dir, root, existed };
  }

  /** 单包上限的两道：条目数与总字节。返回 null = 没超。 */
  function limitProblem(entries: number, bytes: number): string | null {
    if (entries > SKILL_PACK_MAX_ENTRIES)
      return `这个包里有 ${entries} 个文件，超过 ${SKILL_PACK_MAX_ENTRIES} 个的上限——技能包不该长这样，确认选对了文件。`;
    if (bytes > SKILL_PACK_MAX_BYTES)
      return `这个包解压后有 ${Math.round(bytes / 1024 / 1024)} MB，超过 ${Math.round(
        SKILL_PACK_MAX_BYTES / 1024 / 1024
      )} MB 的上限——技能是提示词文本，这么大的多半不是技能。`;
    return null;
  }

  /**
   * 选 zip 导入（2026-12-12 起支持多选）。
   *
   * 【为什么改成多选】用户一次下好几个包是常态；旧实现只认 `filePaths[0]`，
   * 后面几个被静默忽略——用户以为都装了，回头在技能库里找另外几个，找不到。
   * 现在逐份装、互不影响，最后一句汇总；超上限就整批拒（见 batchLimitProblem）。
   */
  async function fromZip(): Promise<SkillPackImportResult> {
    const picked = await deps.dialog.showOpenDialog({
      title: "选择技能包（zip，可多选）",
      filters: [
        { name: "技能包", extensions: ["zip"] },
        { name: "所有文件", extensions: ["*"] }
      ],
      properties: ["openFile", "multiSelections"]
    });
    if (picked.canceled || picked.filePaths.length === 0) return no("");
    // 新一轮导入开始：上一次的「覆盖机会」作废（它只对刚才那一批有意义）。
    sameName.length = 0;
    const tooMany = batchLimitProblem(picked.filePaths.length);
    if (tooMany !== null) return no(tooMany, "超过一次 20 份的上限");
    const outcomes: PackOutcome[] = [];
    // 一份一份来：任何一份失败都不影响已经装好的那几份（不回滚，盘上是什么就说什么）。
    for (const filePath of picked.filePaths) outcomes.push(await importZipFile(filePath));
    return summarize(outcomes);
  }

  /**
   * 装一个 zip（批量里的「一份」）。`label` = 压缩包名，汇总里用它点名。
   * `overwrite` = 这一次是「覆盖刚才被同名拒掉的那一份」（旧目录先留档，见 skill-pack-write.ts）。
   */
  async function importZipFile(filePath: string, overwrite = false): Promise<PackOutcome> {
    const label = path.basename(filePath, path.extname(filePath));
    const stats = emptyStats();
    const result = await importZipFileResult(filePath, overwrite, stats);
    return { label, result, stats };
  }

  async function importZipFileResult(
    filePath: string,
    overwrite: boolean,
    stats: PackStats
  ): Promise<SkillPackImportResult> {
    if (!(await isFile(filePath))) return no("读不到这个文件，换一个试试。", "读不到这个文件");
    const info = await stat(filePath).catch(() => null);
    // 压缩包自己就超过解压上限时不可能装得下：先按盘上大小挡一道，省得为一个炸弹先解压一遍。
    if (info !== null && info.size > SKILL_PACK_MAX_BYTES)
      return no(
        `这个 zip 本身就有 ${Math.round(info.size / 1024 / 1024)} MB，超过单包 ${Math.round(
          SKILL_PACK_MAX_BYTES / 1024 / 1024
        )} MB 的上限——技能是提示词文本，这么大的多半不是技能。`,
        `zip 超过 ${Math.round(SKILL_PACK_MAX_BYTES / 1024 / 1024)} MB`
      );
    const bytes = await readBytes(filePath).catch(() => null);
    if (bytes === null) return no("读这个文件时出错，换一个试试。", "读这个文件时出错");

    let archive: { name: string; data: Uint8Array }[];
    try {
      archive = readArchiveZip(bytes);
    } catch (err) {
      return no(`这份文件不是可用的技能包：${reasonOf(err)}`, "不是可用的 zip 包");
    }

    // 上限按**解压后的全部条目**算（2026-12-12）：系统垃圾与目录条目虽然不写盘、也不计入
    // 「丢了几个」，但它们照样是解压时要过一遍的东西。按「收下来的文件数」算，一个塞了
    // 三百条 `__MACOSX` 的包就绕过了 200 条上限，而解压与读盘的开销早就发生了。
    const over = limitProblem(
      archive.length,
      archive.reduce((sum, entry) => sum + entry.data.byteLength, 0)
    );
    if (over !== null) return no(over, "超过单包的文件数 / 大小上限");

    let entries: { name: string; data: Uint8Array }[];
    try {
      entries = archive
        // 目录条目（名字以 / 结尾）不是文件：既不写盘，也不计入「丢了几个」——
        // 混进去就会把「包里有几个空文件夹」说成「用户丢了几份资料」。
        .filter((entry) => !entry.name.endsWith("/"))
        .map((entry) => ({ name: safeEntryName(entry.name), data: entry.data }))
        // macOS 打的包会带 `__MACOSX/`、`._xxx`，还有 `.git/` 这类点目录：一律丢，不计数。
        .filter((entry) => !isJunkEntry(entry.name));
    } catch (err) {
      return no(`这份文件不是可用的技能包：${reasonOf(err)}`, "包里有越界的路径");
    }
    if (entries.length === 0) return no("这个压缩包里没有文件。", "压缩包里没有文件");
    stats.entries = entries.length;

    // 技能根 = **层级最浅**的那份 SKILL.md 所在的目录（包内路径）。带一层外壳
    // （SkillHub 的包几乎都是 `<name>/SKILL.md`）与不带外壳都认。
    // 【为什么不再「多份就拒」】真实包常把示例模板放在 `references/templates/SKILL.md`，
    // 旧实现见到第二份就整包拒，最正常的一类包一个都导不进来。
    const skillMds = entries.filter((entry) => isSkillMdName(path.posix.basename(entry.name)));
    if (skillMds.length === 0)
      return no(
        `这个包里没有 ${SKILL_FILE_NAME}（大小写不敏感）——技能包至少要有一份它。`,
        `没有 ${SKILL_FILE_NAME}`
      );
    const shallowest = Math.min(...skillMds.map(depthOfEntry));
    const roots = skillMds.filter((entry) => depthOfEntry(entry) === shallowest);
    if (roots.length > 1)
      return no(
        `这个包里有 ${roots.length} 份 ${SKILL_FILE_NAME} 在同一层（${roots
          .slice(0, 5)
          .map((entry) => entry.name)
          .join("、")}${roots.length > 5 ? ` 等 ${roots.length} 份` : ""}），` +
          "分不清哪一份是技能入口——一个包只装一个技能，把其余几份挪走再导入。",
        "同层有多份 SKILL.md"
      );
    const skillMd = roots[0]!;
    const innerRoot = path.posix.dirname(skillMd.name);
    // 【"." 也要当成「没有外壳」】`path.posix.dirname("SKILL.md")` 给的是 `"."` 而不是空串。
    // 2026-12-12 真机抓到的：SkillHub 下载的包就是根目录直接放 SKILL.md，于是外壳名算成 `"."`、
    // 过一遍 slug 变成空串，整包被判「目录名不合法」——**真包一个都导不进来**。
    const shell = innerRoot === "" || innerRoot === "." ? "" : innerRoot;

    // 必填格先判：缺 name / description 的包装进去只会变成一张认不出的卡（见 missingFrontmatterFields）。
    const skillText = Buffer.from(skillMd.data).toString("utf8");
    const missing = missingFrontmatterFields(skillText);
    if (missing.length > 0)
      return no(missingFieldsNotice(missing), `SKILL.md 缺 ${missing.join(" 和 ")}`);

    // 目录名的三段优先：包内那一层外壳 > SKILL.md frontmatter 的 name > 压缩包文件名。
    // 为什么要读 frontmatter：用户常把下载的文件改成中文名（「小说助手.zip」），
    // 那时文件名过不了白名单，而技能自己写的 name 往往是英文 slug——它才是这份技能的本名。
    const displayName = frontmatterName(skillText);
    const dirName = pickDirName([
      ...(shell === "" ? [] : [path.posix.basename(shell)]),
      displayName,
      path.basename(filePath, path.extname(filePath))
    ]);
    // 落点与同名先判：目录名不合法时，下面那句「没有能写进去的文本文件」会把人引到错的方向。
    const target = await targetOf(dirName, overwrite);
    if (!target.ok) {
      rememberSameName("zip", filePath, target.result);
      return target.result;
    }

    // 技能根之外的条目一律不写（`shell/` 之外是包里别的东西，不是这个技能的文件）。
    // 它们不计入「丢了几个」：那句话说的是「你给我的东西我没收」，而不是「包里有别的目录」。
    const dropped = noDrops();
    const seen = new Set<string>();
    const files: PackFile[] = [];
    for (const entry of entries) {
      if (shell !== "" && !entry.name.startsWith(`${shell}/`)) continue;
      let rel = shell === "" ? entry.name : entry.name.slice(shell.length + 1);
      // 技能根那份统一落成 `SKILL.md`（2026-12-12）：识别放宽了大小写，落盘收紧成一个名字，
      // 扫描器与「读附属文件」两处都不用再判大小写。只改这一份——`references/skill.md`
      // 是普通资料，顺手改名就等于替用户动了别人的文件。
      if (entry === skillMd) rel = SKILL_FILE_NAME;
      // 先判「写不下去的名字」：这类 `.md` 也是文本，混进下面那档就会在回执里被说成「非文本」。
      if (hasWindowsIllegalName(rel)) {
        dropped.illegalName += 1;
        dropped.names.push(rel);
        continue;
      }
      // 形状判据只有 fs-store 那一份：层数 ≤ 3、无穿越、扩展名白名单。
      // 白名单之外（脚本 / 可执行 / 图片…）一律丢，并计入回执那句话。
      if (parseSkillRelPath(`${dirName}/${rel}`) === null) {
        dropped.nonText += 1;
        dropped.names.push(rel);
        continue;
      }
      // Windows 的文件名不分大小写：`README.md` 与 `readme.md` 是同一个文件，后写的会
      // 静默盖掉先写的，而回执里两个都算「写进去了」。保留先出现的那个。
      const key = rel.toLowerCase();
      if (seen.has(key)) {
        dropped.duplicate += 1;
        dropped.names.push(rel);
        continue;
      }
      seen.add(key);
      files.push({ rel, data: entry.data });
    }
    if (files.length === 0)
      return no(
        `这个包里没有能写进技能目录的文本文件（只收 ${SKILL_TEXT_EXTENSIONS.join(" ")}）——` +
          "技能包至少要有一份 SKILL.md。",
        "没有能写进去的文本文件"
      );

    const written = await writePack(target.dir, dirName, displayName, files, dropped, skillText, {
      root: target.root,
      overwrite: target.existed
    });
    fillStats(stats, files.length, dropped, written, target.existed);
    return written.result;
  }

  /**
   * 选目录导入（2026-12-12 起：选中的是「装了好几个技能的父目录」时逐个装）。
   *
   * 【为什么这样分岔】用户把 SkillHub 的包解压后，常常选中的是**上一级**目录——
   * 里面躺着好几个技能子目录，每个都有自己的 SKILL.md。旧实现只认「恰好一个子目录」，
   * 遇到多个就回一句「一次只能导一个」，等于让用户手动一个个点。既然 zip 那条已经能批量，
   * 这里就顺手把「技能库」也当成一次批量：同一套 20 份上限、同一句汇总。
   *
   * 目录自己带 SKILL.md、或只有一个子目录带——行为一个字不改（走单份那条）。
   */
  async function fromFolder(): Promise<SkillPackImportResult> {
    const picked = await deps.dialog.showOpenDialog({
      title: "选择技能文件夹",
      filters: [],
      properties: ["openDirectory"]
    });
    if (picked.canceled || picked.filePaths.length === 0) return no("");
    // 同上：新的选择动作让上一次的「覆盖机会」作废。
    sameName.length = 0;
    const folder = picked.filePaths[0]!;
    if (!(await isDir(folder))) return no("读不到这个文件夹，换一个试试。", "读不到这个文件夹");

    // 入口文件的识别走 `findSkillFile`（大小写不敏感），拿到的是盘上那个**真名**。
    if ((await findSkillFile(folder)) !== null)
      return summarize([await importFolder(folder, path.basename(folder))]);
    const children = await childSkillDirs(folder);
    if (children.length === 0)
      return no(
        `这个文件夹里没有 ${SKILL_FILE_NAME}——选的应该是技能自己那一层。`,
        `没有 ${SKILL_FILE_NAME}`
      );
    const tooMany = batchLimitProblem(children.length);
    if (tooMany !== null) return no(tooMany, "超过一次 20 份的上限");
    const outcomes: PackOutcome[] = [];
    for (const child of children)
      outcomes.push(await importFolder(path.join(folder, child), child));
    return summarize(outcomes);
  }

  /** 一个目录里有几个「各带 SKILL.md」的子目录（跳过点开头与 __MACOSX）。 */
  async function childSkillDirs(folder: string): Promise<string[]> {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    const withSkill: string[] = [];
    for (const entry of entries) {
      // `__MACOSX` 是 macOS 解压时留下的影子目录，不是技能（2026-12-12）。
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "__MACOSX") continue;
      if ((await findSkillFile(path.join(folder, entry.name))) !== null) withSkill.push(entry.name);
    }
    // 排一下序：回执里那串名字是给人读的，readdir 的顺序不该让它每次不一样。
    return withSkill.sort((one, two) => one.localeCompare(two, "zh-CN"));
  }

  /**
   * 装一个技能目录（批量里的「一份」）。`label` = 目录名，汇总里用它点名。
   * `overwrite` 同 zip 那条：只有「覆盖刚才被同名拒掉的那一份」会传 true。
   */
  async function importFolder(
    skillRoot: string,
    label: string,
    overwrite = false
  ): Promise<PackOutcome> {
    const stats = emptyStats();
    return { label, result: await importFolderResult(skillRoot, overwrite, stats), stats };
  }

  async function importFolderResult(
    skillRoot: string,
    overwrite: boolean,
    stats: PackStats
  ): Promise<SkillPackImportResult> {
    const skillFileName = await findSkillFile(skillRoot);
    if (skillFileName === null)
      return no(
        `这个文件夹里没有 ${SKILL_FILE_NAME}——选的应该是技能自己那一层。`,
        `没有 ${SKILL_FILE_NAME}`
      );
    // 必填格先判（与 zip 那条同一份判据）：缺 name / description 的包装进去只是一张认不出的卡。
    const skillText = await readFile(path.join(skillRoot, skillFileName), "utf8").catch(() => null);
    if (skillText === null)
      return no(
        `读不到这个文件夹里的 ${SKILL_FILE_NAME}，检查一下它的读取权限。`,
        `读不到 ${SKILL_FILE_NAME}`
      );
    const missing = missingFrontmatterFields(skillText);
    if (missing.length > 0)
      return no(missingFieldsNotice(missing), `SKILL.md 缺 ${missing.join(" 和 ")}`);
    // 与 zip 那条同一套优先级：目录名（用户解压后看到的那层）> frontmatter 的 name。
    // 目录名常是 slug，中文命名的文件夹则靠 name 兜底——两条都不行才拒。
    const displayName = frontmatterName(skillText);
    const dirName = pickDirName([path.basename(skillRoot), displayName]);
    const target = await targetOf(dirName, overwrite);
    if (!target.ok) {
      rememberSameName("folder", skillRoot, target.result);
      return target.result;
    }
    // 收文件：子路径最多三层（与读得出来的范围对齐），点开头的目录不是技能内容。
    let count = 0;
    let bytes = 0;
    const dropped = noDrops();
    const files: PackFile[] = [];
    let limitHit: string | null = null;
    async function walk(dir: string, relDir: string, depth: number): Promise<void> {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
        if (entry.name.startsWith(".") || entry.name === "__MACOSX") continue;
        const full = path.join(dir, entry.name);
        const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (depth < SKILL_SUB_PATH_MAX_DEPTH) await walk(full, rel, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        count += 1;
        const info = await stat(full).catch(() => null);
        bytes += info?.size ?? 0;
        const over = limitProblem(count, bytes);
        if (over !== null) {
          limitHit = over;
          return;
        }
        // 技能根那份统一落成 `SKILL.md`（2026-12-12）：盘上的真名可能是 `skill.md`，
        // 识别放宽、落盘收紧，下游只认一个名字。只有根这一层改名，子目录里的同名文件是资料。
        const finalRel = relDir === "" && entry.name === skillFileName ? SKILL_FILE_NAME : rel;
        if (!isSkillTextFile(entry.name) || parseSkillRelPath(`${dirName}/${finalRel}`) === null) {
          dropped.nonText += 1;
          dropped.names.push(finalRel);
          continue;
        }
        files.push({ rel: finalRel, data: await readFile(full) });
      }
    }
    await walk(skillRoot, "", 1);
    stats.entries = count;
    if (limitHit !== null) return no(limitHit, "超过单包的文件数 / 大小上限");
    if (files.length === 0)
      return no(
        `这个文件夹里没有能写进技能目录的文本文件（只收 ${SKILL_TEXT_EXTENSIONS.join(" ")}）。`,
        "没有能写进去的文本文件"
      );

    const written = await writePack(target.dir, dirName, displayName, files, dropped, skillText, {
      root: target.root,
      overwrite: target.existed
    });
    fillStats(stats, files.length, dropped, written, target.existed);
    return written.result;
  }

  /**
   * 覆盖重导（2026-12-12）：把**上一批里因为同名被拒**的那几份，用「旧目录先留档、再整体替换」
   * 重来一遍。
   *
   * 【为什么做成一条独立的无参 IPC，而不是给导入加一个 overwrite 参数】参数就是开关：
   * 渲染层一旦能递「覆盖」，迟早会有人默认带上它，那时「用户手改过的技能被静默替换」就只是
   * 一次参数的事。这条通道认得的目标只有**主进程刚才自己拒掉的那些源**，渲染层连「覆盖谁」
   * 都说不出来，只能表达「重试」。
   *
   * 【为什么可以一次覆盖好几份】批量导入里可能有两份都撞名（用户一次下了一整套技能）。
   * 只重试一份会让另一份永远卡在「先删再导」的老路上。
   */
  async function fromOverwrite(): Promise<SkillPackImportResult> {
    if (sameName.length === 0)
      return no(
        "没有可以覆盖的导入：这颗钮只在「刚被同名拒掉」之后才有用。" +
          "先导入一次，看到「已经有一份同名的技能」这句话再点它。",
        "没有可覆盖的导入"
      );
    const targets = [...sameName];
    // 用掉就清空：覆盖是对**刚才那一下**的重试，不是一颗常驻的「覆盖任意同名」开关。
    sameName.length = 0;
    const outcomes: PackOutcome[] = [];
    for (const one of targets) {
      outcomes.push(
        one.kind === "zip"
          ? await importZipFile(one.source, true)
          : await importFolder(one.source, one.label, true)
      );
    }
    return summarize(outcomes);
  }

  /** 记下「因为同名被拒」的源（2026-12-12）：覆盖那颗钮只认这份记忆。 */
  function rememberSameName(kind: "zip" | "folder", source: string, result: SkillPackImportResult) {
    // 只有同名这一档值得记：缺 name / 超限的包再覆盖一次也还是失败。
    if (result.reason !== "已有一份同名技能") return;
    if (sameName.some((one) => one.source === source)) return;
    sameName.push({ kind, source, label: path.basename(source, path.extname(source)) });
  }

  /**
   * 详情面板要的那组数（2026-12-12）：条目数在解包时就知道，写进去/丢了几以写盘结果为准。
   *
   * 【为什么把 `dropped.names` 原样搬过去】它就是导入过程中已经攒下的那份清单
   * （哪些脚本被安全策略丢了）。回执只说「丢了 20 个」，而用户要的是「哪 20 个」——
   * 这份名字是唯一能回答它的东西；为了详情再扫一遍目录既慢，也会扫出别的时点的结果。
   */
  function fillStats(
    stats: PackStats,
    collected: number,
    dropped: DroppedCounts,
    written: WriteOutcome,
    overwrite: boolean
  ): void {
    stats.files = written.result.ok ? written.result.files : 0;
    stats.dropped = dropped.nonText + dropped.illegalName + dropped.duplicate;
    stats.droppedNames = dropped.names;
    // 「说明里点到、但没写进来」的全量（2026-12-13）：写盘那一步手里才有正文，这里原样搬进详情。
    stats.missingMentions = written.missingMentions;
    // 覆盖来的那一份写「新增/改写/删除」：同样这一批文件，说「写进去 55 个」是假话。
    if (overwrite)
      stats.overwrite = {
        added: written.added,
        changed: written.changed,
        removed: written.removed
      };
    if (stats.entries === 0) stats.entries = collected;
  }

  return { fromZip, fromFolder, fromOverwrite };
}

/**
 * 两条通道都**没有参数**：对话框、落点、目录名与白名单全在主进程（写在 contracts 的通道注释里）。
 *
 * 被来源/参数闸挡下时的回话在**调用点**给（`handleTrusted` 的 `deny` 选项，先例见
 * 「deny 可以由调用点覆盖」那条用例）：照 `SkillPackImportResult` 的失败档回一句真话，
 * 不填 dirName / files——被挡说明一个字都没写。挂在调用点而不是 ipc-guard 的大表里，
 * 是因为那颗钮也是 await 后按 result.ok 分支的，回话形状该由这条通道自己负责。
 */
export function registerSkillPackIpc(handle: Handler, service: SkillPackImportService): void {
  const deny = (info: { message: string }): SkillPackImportResult => no(info.message);
  handleTrusted(handle, IPC_CHANNELS.skillsImportPack, () => service.fromZip(), { deny });
  handleTrusted(handle, IPC_CHANNELS.skillsImportFolder, () => service.fromFolder(), { deny });
  // 覆盖重导（2026-12-12）：同样无参，覆盖谁由服务自己的会话记忆决定。
  handleTrusted(handle, IPC_CHANNELS.skillsImportOverwrite, () => service.fromOverwrite(), {
    deny
  });
}

/**
 * 技能包的「名字与判据」（2026-12-13 从 `skill-pack-import-service.ts` 原样搬来）。
 *
 * 【为什么单独一份】这些函数只回答两类问题：**这个名字能不能用**（slug 化、Windows 非法名、
 * 大小写不敏感的入口名）和**这份东西算不算数**（系统垃圾、缺哪几个必填格、层级多深、在不在盘上）。
 * 它们一行都不碰解包与写盘——没有 zip、没有落点、没有留档，全是纯判断。
 *
 * 【为什么现在拆】导入服务那份已经顶到 800 行预算（`tools/check-source-line-budget.mjs`），
 * 下一轮任何新逻辑都加不进去。先把「不碰盘面」的这一段挪出来，动静最小：函数体、注释、
 * 调用顺序一个字都没改，服务那边只是换成了 import。
 */
import { readdir, stat } from "node:fs/promises";
import { frontmatterField, SKILL_FILE_NAME, splitFrontmatter } from "@mochen/contracts";

/**
 * 把一个名字收拾成合法目录名（拼路径前的第二道，第一道是 `marketTargetDir`）。
 *
 * 中文技能名很常见（「伏笔回收术」），而 `MARKET_DIR_NAME_RE` 只收 ASCII——
 * 于是没收成合法名字时**拒**，不替用户编一个拼音：编错了会留下一份他认不出来的目录。
 * 这里只做「大小写归一 + 空白与非法字符换成短横线」这一层，改不合法就让它不合法。
 */
export function slugDirName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 64);
}

/**
 * 一堆候选名里取第一个能过白名单的（slug 化之后非空）。
 *
 * 【为什么要「候选」而不是一个名字】同一份技能包，用户手里的形态各不相同：
 * SkillHub 的包里带一层 `<slug>/`，自己解压后可能只留下文件夹名，下载时还可能被浏览器
 * 存成中文名。任何单一来源都可能取不出合法目录名，而它们其实指向同一个本名。
 */
export function pickDirName(candidates: readonly string[]): string {
  for (const one of candidates) {
    const slug = slugDirName(one);
    if (slug !== "") return slug;
  }
  return "";
}

/**
 * 被丢下的条目按原因分档（2026-12-12）。
 *
 * 【为什么不合成一个数字】三类事对用户的意义完全不同：非文本是他给的东西没收（要看得见），
 * 非法文件名是我们这边写不下去（要他知道换个名），大小写重名是两份变一份（要他知道少了一份）。
 * 合成「丢了 N 个非文本文件」会把后两类说成假话——`.md` 文件不是「非文本」。
 * 计数与「怎么落盘」一起住在 skill-pack-write.ts（2026-12-12 起写盘还要做留档与改动计数）。
 */

/**
 * 系统垃圾条目（2026-12-12）：macOS 打的 zip 一定带 `__MACOSX/` 与 `._xxx`，
 * 还有 `.git/`、`.DS_Store` 这类点开头的目录与文件。它们不是技能内容，也不该出现
 * 在「丢了几个」里——那句话是给「用户以为自己带了的资料」用的。
 */
export function isJunkEntry(rel: string): boolean {
  return rel.split("/").some((segment) => segment.startsWith(".") || segment === "__MACOSX");
}

/**
 * 这条相对路径能不能在 Windows 上落成文件（2026-12-12）。
 *
 * 条目名来自别的系统打的包：`:`（NTFS 的备用数据流）、`* ? " < > |` 一律写失败；
 * 段尾的空格与点在 Win32 下会被静默去掉（`a.md.` 写出来就是 `a.md`），
 * 于是「说好写进去的文件」在那儿根本找不到。按条目丢，不整包炸——一个坏名字
 * 不该让整份技能装不进来。
 */
export function hasWindowsIllegalName(rel: string): boolean {
  return rel.split("/").some((segment) => /[:*?"<>|]/.test(segment) || /[ .]$/.test(segment));
}

/**
 * SKILL.md 缺了哪几个必填格（2026-12-12）：`name` 与 `description` trim 之后都不能为空。
 *
 * 【为什么导入时就拒，而不是落盘后由 `scanSkills` 兜】扫描那边对这两格都有兜底
 * （名字退回目录名、说明退回正文首段），所以缺了不至于真的空白一行——但兜底出来的
 * 那张卡是「一行看不出是什么技能的东西」：名字是 `novel-assistant-pro` 这种机器名，
 * 说明是正文里随便一句。用户以为导入失败，其实装进去了，却认不出哪张卡是它。
 * 在入口把话说清楚（缺的是哪一格、补在哪），比落盘之后让他自己猜便宜得多。
 *
 * 取值用 contracts 的 `frontmatterField`：`name: "x"` 这种带引号的写法与 `scanSkills`
 * 读的是同一套标量口径，不在这里再写一遍剥引号的规则。
 */
export function missingFrontmatterFields(text: string): string[] {
  const { block } = splitFrontmatter(text);
  const missing: string[] = [];
  if (frontmatterField(block, "name") === "") missing.push("name");
  if (frontmatterField(block, "description") === "") missing.push("description");
  return missing;
}

/** 缺字段时那句中文：点名缺哪几格，并给出补法（用户手里就是一份 SKILL.md，改一行就好）。 */
export function missingFieldsNotice(missing: readonly string[]): string {
  return (
    `这个技能包的 SKILL.md 里缺 ${missing.join(" 和 ")}——这两格都写在文件开头那对 --- 之间，` +
    "不能是空的。补上再导入一次（名字写它治什么，说明写一句话：什么时候用它）。"
  );
}

/** SKILL.md frontmatter 里的 name（供目录名候选；校验之后调用时它一定非空）。 */
export function frontmatterName(text: string): string {
  return frontmatterField(splitFrontmatter(text).block, "name");
}

/**
 * 包内条目名是不是技能入口（2026-12-12）：**大小写不敏感**。
 *
 * 为什么放宽：扫描器与读取路径只认 `SKILL.md` 这一个名字，而包里写成 `skill.md` /
 * `Skill.md` 的并不少（手写、Windows 记事本另存、别家规范各一套）。按逐字比对，
 * 这类包会回一句「这个包里没有 SKILL.md」——用户明明在自己的压缩包里看得见那份文件。
 * 放宽的只是**识别**；落盘时统一改名回 `SKILL.md`（见 fromZip 里那条 rel 改写），
 * 于是「扫描器只认一个名字」这条不变，不需要在下游再开一条岔路。
 */
export function isSkillMdName(name: string): boolean {
  return name.toLowerCase() === SKILL_FILE_NAME.toLowerCase();
}

/**
 * 在一个目录里找技能入口文件，返回**盘上那个真名**（大小写可能是 `skill.md`）。
 *
 * 为什么不直接 `isFile(join(dir, "SKILL.md"))`：NTFS 大小写不敏感，那样写在 Windows 上
 * 连 `skill.md` 也答「在」，同一份代码换到 macOS 就答「不在」——跨平台行为分叉，
 * 而分叉的那一半正是用户报「导不进来」的地方。统一走 readdir 逐个比，两边一个答案。
 */
export async function findSkillFile(dir: string): Promise<string | null> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.find((entry) => entry.isFile() && isSkillMdName(entry.name))?.name ?? null;
}

/**
 * 包内条目的层级（2026-12-12）：`SKILL.md` 是 0，`x/SKILL.md` 是 1。
 * 用来挑「层级最浅的那份 SKILL.md」——浅的那份才是技能入口，深的是示例模板。
 */
export function depthOfEntry(entry: { name: string }): number {
  return entry.name.split("/").length - 1;
}

/**
 * 路径在不在（不判是文件还是目录：调用点两种情况都会自己再判）。
 *
 * 【为什么这三个薄封装要存在（2026-12-13）】`fs` 的 Promise 接口在目标不存在时是**抛错**
 * （ENOENT），而「不存在」在这里是正常的业务答案，不是异常：同名冲突那条要先问「有没有」，
 * 恢复那条要先问「留档还在不在」。把这层 `stat().then(ok, no)` 收成三个名字，调用点就不必
 * 到处写 try/catch，也不会有人把 `catch` 写成 `catch (e) { return true }` 这种手滑。
 * 它现在有**两个**调用方（导入服务与恢复上一版）：判据只此一份。
 */
export async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false
  );
}

/** 是个**文件**吗：读不出来（不存在 / 权限）一律当「不是」，让调用点走「没有这一份」那条路。 */
export function isFile(target: string): Promise<boolean> {
  return stat(target).then(
    (info) => info.isFile(),
    () => false
  );
}

/** 是个**目录**吗：同上，判不出来就当「不是」，不让一个 stat 异常掀掉整批导入。 */
export function isDir(target: string): Promise<boolean> {
  return stat(target).then(
    (info) => info.isDirectory(),
    () => false
  );
}

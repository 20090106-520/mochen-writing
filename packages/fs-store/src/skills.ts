import { readdir, readFile } from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";
import {
  SKILL_CONTENT_MAX_BYTES,
  SKILL_FILE_NAME,
  skillIdOf,
  type SkillRef,
  type SkillSource
} from "@mochen/contracts";
import { parseFrontmatter } from "./frontmatter.js";
import { isPathUnderRoot, realPath, type LinkResolver } from "./paths.js";

export type { SkillRef, SkillSource };

/**
 * 技能库的只读扫描（plan3 spec §11）。
 *
 * 刻意**不动 scanBook**：`.mochen` 被跳过是既有正确行为（文稿扫描不该看见会话/备份/技能），
 * 为技能破例改它等于让技能混进文稿树。技能走自己这一份，两个来源各扫一次。
 *
 * 目录形状只有一个：`<dirName>/SKILL.md`。别的文件（README、附件、分卷）一律不看——
 * 「技能长什么样」不是渲染层该猜的事，形状钉死在这一处。
 */

/** 目录名 → SkillRef。目录名非法、SKILL.md 读不回的，整条跳过，不让一个坏技能掀掉整张表。 */
export async function scanSkills(dir: string, source: SkillSource): Promise<SkillRef[]> {
  const entries = await readdirSafely(dir);
  const out: SkillRef[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const ref = await readSkillRef(path.join(dir, entry.name), entry.name, source);
    if (ref !== null) out.push(ref);
  }
  return out;
}

/**
 * 目录读不回就当它没有技能，而不是报错。
 * 技能目录是「用户还没建过」的那种可选目录：第一次运行时它根本不存在，
 * 那是常态而不是故障，抛 ENOENT 出去只会让整张技能表取不到。
 */
async function readdirSafely(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function readSkillRef(
  dir: string,
  dirName: string,
  source: SkillSource
): Promise<SkillRef | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(dir, SKILL_FILE_NAME), "utf8");
  } catch {
    return null;
  }
  const { data, body } = parseFrontmatter(raw);
  const category = categoryOf(data.category);
  return {
    id: skillIdOf(source, dirName),
    source,
    dirName,
    // 显示名优先取 frontmatter 的 name；没有就用目录名（目录名是用户自己起的，不难看）。
    displayName: text(data.name) || dirName,
    description: text(data.description) || firstLine(body),
    stages: listOf(data.stage),
    appliesTo: listOf(data.appliesTo),
    ...(category === "" ? {} : { category }),
    relPath: `${dirName}/${SKILL_FILE_NAME}`
  };
}

/** frontmatter `category` 只认标量字符串（写成列表不是分类）；空串 = 没写。 */
function categoryOf(value: string | string[] | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** frontmatter 的值既可能是标量也可能是列表；这里统一收成「非空的字符串」。 */
function text(value: string | string[] | undefined): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return "";
}

function listOf(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter((item) => item !== "");
  const one = text(value);
  return one === "" ? [] : [one];
}

/** 没有 description 时拿正文第一段顶上：一句都不给的那张卡在 UI 上是个空壳。标题行整行跳过（那是标题，不是说明）。 */
function firstLine(body: string): string {
  const kept: string[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || /^#{1,6}\s/.test(line)) continue;
    kept.push(line.replace(/^[-+*]\s+/, ""));
  }
  return kept.join(" ");
}

/**
 * 技能目录里**允许读、也允许被导入**的文本类扩展名（2026-12-12）。
 *
 * 【为什么这份白名单要放在 fs-store，而不是导入服务里自己写一份】
 * 「哪些文件算技能的一部分」有两个消费者：读（`readSkillFile` / `listSkillFiles`）与写
 * （`skill-pack-import-service.ts` 导入技能包）。两处各写一份，迟早出现「导入时收进来、
 * 读的时候拒掉」——那种不一致在界面上表现为「明明在里面，模型却说没有」。
 * 于是形状判据（层数 / 穿越 / 扩展名）只住本文件，导入服务 import 这一份。
 *
 * 【为什么只收这五类】技能是提示词文本，`references/*.md`、`scripts` 之外的清单
 * 都是给人读的字。`.js`、`.ps1`、`.exe` 这类可执行/脚本一律不在白名单里：
 * 导入技能包时它们会被当成非文本文件丢掉，绝不落进用户的机器。
 */
export const SKILL_TEXT_EXTENSIONS = [".md", ".txt", ".json", ".yaml", ".yml"] as const;

/** 这份文件名是不是技能允许收的文本类文件（小写比较扩展名，`.MD` 也认）。 */
export function isSkillTextFile(name: string): boolean {
  const ext = path.extname(name).toLowerCase();
  return (SKILL_TEXT_EXTENSIONS as readonly string[]).includes(ext);
}

/**
 * 技能**目录内**子路径最多几层（不含技能目录本身，2026-12-12）。
 *
 * 【为什么从 2 改成 3】改的那天拿 SkillHub 上的真包试过：它的资料按类目分目录，
 * 形状是 `references/anti-ai/checklist.md`、`references/genres/xianxia.md`——
 * **三层**。两层会把这类分类目录整棵丢掉，而且丢得很安静（只在「丢了 N 个」里多几个数），
 * 于是用户导进来一份看起来完整、实际少了二十几页参考资料的技能。
 * 仍然有上限：再深就不是「技能的附属文件」，而是有人把整个工程塞进了技能目录。
 */
export const SKILL_SUB_PATH_MAX_DEPTH = 3;

/**
 * 技能内相对路径的形状判据（**整仓唯一一份**，2026-12-12）。
 *
 * 返回值是 `{ dirName, relPath }`（subPath 已归一成 posix）或 null；null 一律由调用方转成中文拒绝。
 * 判据逐条：
 * ① 必须有目录名（`<dirName>/…` 至少两段）；
 * ② 子路径最多 `SKILL_SUB_PATH_MAX_DEPTH` 层；
 * ③ 空段、`.`、`..` 一律拒——这是穿越那一条，Windows 的反斜杠先归一成 `/` 再判；
 * ④ 绝对路径（`/…` / `C:…`）一律拒；
 * ⑤ 最后一段必须是白名单里的文本扩展名（`SKILL.md` 自己也在白名单里）。
 *
 * 为什么返回两段而不是布尔：读盘要拼绝对路径、导入要拼落点，两处都得用同一份解析结果——
 * 让调用方自己再 split 一遍，就是把「层数」这条判据复制出去。
 */
export function parseSkillRelPath(relPath: string): { dirName: string; relPath: string } | null {
  if (relPath === "" || relPath.includes("\0")) return null;
  const posix = relPath.replaceAll("\\", "/");
  if (posix.startsWith("/") || /^[A-Za-z]:/.test(posix)) return null;
  const segments = posix.split("/");
  if (segments.length < 2 || segments.length > 1 + SKILL_SUB_PATH_MAX_DEPTH) return null;
  if (segments.some((segment) => segment === "" || segment === "." || segment === ".."))
    return null;
  if (!isSkillTextFile(segments[segments.length - 1]!)) return null;
  return { dirName: segments[0]!, relPath: segments.join("/") };
}

/**
 * 读取守卫（spec §11 的三条安全，逐条都配了反向用例）：
 * ① relPath 必须是 `<单层目录名>/<文本文件>`——子路径最多三层
 *    （`<目录>/SKILL.md`、`<目录>/references/a.md`、`<目录>/references/anti-ai/a.md` 都合法，
 *    见 `parseSkillRelPath`）；
 *    穿越、绝对路径、白名单外的扩展名一律拒。
 * ② 拼出来的绝对路径必须仍在 `skillsDir` 内：符号链接把 `x/SKILL.md` 指到目录外也要拒。
 * ③ 正文按字节截在 64 KB，截了就把 `truncated` 如实标出来。
 *
 * 返回值永远是**整份**的 bytes 读完之后在内存里截，不做流式读：
 * 这里的对手不是超大文件而是恶意路径，文件本身是用户自己放的。
 */
export async function readSkillFile(
  skillsDir: string,
  relPath: string,
  /** 位置闸的真实路径解法缝；默认 `fs.realpath`，测试注入「解到目录外」来造软链那一档（P2-2）。 */
  resolve?: LinkResolver
): Promise<{ relPath: string; content: string; truncated: boolean }> {
  const parsed = parseSkillRelPath(relPath);
  if (parsed === null) {
    throw new Error(
      `技能路径必须是「<目录名>/${SKILL_FILE_NAME}」或它下面的文本文件` +
        `（子路径最多 ${SKILL_SUB_PATH_MAX_DEPTH} 层，扩展名只收 ${SKILL_TEXT_EXTENSIONS.join(" ")}），` +
        `收到：${relPath}`
    );
  }
  const root = path.resolve(skillsDir);
  const full = path.join(root, ...parsed.relPath.split("/"));
  // ② 真实路径必须仍在 skills 目录内。这一条拦的是符号链接：`<目录>/SKILL.md` 可以是个指向
  //    目录外的软链，形状检查逐字都对，只有 realpath 才看得穿。
  //    判定住在 `paths.ts` 的 `isPathUnderRoot`（P2-2：整仓只许一份「在根之下」的口径，
  //    原来这里与 `changes.ts` 各写了一份，而读正文与写正文两条路一份都没有）。
  //    解不出真实路径时它退到父目录再判——父目录也在目录外才算越界，读不到由下面的 readFile 报。
  if (!(await isPathUnderRoot(full, root, resolve ?? realPath)))
    throw new Error(`技能路径越界：${relPath}`);
  let raw: string;
  try {
    raw = await readFile(full, "utf8");
  } catch {
    throw new Error(`读不到这份技能：${relPath}`);
  }
  const bytes = Buffer.byteLength(raw, "utf8");
  if (bytes <= SKILL_CONTENT_MAX_BYTES) return { relPath, content: raw, truncated: false };
  // 按字节截，再退到字符边界上：直接 slice 会把多字节字符劈成半个，渲染出乱码。
  const clipped = Buffer.from(raw, "utf8").subarray(0, SKILL_CONTENT_MAX_BYTES).toString("utf8");
  return { relPath, content: clipped.replace(/�+$/, ""), truncated: true };
}

/**
 * 一份技能目录里**除 SKILL.md 之外**的文本文件（2026-12-12）。
 *
 * 【为什么要它】技能包里 `references/*.md` 是正文的补充材料，模型只能看到 SKILL.md 原文时，
 * 正文里那句「详见 references/checklist.md」等于指了一个它读不到的地方。这份清单进
 * `use_skill` 的回执，模型才知道那些文件存在、叫什么名字。
 *
 * 返回的是**相对技能根**的 posix 路径（`<dirName>/references/a.md`），可以直接喂给
 * `readSkillFile`——两个函数的路径口径是同一份（`parseSkillRelPath`），不另立一种。
 *
 * 收的范围与读的能力对齐：子路径最多 `SKILL_SUB_PATH_MAX_DEPTH` 层、只收文本扩展名、
 * 跳过以点开头的目录（`.git` 之类不是技能内容）。目录读不回就回空表——
 * 技能目录不存在是常态，这里不该抛。
 */
export async function listSkillFiles(skillsDir: string, dirName: string): Promise<string[]> {
  // 目录名只允许单段：拼路径前先按同一套形状判据过一遍，避免 `../x` 这种「目录名」进来。
  if (dirName === "" || dirName.includes("/") || dirName.includes("\\")) return [];
  const root = path.resolve(skillsDir);
  const out: string[] = [];
  async function walk(relDir: string, depth: number): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(root, ...relDir.split("/")), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
      if (entry.name.startsWith(".")) continue;
      const rel = `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        // depth 数的是「子路径层数」：`<dir>/references` 是第 1 层，再往里就到底了。
        if (depth < SKILL_SUB_PATH_MAX_DEPTH) await walk(rel, depth + 1);
        continue;
      }
      if (!entry.isFile() || !isSkillTextFile(entry.name)) continue;
      if (rel === `${dirName}/${SKILL_FILE_NAME}`) continue;
      out.push(rel);
    }
  }
  await walk(dirName, 1);
  return out;
}

/** 合并两个来源的技能表：按目录名去重，**书内优先**（spec §11）。 */
export function mergeSkillRefs(global: readonly SkillRef[], book: readonly SkillRef[]): SkillRef[] {
  const byDir = new Map<string, SkillRef>();
  for (const ref of global) byDir.set(ref.dirName, ref);
  for (const ref of book) byDir.set(ref.dirName, ref);
  return [...byDir.values()].sort((a, b) => a.dirName.localeCompare(b.dirName, "zh-CN"));
}

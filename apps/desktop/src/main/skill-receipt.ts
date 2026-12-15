import path from "node:path";
import type { SkillRef } from "@mochen/contracts";
import { SKILL_SUB_PATH_MAX_DEPTH, SKILL_TEXT_EXTENSIONS } from "@mochen/fs-store";

/**
 * `use_skill` 的三句回执（2026-11-12 从 doc-tools-host.ts 拆出）。
 *
 * 拆的理由是行数预算（那个文件贴着 800 行），但拆出来也更该在这儿：这三句是**给模型看的
 * 话**，不是工具执行逻辑。它们各自要说清一件事——
 *
 * - 停用（P0-4）：清单里不出现、正文也读不到，恢复要回技能库；
 * - id 写错：清单里同一份技能并排摆着三个字面量（显示名 / 目录名 / 完整 id），模型照着
 *   前两个调是常态。认得出就点名要它，省掉一轮「列出全部技能」的往返——那轮往返之后
 *   模型往往还要加一句「抱歉，我先列出技能」，正是对话里最重的那层 AI 腔；
 * - 真没有：只说没有，不编一个近似。猜错比不猜更费一轮。
 */
export function disabledSkillText(id: string): string {
  return `技能「${id}」在这本书里已停用，正文不读、也不带进这一轮上下文。要恢复就到技能库把它启用。`;
}

/**
 * 想读一份技能却没读到时的说法。
 *
 * `hit` 是 `matchSkillRef` 的结论（认不出为 null，可能是别的来源下同名的另一份）；
 * `hitDisabled` 必须先算好再传进来——认出的是停用技能时**不能**点名要它，
 * 否则「你是指它吧」会把一份停用技能的存在感递出去。
 */
export function skillReadMissText(
  wanted: string,
  hit: SkillRef | null,
  hitDisabled: boolean
): string {
  if (hit === null || hit.id === wanted) {
    return `技能库里没有 id 为「${wanted}」的技能。先不带参数调一次 use_skill 看看有哪些。`;
  }
  if (hitDisabled) return disabledSkillText(hit.id);
  return (
    `技能库里没有 id 为「${wanted}」的技能——id 要带来源前缀（形如「来源:目录名」）。` +
    `你要的是「${hit.displayName}」吧？用 use_skill("${hit.id}")。`
  );
}

/** 附属文件那一行最多列几份：技能包里 references/ 有几十页时，回执不该变成一份文件清单。 */
const SKILL_FILES_SHOWN = 12;

/**
 * `use_skill` 回执末尾那句「这份技能还有这些附属文件」（2026-12-12）。
 *
 * 【为什么必须有这一句】技能的 SKILL.md 里常写「详见 references/checklist.md」，
 * 而模型手里只有 SKILL.md 的正文——那句话等于指了一个它看不见的地方，它要么当没看见，
 * 要么编一段内容出来。这一行把文件的**真实名字**摆出来，配合 `read_skill_file` 才读得到。
 *
 * 没有附属文件时返回空串：一份单文件技能末尾多一行「没有附属文件」是纯噪音。
 * 渲染顺序交给调用方（它要接在正文之后），这里只管那一行本身。
 */
export function skillFilesLine(files: readonly string[]): string {
  if (files.length === 0) return "";
  const shown = files.slice(0, SKILL_FILES_SHOWN);
  const rest = files.length - shown.length;
  const tail = rest > 0 ? `等 ${rest} 份` : "";
  return `\n\n这份技能还有这些附属文件：${shown.join("、")}${tail}（可用 read_skill_file 读）`;
}

/**
 * 技能包里附属文件实际落的四个目录（2026-12-12）。
 * 只认这四个前缀：正文里 `src/main/foo.ts` 这种是别的项目的话，不该被当成技能文件来点名。
 */
const SKILL_REF_ROOTS = ["references", "scripts", "assets", "templates"] as const;

/**
 * 正文里**额外**要认的脚本扩展名（2026-12-12）。
 *
 * 文本那一半直接用 fs-store 的 `SKILL_TEXT_EXTENSIONS`（不在这儿抄第二份）；这四类要单独加，
 * 是因为它们正是**导入时按安全策略丢掉**的那一批，而正文照样写着「运行 scripts/anti-ai-scan.py」——
 * 恰恰是这种「提到了、但盘上永远没有」的路径最需要提前告诉模型，让它别去读。
 */
const SKILL_REF_SCRIPT_EXTENSIONS = [".py", ".sh", ".js", ".ts"] as const;

/** 正文里可能出现的路径 token：`<四个目录之一>/<文件>`。 */
const SKILL_REF_TOKEN = new RegExp(`(?:${SKILL_REF_ROOTS.join("|")})/[A-Za-z0-9._/-]+`, "g");

/**
 * 正文里点到的附属文件路径（2026-12-12），按出现顺序、去重、小写不敏感。
 *
 * 【为什么不用 `parseSkillRelPath` 判这一处】它把扩展名收敛到「能读的文本」那五类，
 * 而这里必须认出 `.py` / `.sh` 这类**读不到**的路径——认不出它们，就没有「别去读」这句话。
 * 于是形状只沿用它的两条常量（层数上限、文本扩展名），另加脚本扩展名；
 * 判出来的结果只用来和盘上的清单比对，**从不拼绝对路径**，所以不承担读盘那条安全边界。
 */
export function referencedSkillPaths(body: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(SKILL_REF_TOKEN)) {
    // 句读要剥掉：`见 references/a.md。` 与 `(references/a.md)` 是最常见的两种写法。
    const token = match[0].replace(/[.,;:)\]、。]+$/, "").replace(/\/+$/, "");
    const segments = token.split("/");
    if (segments.length > SKILL_SUB_PATH_MAX_DEPTH) continue;
    if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) continue;
    const ext = path.extname(token).toLowerCase();
    const allowed = [...SKILL_TEXT_EXTENSIONS, ...SKILL_REF_SCRIPT_EXTENSIONS] as readonly string[];
    if (!allowed.includes(ext)) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out;
}

/** 「正文提到、盘上却没有」那一行列几个：再多就把回执变成一份文件清单。 */
const SKILL_MISSING_REFS_SHOWN = 5;

/**
 * `use_skill` 回执的第二行：**正文引用、但盘上不存在**的文件（2026-12-12）。
 *
 * 【为什么非说不可】模型手里只有 SKILL.md 正文，而正文写着「详见 references/checklist.md」
 * 「运行 scripts/anti-ai-scan.py」。前者可能根本没跟进来（层数超了 / 不是文本），后者一定没跟进来
 * （安全策略只收文本，脚本一律丢）。不提前说，模型会照着正文去 `read_skill_file`，
 * 拿到一串「读不到」之后要么重试、要么在正文里编一段内容出来——两种都是它自己补的空白。
 *
 * 没有缺失时返回空串：正常包里每个引用都在，一句话都不该多。
 */
export function missingSkillRefsLine(body: string, files: readonly string[]): string {
  const present = new Set(files.map((one) => one.toLowerCase()));
  const missing = referencedSkillPaths(body).filter((one) => !present.has(one.toLowerCase()));
  if (missing.length === 0) return "";
  const shown = missing.slice(0, SKILL_MISSING_REFS_SHOWN);
  const rest = missing.length - shown.length;
  const tail = rest > 0 ? ` 等 ${rest} 个` : "";
  return (
    `\n\n正文里点到这几个文件，但盘上没有：${shown.join("、")}${tail}。` +
    "别去 read_skill_file 读它们，那几步改用你自己的判断做完。"
  );
}

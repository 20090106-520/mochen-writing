import { matchSkillRef, skillBriefLine, type SkillRef } from "@mochen/contracts";
import type { ToolOutcome } from "@mochen/agent-runtime";
import {
  disabledSkillText,
  missingSkillRefsLine,
  skillFilesLine,
  skillReadMissText
} from "./skill-receipt.js";
import { isWorkspaceReadBlocked } from "./workspace-read-gate.js";

/**
 * 两枚技能工具的执行真身（2026-12-12 从 `doc-tools-host.ts` 迁出）。
 *
 * 【为什么迁出】宿主文件贴着 800 行预算，而这一轮要加第二枚技能工具（`read_skill_file`）——
 * 继续堆在宿主里必越线。迁出的是纯读 + 纯排版：不碰文稿树、不碰提案、不共享状态，
 * 所以不会多出第二份判据（铁律 6，先例见 doc-tools-search.ts / doc-tools-vitality.ts）。
 *
 * 【两枚工具的分工，也是它们各自的纪律】
 * - `use_skill`：写清楚「正文已载入」并在末尾点名附属文件（`skillFilesLine`）——
 *   模型读到一份方法后常忘了它已经在手上，又调一次；而附属文件不点名它就不知道存在。
 * - `read_skill_file`：只认「技能 id + 目录内路径」。**路径形状、层数、扩展名白名单与
 *   越界判定都不在这里**——它们住在 fs-store 的 `readSkillFile`，这里只把它的中文拒绝
 *   原样转给模型。在这里再判一遍就是第二份判据（铁律 6）。
 *
 * 【停用是硬闸】两枚都先问 `skillDisabled`：技能 id 会长久留在会话历史里，模型照着旧 id
 * 调是常态。只挡清单不挡正文，停用开关就等于没关（P0-4）。
 *
 * 【读取范围也是硬闸，但只有一道】被创作空间「读取范围」挡下时，闸门（workspace-read-gate.ts）
 * 在 `readSkill` / `readSkillFile` 里抛 `WorkspaceReadBlockedError`；这里只负责认出它、把可操作
 * 的中文理由原样递给模型。不另设「先问一次被不被挡、再读一次」的两道检查——那会让每次
 * 工具调用多扫一遍技能库，还多一套可能与正文读取结论不一致的判据。
 */
export interface SkillToolSources {
  /** 技能库清单；缺省 ⇒ use_skill 无参那一半回「没接上」。 */
  listSkills?: (() => Promise<SkillRef[]>) | undefined;
  /** 按 id 读技能正文（读不到要抛，调用方据此走「认一认是哪一份」那条路）。 */
  readSkill?: ((id: string) => Promise<{ title: string; text: string }>) | undefined;
  /** 本书是否停用这条技能（P0-4）。缺省 ⇒ 不停用。 */
  skillDisabled?: ((id: string) => boolean) | undefined;
  /** 这条技能的附属文件（相对技能目录，如 `references/a.md`）；缺省 ⇒ 回执里不附那一行。 */
  listSkillFiles?: ((id: string) => Promise<string[]>) | undefined;
  /** 按「技能 id + 目录内路径」读一份附属文件；缺省 ⇒ read_skill_file 回「没接上」。 */
  readSkillFile?:
    ((id: string, relPath: string) => Promise<{ text: string; truncated: boolean }>) | undefined;
}

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value : "";
}

function deny(text: string): ToolOutcome {
  return { ok: false, text, proposals: [] };
}

export async function runUseSkill(
  deps: SkillToolSources,
  args: Record<string, unknown>
): Promise<ToolOutcome> {
  const wanted = str(args, "skill").trim();
  if (wanted === "") {
    if (deps.listSkills === undefined) return deny("技能库这一轮没接上，列不出来。");
    // 停用的连清单都不出现（P0-4）：模型看不见它，就不会去挂/去读。
    const refs = (await deps.listSkills()).filter((ref) => deps.skillDisabled?.(ref.id) !== true);
    if (refs.length === 0) return { ok: true, text: "（技能库里还没有技能）", proposals: [] };
    // 行形与系统提示里的清单同源（`skillBriefLine`）：模型在两条通路上看到的是同一种格式，
    // 不必为「索引里长这样、工具回执里长那样」再学一遍；description 也过同一把 48 字的尺，
    // 一份写了几千字说明的技能不会把整条回执撑满。
    return {
      ok: true,
      text: refs.map((ref) => `- ${skillBriefLine(ref)}`).join("\n"),
      proposals: []
    };
  }
  if (deps.readSkill === undefined) return deny("技能库这一轮没接上，读不到技能正文。");
  if (deps.skillDisabled?.(wanted) === true) return deny(disabledSkillText(wanted));
  let one: { title: string; text: string } | null = null;
  try {
    one = await deps.readSkill(wanted);
  } catch (error) {
    // 被读取范围挡下是「设置问题」，不是「读不到」：理由原样递给模型，不落进下面的认名路。
    if (isWorkspaceReadBlocked(error)) return deny(error.message);
  }
  if (one === null) {
    // 读不到时先认一认「它写的是哪一份」（2026-11-12）：模型常只给目录名或显示名，
    // 认得出就点名要它，省一轮「列出全部技能」。口径与措辞在 skill-receipt.ts。
    const hit =
      deps.listSkills === undefined
        ? null
        : matchSkillRef(wanted, await deps.listSkills().catch(() => []));
    return deny(
      skillReadMissText(wanted, hit, hit !== null && deps.skillDisabled?.(hit.id) === true)
    );
  }
  // 附属文件那一行（2026-12-12）：读不到清单就静默不附——回执里多一句「列不出来」
  // 对模型没有用，它要的是「有哪些文件可读」。
  const files =
    deps.listSkillFiles === undefined ? [] : await deps.listSkillFiles(wanted).catch(() => []);
  // 回执里点明「正文已载入」：模型读到一份方法后，下一轮常会忘了它已经在手上又去读一遍
  // （历史被切片后尤其如此），白烧一整轮工具往返。这句把它按在「已经读到了」。
  // 第二句只补「正文提到、盘上没有」的那几个（2026-12-12）：不提前说，模型会照着正文去
  // read_skill_file 读一个 import 时就被安全策略丢掉的脚本，拿到一串「读不到」再自己编内容。
  return {
    ok: true,
    text:
      `【技能：${one.title}（正文已载入，这一轮不必再读）】\n${one.text}` +
      `${skillFilesLine(files)}${missingSkillRefsLine(one.text, files)}`,
    proposals: []
  };
}

/** 附属文件回执里最多给到多少字：与 fs-store 的 64 KB 截断口径无关，是「这一条回执」的自留地。 */
const SKILL_FILE_NOTE_TRUNCATED = "\n\n（这份文件超过 64 KB，上面只到前 64 KB，后面没读到。）";

export async function runReadSkillFile(
  deps: SkillToolSources,
  args: Record<string, unknown>
): Promise<ToolOutcome> {
  const id = str(args, "skill_id").trim();
  const relPath = str(args, "path").trim();
  if (id === "" || relPath === "")
    return deny(
      "read_skill_file 要两个参数：skill_id 形如「global:目录名」，path 形如「references/a.md」。" +
        "不知道有哪些文件时，先 use_skill 读一次正文，回执末尾会点名。"
    );
  if (deps.skillDisabled?.(id) === true) return deny(disabledSkillText(id));
  if (deps.readSkillFile === undefined) return deny("技能附属文件这一轮没接上，读不到。");
  let one: { text: string; truncated: boolean };
  try {
    one = await deps.readSkillFile(id, relPath);
  } catch (error) {
    // 读取范围挡下的理由已经是一句完整中文，别再包成「读不到…只收技能目录内文件」。
    if (isWorkspaceReadBlocked(error)) return deny(error.message);
    // fs-store 的拒绝都是中文（形状不对 / 越界 / 读不到），原样递给模型：
    // 它需要知道「这个路径不行」，而不是一句笼统的失败。
    const message = error instanceof Error ? error.message : String(error);
    return deny(
      `读不到「${id}」里的 ${relPath}：${message} ` +
        "只收技能目录内最多三层的文本文件（.md .txt .json .yaml .yml）。"
    );
  }
  return {
    ok: true,
    text:
      `【技能：${id} · ${relPath}（附属文件）】\n${one.text}` +
      (one.truncated ? SKILL_FILE_NOTE_TRUNCATED : ""),
    proposals: []
  };
}

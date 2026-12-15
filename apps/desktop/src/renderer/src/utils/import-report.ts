/**
 * 「展开详情」面板里那几行字（2026-12-12）。
 *
 * 【为什么单独成文件】真机整改的验收要求是「丢 10 个 ⇒ 只列 8 个 + 等 2 个」这种**行为**断言，
 * 而它原本长在 `.vue` 的脚本里，只能靠读源码去「断言」（那种绿是假的）。拼字与截断都是纯函数，
 * 搬出来才测得动；页面那边只剩 `{{ reportHead(one) }}` 这样的调用。
 *
 * 判定（成没成、为什么、丢几个）全在主进程那一份里，这里一个字都不重新判。
 */
import type { SkillPackImportDetail } from "@mochen/contracts";

/**
 * 被丢掉的文件名最多列几个。
 *
 * 【为什么是 8】真机那份 SkillHub 包丢了 20 个脚本；全列出来会把详情挤成一面墙，
 * 而用户通常只需要确认「丢的是哪一类东西」——8 个足够看出模式，再多就是噪声。
 */
const DROPPED_SHOWN = 8;

/**
 * 每份的**首行**：`《名字》 · 写进去 N 个 / 丢了 M 个`。
 *
 * 覆盖来的那一份换成「新增 / 改写 / 删除」：同一批文件用「写进去 55 个」去描述覆盖是假话
 * （旧的那份里可能有 12 个文件被删掉了）。失败项写原因——一个都没进去，数字没意义。
 */
export function reportHead(one: SkillPackImportDetail): string {
  if (!one.ok) return `《${one.label}》 · ${one.reason === "" ? "没装成" : one.reason}`;
  if (one.overwrite !== undefined)
    return (
      `《${one.label}》 · 新增 ${one.overwrite.added} 个 / ` +
      `改写 ${one.overwrite.changed} 个 / 删除 ${one.overwrite.removed} 个`
    );
  return `《${one.label}》 · 写进去 ${one.files} 个 / 丢了 ${one.dropped} 个`;
}

/**
 * 第二行要摊开的那几个名字（2026-12-12）。
 *
 * 首行只说「丢了 M 个」；这一行回答「是哪 M 个」——真机上用户问的就是这一句。
 * 名字来自导入时已经攒下的清单（`DroppedCounts.names`），这里既不猜也不扫盘。
 *
 * 【为什么返回两个字段而不是拼好的一句话】这些名字现在是**可点的钮**（点一下复制），
 * 模板要逐个渲染，所以它需要数组；「等 N 个」那半句得跟着前缀一起排，也单独给。
 */
export function droppedParts(one: SkillPackImportDetail): { names: string[]; rest: number } {
  const names = one.droppedNames.slice(0, DROPPED_SHOWN);
  return { names, rest: one.droppedNames.length - names.length };
}

/**
 * 「说明里点到、但没写进来」的那几个名字（2026-12-13）。
 *
 * 回执里那句只给 3 个 + 「（等 N 个）」；上一版那个 N 在界面上无处可查——用户手里
 * 20 个被丢文件，得自己回 SKILL.md 正文逐个核对哪几个是「说明点到的」。这一行把它摊开。
 *
 * 【为什么上限与 `droppedParts` 共用一把尺】两行并排放在同一个详情节里，
 * 一行截 8 个、另一行截 12 个，读起来像两种口径（其实是同一种「够看出模式就够」）。
 */
export function missingParts(one: SkillPackImportDetail): { names: string[]; rest: number } {
  const names = one.missingNames.slice(0, DROPPED_SHOWN);
  return { names, rest: one.missingNames.length - names.length };
}

/**
 * 复制失败时那一句（2026-12-12）。
 *
 * 【为什么失败必须给一句话】复制这件事没有任何可见的副作用：失败了如果也把钮点亮成「已复制」，
 * 用户会去别处粘贴，粘出来的是上一条剪贴板内容——比什么都不做更坏。所以失败一句人话，
 * 并告诉他「名字就在上面，照着抄」这一点退路。
 */
export function copyFailedNote(name: string): string {
  return `复制不了 ${name}：系统没给剪贴板权限。上面那个名字照着抄一下就行。`;
}

/**
 * 那颗钮的字：一份时「展开详情」，两份以上才点清份数（`展开详情（3 份）`）。
 * 一份还带括号是噪音——那时括号里永远是「1 份」，读者只会多一次停顿。
 */
export function detailsToggleLabel(count: number, open: boolean): string {
  if (open) return "收起详情";
  return count > 1 ? `展开详情（${count} 份）` : "展开详情";
}

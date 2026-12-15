/**
 * 导入技能包那两颗钮的接线守卫（2026-12-12）。
 *
 * 【为什么单独一份，而不是塞进 `extensions-page-wiring.test.ts`】那一份已经 794 行，
 * 贴着 800 行预算（`tools/check-source-line-budget.mjs` 会红），加几条就超；
 * 而这几条钉的是**另一件事**：技能页上那个「从本地导入」的入口在不在、递的是什么、
 * 回执落在哪儿。同律先例：`plugin-panel-wiring` / `skill-market-wiring` 当年也是单独一份。
 *
 * 注释会被 vue-source-reader 剥掉：只在注释里宣称的接线不算数。
 */
import { describe, expect, it } from "vitest";
import {
  countNeedle,
  scriptSource,
  styleSource,
  templateSource,
  vueSource
} from "../utils/vue-source-reader";

const PAGE = "components/ExtensionsPage.vue";
/**
 * 回执「下文」那一块（2026-12-13）：详情 / 打开留档 / 覆盖重导搬进了独立组件。
 * 下面那几条守卫跟着搬——它们钉的是**接线**，与它在哪个文件里无关；
 * 留在旧文件上，就会变成「断言一个已经不存在的地方」，那种绿是假的。
 */
const REPORT = "components/SkillImportReport.vue";
const MARKET_STORE = "stores/useSkillMarketStore.ts";

describe("导入技能包的两颗钮 · 在技能页上，递的是档位不是路径", () => {
  it("两颗钮都在**技能那一支**里（插件页看不到），文案与调用都对得上", () => {
    const markup = templateSource(PAGE);
    expect(markup).toContain("导入技能包（zip）");
    expect(markup).toContain("导入技能文件夹");
    expect(markup).toContain("importSkillPack('zip')");
    expect(markup).toContain("importSkillPack('folder')");
    const skillsAt = markup.indexOf('v-if="isSkills"');
    const importAt = markup.indexOf('class="skill-import-block"');
    const pluginsAt = markup.indexOf('<template v-if="!isSkills">');
    expect(skillsAt, "技能那一支读不到").toBeGreaterThan(-1);
    expect(pluginsAt, "插件那一支读不到").toBeGreaterThan(-1);
    // 排在技能那一支里、又在插件那一支之前 ⇒ 用户只在技能页看得到它们。
    expect(importAt).toBeGreaterThan(skillsAt);
    expect(importAt).toBeLessThan(pluginsAt);
  });

  it("导入成功后把类别档切到看得见新卡的那一档：用户不必自己去翻档", () => {
    // 这条链有三节，缺任何一节「导入了但看不到」都会回来：
    // 钮 → 页面那把（按主进程 ok 判成败）→ browse 的切档。
    const script = scriptSource(PAGE);
    expect(script).toContain("await market.importPack(kind)");
    expect(script).toContain("browse.revealImportedSkill()");
    // 成败只读主进程回的 ok，不许看 notice 文字去猜（第二份判据）。
    expect(script).not.toContain("notice.includes");
    expect(vueSource("stores/useExtensionBrowse.ts")).toContain("revealImportedSkill(): void");
  });

  it("渲染层连一个技能目录路径都说不出来：路径全在主进程弹框里产生", () => {
    const script = scriptSource(PAGE);
    expect(script).not.toContain("skillsDir");
    expect(script).not.toContain("importSkillPackZip");
    expect(script).not.toContain("filePath");
  });

  it("导入中的钮都按不下去：对话框开着时不该能再点一次（2026-12-13 起多了「恢复」两颗）", () => {
    // 覆盖那颗同样要看 `importing`：它也会写盘，重复点会连着留两次档。
    // 它搬进 SkillImportReport 之后（2026-12-13）两处各数各的：页面上两颗（zip / 文件夹），
    // 回执区三颗（覆盖 + 恢复上一版 + 清单里每行的「恢复这一版」——后两颗都在 rename，
    // 重复点会把留档搅乱）。**总数 5**：这条守卫钉的就是「一个都不许漏」。
    expect(
      countNeedle(':disabled="market.importing"', templateSource(PAGE)) +
        countNeedle(':disabled="market.importing"', templateSource(REPORT))
    ).toBe(5);
  });

  it("两颗钮有样式（`.skill-import-block` 在 skill-redeem.css 里，与兑换卡同一行）", () => {
    const css = styleSource("skill-redeem.css");
    expect(css).toContain(".skill-import-block");
    // 那一行是两条平级入口共用的一条基线：导入块不许自己另起一行。
    expect(css).toContain(".skill-entry-row");
  });
});

describe("导入结果 · 用页面已有的提示样式，说的是主进程那一句", () => {
  it("成功与失败落在同一格（`.extensions-notice` + role=status），用户不必去别处找结论", () => {
    const markup = templateSource(PAGE);
    expect(markup).toContain("{{ market.notice }}");
    // 那颗提示所在的那一行本身就带 role=status（同页另一格是插件 store 的 notice）。
    expect(tagOfNotice(markup)).toContain('role="status"');
  });

  it("回执只转达主进程那一句：store 不自己编成功，且回执最后写（不被市场刷新顶掉）", () => {
    const store = vueSource(MARKET_STORE);
    expect(store).toContain("importSkillPackZip()");
    expect(store).toContain("importSkillPackFolder()");
    expect(store).not.toMatch(/notice\s*=\s*`?(装好了|导入成功)/);
    expect(store).toContain("this.notice = receipt;");
  });
});

describe("回执不被截断 · 详情可展开 · 覆盖只在同名时给（2026-12-12）", () => {
  it("回执元素没有 line-clamp 之类的裁切（模板与样式两头都钉住）", () => {
    // 真机那次「后半句没上屏」查下来不是样式（是构建早于文案），但这条守卫得留着：
    // 回执里最要紧的半句是**后面**那半句（丢掉的脚本、留档在哪），一旦有人给它加 clamp
    // 或 -webkit-box，用户就只剩前半句可读，而且没有任何提示说还有下文。
    const markup = templateSource(PAGE);
    expect(markup).not.toContain("line-clamp");
    const block = cssBlock(".extensions-notice");
    expect(block).not.toContain("line-clamp");
    expect(block).not.toContain("-webkit-box");
    // 4 行封顶 + 自己滚：这是允许的（内容还在，滚得到），但 `overflow: hidden` 不许——
    // 那才是真的把尾巴吃掉。
    expect(block).toContain("overflow-y: auto");
    expect(block).not.toContain("overflow: hidden");
  });

  it("「展开详情」把逐份结果列出来，且真的切的是 store 的那个 state", () => {
    const markup = templateSource(REPORT);
    // 钮的字随份数变（2026-12-12）：一份「展开详情」、多份「展开详情（N 份）」。
    // 文案统一交给 `utils/import-report`（纯函数，行为断言在它自己的测试里），页面只递份数。
    expect(markup).toContain("detailsToggleLabel(market.details.length, market.detailsOpen)");
    expect(markup).toContain("market.toggleDetails()");
    expect(markup).toContain('v-for="one in market.details"');
    // 丢掉的名单也由那个纯函数摊（截断 8 个 + 「等 N 个」在它的测试里钉着）；
    // 名字逐个渲染成可点的钮（2026-12-12），点了走 store 的 copyDropped。
    expect(markup).toContain("droppedParts(one).names");
    expect(markup).toContain("market.copyDropped(name)");
    expect(markup).toContain("reportHead(one)");
    // 判定（成没成、为什么）只在主进程那一份：这里不许自己去 notice 里找原因。
    expect(scriptSource(REPORT)).not.toContain("notice.includes");
    // 搬走了就是搬走了：旧地方一个字节都不留，否则两处各长一份，改一半还看不出来。
    expect(templateSource(PAGE)).not.toContain("market.details.length > 0");
  });

  it("复制失败不静默：一行提示跟着详情走（复制没有任何可见副作用，失败不出声就等于撒谎）", () => {
    const markup = templateSource(REPORT);
    expect(markup).toContain("market.copyNote");
    // 剪贴板走仓库里已有的那一份（utils/clipboard），不为它新开 IPC。
    const script = scriptSource(REPORT);
    expect(script).not.toContain("clipboard");
    expect(vueSource(MARKET_STORE)).toContain('from "../utils/clipboard"');
    expect(vueSource(MARKET_STORE)).toContain("copyFailedNote");
  });

  it("「说明里点到但没写进来」单独一行，条件与调用都在（2026-12-13 真机缺口）", () => {
    // 回执里那句只给「（等 N 个）」，而 `droppedNames` 是全部被丢的——那 N 个必须在这里能查到。
    const markup = templateSource(REPORT);
    expect(markup).toContain('v-if="one.missingNames.length > 0"');
    expect(markup).toContain("missingParts(one).names");
    expect(markup).toContain("说明里点到但没写进来");
    // 名字同样可点复制：走同一个 store 动作，不为它再开一条通道。
    expect(markup).toContain("market.copyDropped(name)");
    // 截断（8 个 + 「等 N 个」）在纯函数里做，页面不许自己 slice。
    expect(scriptSource(REPORT)).not.toContain("slice");
    expect(vueSource("utils/import-report.ts")).toContain("export function missingParts");
  });

  it("三颗钮各按各的条件出现：详情看份数、覆盖看同名、打开留档目录看有没有覆盖过", () => {
    const markup = templateSource(REPORT);
    // ① 详情：这一批有「值得点开」的东西才有；
    expect(markup).toContain('v-if="market.details.length > 0"');
    // ② 覆盖：只有同名被拒才给；
    expect(markup).toContain('v-if="market.canOverwrite"');
    // ③ 打开留档目录：只有真的覆盖过（`.backup` 里才有东西）才给，且与详情同一处。
    expect(markup).toContain('v-if="market.backedUp"');
    expect(markup).toContain("market.openBackup()");
    // 它也是无参的：页面上不许出现任何路径（要打开哪儿由主进程拼）。
    expect(scriptSource(REPORT)).not.toContain("backupDir");
  });

  it("「查看留档版本」与「打开留档目录」同一档，清单只走 store（组件里不碰 window）", () => {
    // 2026-12-13：「恢复上一版」只认本次会话最近一次覆盖；更早的那几份只能从这份清单里挑。
    // 两颗钮同档（`backedUp`）：都是「这一批真的覆盖过」之后才有东西可看。
    const markup = templateSource(REPORT);
    expect(markup).toContain('v-if="market.backedUp"');
    expect(markup).toContain("查看留档版本");
    expect(markup).toContain("market.toggleBackups()");
    expect(markup).toContain("market.restoreBackupAt(one)");
    expect(markup).toContain("market.backupNote");
    expect(scriptSource(REPORT)).not.toContain("window.mochen");
    const store = vueSource(MARKET_STORE);
    expect(store).toContain("listSkillBackups()");
    expect(store).toContain("restoreSkillBackupAt({");
  });

  it("「恢复上一版」只在还能恢复时给，且只走 store（组件里一个 window API 都不许出现）", () => {
    // 2026-12-13：留档存在却不可用——覆盖把旧目录挪进 `.backup` 之后，用户没有任何入口换回来。
    // 条件**不是** `backedUp`（真机上踩过）：恢复成功后 `.backup` 里还有东西可看，
    // 「打开留档目录」得留着；而没有可恢复的对象了，「恢复」这颗必须收起。
    const markup = templateSource(REPORT);
    expect(markup).toContain('v-if="market.canRestore"');
    expect(markup).toContain("恢复上一版");
    expect(markup).toContain("market.restoreBackup()");
    // 调接口的地方只在 store：组件拿 window.mochen 等于把这条无参通道的入口又散了一处。
    expect(scriptSource(REPORT)).not.toContain("window.mochen");
    const store = vueSource(MARKET_STORE);
    expect(store).toContain("restoreBackup(): Promise<void>");
    expect(store).toContain("window.mochen.restoreSkillBackup()");
    // 恢复成功只清 `canRestore`：清掉 `backedUp` 会把「打开留档目录」一起弄丢。
    expect(store).toContain("this.canRestore = false;");
  });

  it("覆盖那颗钮只在「同名失败」时出现，且点了走 store 的 overwriteLast", () => {
    expect(templateSource(REPORT)).toContain('v-if="market.canOverwrite"');
    const script = scriptSource(REPORT);
    expect(script).toContain("await market.overwriteLast()");
    // 装成了回传给页面切档（2026-12-13）：组件自己不该知道「当前是哪一页」。
    expect(script).toContain('emit("overwritten")');
    expect(templateSource(PAGE)).toContain('@overwritten="browse.revealImportedSkill()"');
    const store = vueSource(MARKET_STORE);
    expect(store).toContain("importSkillPackOverwrite()");
    // 渲染层递不进「覆盖谁」：这条通道无参是它的全部安全性（见 ipc-channels 的注释）。
    expect(store).toContain("window.mochen.importSkillPackOverwrite()");
  });
});

/** 样式里某个选择器的规则块（取到下一个 `}` 为止）；选择器不在就回空串。 */
function cssBlock(selector: string): string {
  const css = styleSource("extensions.css");
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return "";
  return css.slice(at, css.indexOf("}", at));
}

/** `.extensions-notice` 那一枚标签的属性串（role 在它上面，不在父容器上）。 */
function tagOfNotice(markup: string): string {
  const at = markup.indexOf('class="extensions-notice"');
  if (at < 0) return "";
  const start = markup.lastIndexOf("<p", at);
  return markup.slice(start, markup.indexOf(">", at));
}

/**
 * 技能域那一段 `RendererApi`（2026-12-13 从 `ipc.ts` 原样搬来）。
 *
 * 【为什么拆】`ipc.ts` 已经贴着 800 行预算（`tools/check-source-line-budget.mjs`），
 * 而里面把十几个领域的方法都挤在同一个接口里。这一整段（技能库、在线技能源、技能包与留档、
 * 技能市场）本来就首尾相连，搬出来之后 `ipc.ts` 只要 `extends SkillApi`。
 *
 * 【为什么这些方法留在同一份】它们共享同一个前提：渲染层只说**哪一个**
 * （技能目录名 / 市场条目名 / 留档目录名），落点、覆盖谁、能不能动全在主进程。
 * 与「书稿读写」「模型连接」混在一份接口里，这条共性每加一条通道都要重新讲一遍。
 */
import type { MarketListResult } from "./market.js";
import type {
  RestoreSkillBackupResult,
  SkillBackupListResult,
  SkillBackupOpenResult,
  SkillContent,
  SkillPackImportResult,
  SkillRef,
  SkillSource
} from "./skill.js";
import type { SkillRedeemResult } from "./skill-redeem.js";
import type {
  RemoteInstallResult,
  RemoteListResult,
  RemoteSkillPreview,
  SkillAuthorDraft,
  SkillAuthorResult,
  WebpageSkillResult
} from "./skill-source.js";

export interface SkillApi {
  /** 技能库只读浏览（spec §11）：全局与书内两个来源合并去重，**书内同名优先**；没开书时只回全局那一份。 */
  listSkills(): Promise<SkillRef[]>;
  /**
   * 读一份技能正文。只读、不写；relPath 必须逐字是 `<单层目录名>/SKILL.md`，
   * 解析后必须仍在该来源的 skills 目录内。超出 64 KB 截断并标 truncated。
   */
  readSkill(source: SkillSource, relPath: string): Promise<SkillContent>;
  /**
   * 兑换一段离线自包含的兑换码：只递一整串字符串，装到全局技能目录由主进程解码后自己拼。
   * 结果成功失败都带一句中文 notice（渲染层直接上屏），不抛过 IPC。
   */
  redeemSkill(code: string): Promise<SkillRedeemResult>;
  /**
   * 列一个网上技能源里有哪些技能（2026-11-10）。入参是「内置源的 id」或「一段地址」，
   * 两种都由主进程用 `sourceUrlOf` 归一成地址再解析——渲染层不拼 URL，也不猜目录名。
   * 正文不在这一条里：点开某一条才取（见 `previewRemoteSkill`），列表不该拖着一堆文本。
   */
  listRemoteSkills(idOrUrl: string): Promise<RemoteListResult>;
  /**
   * 取一份远端技能的预览：名字、说明、会写进盘的那份全文，以及**实际**从哪个地址取到的
   * （raw 走镜像回退时与粘进来的地址不同，这件事必须让人看见）。
   * 装之前先预览，是这个通道存在的唯一理由：不许出现「预览的是 A、装进来的是 B」。
   */
  previewRemoteSkill(url: string): Promise<RemoteSkillPreview>;
  /** 把远端那一份装进全局技能目录。已存在同名就拒，不覆盖用户手里那份。 */
  installRemoteSkill(url: string): Promise<RemoteInstallResult>;
  /**
   * 网页转技能（2026-11-10）：递一条网页 URL，主进程抓正文、剥纯文本、补 frontmatter
   * 落进全局技能目录。抓不到、剥不出正文、同名已装都回 ok=false 加一句中文原因；
   * 正文过长时只装前段并如实回报（`truncated`）。
   */
  convertWebpageSkill(url: string): Promise<WebpageSkillResult>;
  /**
   * 自己写一份技能并落盘（全局技能目录）。frontmatter 由主进程按名字/说明/阶段拼，
   * 不用手写 YAML；同名已存在时默认拒，`overwrite` 才覆盖。
   */
  saveAuthoredSkill(draft: SkillAuthorDraft): Promise<SkillAuthorResult>;
  /**
   * 删掉全局技能目录里的一份（要求该目录里真有 SKILL.md）。
   * 内置市场的卸载通道只认它自己的清单，网上装的与自写的都删不掉，这条补的就是它。
   */
  removeSkill(dirName: string): Promise<SkillAuthorResult>;
  /** 导入 / 覆盖 / 留档（2026-12-13）：导入与「打开目录」无参；留档一张表递空、一条只递两个名字 */
  importSkillPackZip(): Promise<SkillPackImportResult>;
  importSkillPackFolder(): Promise<SkillPackImportResult>;
  importSkillPackOverwrite(): Promise<SkillPackImportResult>;
  openSkillBackupDir(): Promise<SkillBackupOpenResult>;
  restoreSkillBackup(): Promise<RestoreSkillBackupResult>;
  /** 留档清单（2026-12-13）：无参——`.backup` 下有什么、每组几份，全由主进程枚举。 */
  listSkillBackups(): Promise<SkillBackupListResult>;
  /** 恢复指定那一版：只递两个名字（技能名 + 留档目录名），主进程重新枚举比对后才动手。 */
  restoreSkillBackupAt(target: {
    dirName: string;
    backupName: string;
  }): Promise<RestoreSkillBackupResult>;
  /** 技能市场：列内置清单（带「装没装」与「会不会被书内同名盖住」）——与 `listSkills` 分开是刻意的：
   *  那张表是**盘上有什么**，这张是**我们提供什么**；合成一份会让两者再也分不清。 */
  listMarket(): Promise<MarketListResult>;
  /** 装一条（只认清单里的 dirName）。返回一句中文结果，成功失败都是一句话。 */
  installMarketSkill(dirName: string): Promise<string>;
  /** 卸一条（只认清单里的 dirName，且只删全局那一份）。返回一句中文结果。 */
  uninstallMarketSkill(dirName: string): Promise<string>;
}

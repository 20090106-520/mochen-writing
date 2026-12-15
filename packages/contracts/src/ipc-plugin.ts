/**
 * 插件域那一段 `RendererApi`（2026-12-13 从 `ipc.ts` 原样搬来）。
 *
 * 【为什么拆】`ipc.ts` 贴着 800 行预算（`tools/check-source-line-budget.mjs`），技能那一段
 * 搬走之后仍差一截；插件这几条是与它同一类的东西——**扩展面**（技能是提示词与资料、
 * 插件是真代码），渲染层同样只知道「哪一个」。放在一起，`ipc.ts` 只留书稿/模型/系统那些领域。
 *
 * 方法签名与注释一个字都没改。
 */
import type { PluginConsentDiff, PluginListResult } from "./plugin.js";

export interface PluginApi {
  /**
   * 插件清单（2026-10-07 批次 5-㉚）：盘上每个插件目录一条，含**装不装得上**、
   * 它带了哪几个工具、以及是不是内置随带的。停用的也在清单里（带 `disabled`），
   * 因为用户要看得见「有个东西我停用了」——把它从清单里藏起来就等于让人以为它没了。
   */
  listPlugins(): Promise<PluginListResult>;
  /**
   * 停用/启用一个插件。**停用之后模型那一轮真的调不到它的工具**：
   * 主进程在挂载前就不挂它，它的工具不进工具表（不是「还在、只是回一个失败」）。
   */
  togglePlugin(dirName: string, enabled: boolean): Promise<string>;
  /** 卸载一个插件（删掉它的整个目录）。内置的卸掉后下次启动会重新种回来。 */
  uninstallPlugin(dirName: string): Promise<string>;
  /** 读一个插件的源码，给卡片上的「看一眼它写了什么」用。只读，且只读插件目录内。 */
  readPluginSource(dirName: string): Promise<{ content: string; truncated: boolean }>;
  /**
   * 允许一个插件运行（2026-11-26）。插件是与主进程同权的真代码，没允许过的一律不 import。
   *
   * 【只收安装名】指纹由主进程现算现比；渲染层递哈希等于让不可信的那一层自报「没被改过」。
   * 【允许的是这一份文件】改过 `client.js`（或加了 helper）指纹就变，下次开机会重新问。
   */
  approvePluginConsent(dirName: string): Promise<string>;
  /**
   * 上次允许之后改了什么（2026-11-26）：改过/新增/删掉的文件名与逐行对比。
   *
   * 没允许过、指纹没变、或上次那份没留快照时都会明说（`hasSnapshot` 为 false），
   * 不拿空 diff 冒充「没改过」。
   */
  pluginConsentDiff(dirName: string): Promise<PluginConsentDiff>;
}

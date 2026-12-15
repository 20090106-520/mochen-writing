/**
 * SkillHub 原生插件广场那三条只读通道（2026-12-14）。
 *
 * 【为什么是「目录 + 计划」而不是「把市场网页嵌进来」】SkillHub 的市场能力就是公开 HTTP 接口，
 * 插件本体则是 DSH bundle。把两者分开：界面只用这里的数据画原生卡片，装卸仍交给 DSH 的
 * `pluginManager`；这样既不需要装它的 `client.js`，也不需要在主窗口里浮一块网页。
 *
 * 【渲染层递什么】只递分页/筛选参数与 `owner + name` 两个名字。API 地址、spec 的拼法、
 * 装到哪个 profile、失败怎么回滚，全在主进程——与 DSH 插件那三条同一条边界。
 */

/** 列表查询。`category` 是 SkillHub 的分类 key，空串表示不过滤；`query` 同理。 */
export interface SkillHubPluginQuery {
  page: number;
  pageSize: number;
  category: string;
  query: string;
}

/** 目录里的一条插件。只保留界面真用得到的字段，上游多出来的不搬。 */
export interface SkillHubPluginItem {
  owner: string;
  name: string;
  /** `owner/name`，详情与去重都用它。 */
  fullName: string;
  description: string;
  stars: number;
  /** 分类 key，与分类接口那张表对得上。 */
  categoryKey: string;
  /** 上游给的许可证；空串表示没声明，界面照直写「未声明」。 */
  license: string;
  /** `verified` 等上游标记；空串就是不认得的档，不替它编一个。 */
  installability: string;
}

export interface SkillHubPluginList {
  ok: boolean;
  items: SkillHubPluginItem[];
  page: number;
  pageSize: number;
  /** 上游报的总数；拿不到时是 0（不编一个「大概有几百」）。 */
  total: number;
  message: string;
}

/** 分类一项。`key` 原样回传给列表查询，`displayName` 用来上屏。 */
export interface SkillHubCategory {
  key: string;
  displayName: string;
}

export interface SkillHubCategoryList {
  ok: boolean;
  items: SkillHubCategory[];
  message: string;
}

/**
 * 安装计划。关键只有 `source`：它是上游给的、钉了 commit 的 spec，
 * 原样交给 `installDshPlugin`——应用不自己拼 GitHub 地址，也不猜版本。
 */
export interface SkillHubInstallPlan {
  ok: boolean;
  fullName: string;
  source: string;
  steps: string[];
  repositoryUrl: string;
  headSha: string;
  profile: string;
  message: string;
}

export interface SkillHubApi {
  listSkillHubPlugins(query: SkillHubPluginQuery): Promise<SkillHubPluginList>;
  listSkillHubCategories(): Promise<SkillHubCategoryList>;
  skillHubInstallPlan(owner: string, name: string): Promise<SkillHubInstallPlan>;
}

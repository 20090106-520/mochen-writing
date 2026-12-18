import type { SettingsTab } from "../stores/layoutStore";

/**
 * 设置项索引（2026-12-03）。
 *
 * 【病灶】搜索只过滤「分类」：输入「深色」能落到外观页，输入「行距」「记住思考档」
 * 却什么都搜不到——而这两样恰恰是用户记得住名字、记不住落在哪一页的东西。
 *
 * 【判据】索引只写「面板里真实渲染的那一行/那一节的标题」：切到对应分类后，
 * 设置页按**文字**在 DOM 里找到它并滚过去（见 SettingsPage 的 jumpToSetting）。
 * 因此这里每一条 title 都必须与面板源码逐字一致——`settings-search.test.ts`
 * 会逐个去 .vue 里核对，改标题忘了改索引会当场红。
 *
 * 故意不收录动态生成的行（快捷键分组、关于页事实表）：那两处的标题来自数据表或
 * 运行期拼接，索引抄一份就是第二份真相；它们仍可被分类级关键词命中。
 */
export interface SettingsSearchEntry {
  readonly tab: SettingsTab;
  /** 必须与面板里那一行 / 那一节的标题逐字一致。 */
  readonly title: string;
  /** 同义词与用户可能记得的另一种叫法；不参与显示。 */
  readonly keywords: readonly string[];
}

export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] = [
  // —— 创作空间 ——
  {
    tab: "creation",
    title: "智能体设置",
    keywords: ["创作空间", "系统提示词", "主智能体", "人设", "角色提示"]
  },
  { tab: "creation", title: "系统提示词", keywords: ["提示词", "prompt", "角色设定"] },
  // —— 外观 ——
  { tab: "appearance", title: "显示模式", keywords: ["深色", "浅色", "跟随系统", "主题", "夜间"] },
  { tab: "appearance", title: "主题皮肤", keywords: ["皮肤", "换肤", "配色", "主题广场"] },
  { tab: "appearance", title: "界面字体", keywords: ["字体", "系统字体", "圆体"] },
  {
    tab: "appearance",
    title: "正文字体（编辑器）",
    keywords: ["正文字体", "编辑器字体", "宋体", "楷体", "仿宋"]
  },
  { tab: "appearance", title: "界面字号", keywords: ["字号", "缩放放大", "Ctrl+="] },
  { tab: "appearance", title: "代码字号（对话流）", keywords: ["代码字号", "对话字号", "等宽"] },
  { tab: "appearance", title: "界面密度", keywords: ["紧凑", "标准", "密度", "一屏几行"] },
  { tab: "appearance", title: "液态玻璃", keywords: ["玻璃", "毛玻璃", "材质", "模糊"] },
  { tab: "appearance", title: "玻璃浓度", keywords: ["浓郁", "克制", "湿玻璃"] },
  { tab: "appearance", title: "半透明侧栏（毛玻璃）", keywords: ["侧栏", "半透明", "透明"] },
  { tab: "appearance", title: "减少动效", keywords: ["动效", "动画", "弹簧", "morph"] },

  // —— 写作 ——
  { tab: "writing", title: "自动保存", keywords: ["静默窗", "保存间隔", "落盘", "手动保存"] },
  {
    tab: "writing",
    title: "编辑器行距",
    keywords: ["行距", "1.75", "1.95", "2.2", "疏朗", "紧凑"]
  },
  { tab: "writing", title: "正文字号", keywords: ["字号", "特大", "17px", "19px"] },
  { tab: "writing", title: "正文宽度", keywords: ["列宽", "每行字数", "ch", "宽窄"] },
  { tab: "writing", title: "段首缩进", keywords: ["首行缩进", "缩进", "两字", "顶格"] },
  { tab: "writing", title: "段间距", keywords: ["段距", "段间", "贴紧", "宽松"] },
  { tab: "writing", title: "拼写检查", keywords: ["波浪线", "spellcheck", "英文"] },
  { tab: "writing", title: "自动行为", keywords: ["清空输入框", "自动批准", "提案"] },
  { tab: "writing", title: "改稿历史保留", keywords: ["改稿", "历史", "保留", "清理"] },

  // —— 智能体 ——
  {
    tab: "agent",
    title: "写盘权限档",
    keywords: ["权限", "只读", "审批", "提案", "完全访问", "自动写盘"]
  },
  { tab: "agent", title: "发送键", keywords: ["回车", "Ctrl+Enter", "换行", "送出"] },
  {
    tab: "agent",
    title: "新书默认权限档",
    keywords: ["新建", "新书", "默认", "权限", "只读"]
  },
  { tab: "agent", title: "联网搜索", keywords: ["web_search", "搜索", "联网"] },
  { tab: "agent", title: "深度思考", keywords: ["思考档", "推理", "档位"] },
  { tab: "agent", title: "记住思考档", keywords: ["思考", "记住"] },
  { tab: "agent", title: "默认带上 web_search", keywords: ["搜索", "默认"] },

  // —— 写作目标 ——
  { tab: "goals", title: "每日字数目标", keywords: ["字数", "每日", "目标"] },
  { tab: "goals", title: "每日时长目标", keywords: ["时长", "时间", "每日"] },
  { tab: "goals", title: "全书字数目标", keywords: ["全书", "总字数"] },

  // —— 项目管理 ——
  { tab: "projects", title: "当前作品", keywords: ["这本书", "书名", "目录"] },
  { tab: "projects", title: "操作", keywords: ["打开", "切换", "移除"] },
  { tab: "projects", title: "最近作品", keywords: ["最近", "书架", "历史"] },

  // —— 远程备份 ——
  { tab: "webdav", title: "远程仓库", keywords: ["webdav", "nas", "坚果云", "nextcloud"] },
  { tab: "webdav", title: "地址", keywords: ["url", "服务器"] },
  { tab: "webdav", title: "用户名", keywords: ["账号", "账户"] },
  { tab: "webdav", title: "密码", keywords: ["密钥", "口令"] },
  { tab: "webdav", title: "验证", keywords: ["测试连接", "体检"] },
  { tab: "webdav", title: "推送", keywords: ["上传", "备份", "push"] },
  { tab: "webdav", title: "远程备份清单", keywords: ["列表", "清单", "远程"] },
  { tab: "webdav", title: "拉回", keywords: ["下载", "恢复", "pull"] },

  // —— 设置备份（2026-12-03）——
  { tab: "backup", title: "导出设置", keywords: ["备份", "导出", "json", "换机器", "重装"] },
  { tab: "backup", title: "导入设置", keywords: ["导入", "恢复", "设置包", "迁移"] },

  // —— AI 记忆 ——
  { tab: "memory", title: "全书摘要", keywords: ["记忆", "摘要", "digest"] },
  { tab: "memory", title: "各章前情摘要", keywords: ["前情", "recap", "章节"] },

  // —— 模型 ——
  { tab: "model", title: "后台杂活模型", keywords: ["摘要模型", "便宜模型", "utility"] }
];

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, "");
}

/** 一条索引是否命中查询（标题或同义词包含即算）。 */
export function settingEntryMatches(entry: SettingsSearchEntry, query: string): boolean {
  const needle = normalize(query);
  if (needle === "") return false;
  return normalize(`${entry.title} ${entry.keywords.join(" ")}`).includes(needle);
}

/** 搜索到的设置项（默认最多 8 条，够看、不把侧栏撑爆）。 */
export function searchSettings(query: string, limit = 8): SettingsSearchEntry[] {
  if (normalize(query) === "") return [];
  return SETTINGS_SEARCH_ENTRIES.filter((entry) => settingEntryMatches(entry, query)).slice(
    0,
    limit
  );
}

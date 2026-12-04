/**
 * 新建作品的结构模板（2026-12-02）。
 *
 * 【为什么放在 contracts】三处要用同一份：
 * ① 主进程建书时按它落盘；
 * ② 新建对话框把「选中后会多出哪些文件」提前摆出来；
 * ③ 渲染层的结构预览守卫拿它逐条对账。
 * 谁各写一份，三处迟早对不上——而这里说错一个字，用户建完就会发现盘上不是这样。
 *
 * 【刻意不选模板＝旧行为】`undefined` 时一份模板文件都不写，建书结果与之前逐字一致。
 * 模板只**多给**几个带写作提示的空白稿，不改 book.json、不改目录结构。
 */

export const BOOK_TEMPLATE_IDS = ["serial", "anthology", "script"] as const;
export type BookTemplateId = (typeof BOOK_TEMPLATE_IDS)[number];

export interface BookTemplateFile {
  /** 书内相对路径（正斜杠）。父目录不存在时由建书那一步补建。 */
  relPath: string;
  /** 写进 frontmatter 的 title。 */
  title: string;
  /** frontmatter 之后的正文：写作提示，不是成品内容。 */
  body: string;
}

export interface BookTemplateDefinition {
  id: BookTemplateId;
  label: string;
  summary: string;
  files: readonly BookTemplateFile[];
}

const SERIAL_VOLUME_BODY = `# 第一卷 卷纲

- 本卷目标：主角在这一卷结束时得到什么、失去什么
- 开卷钩子：读者第一眼看到的冲突
- 关键转折：本卷最重要的一次变化
- 收束事件：把故事推向下一卷的那件事

> 先把这一页填成一句话能说清的骨架，再开写第一章。
`;

const SERIAL_CHAPTER_BODY = `## 本章写作提示

- 开场画面：一个具体的动作或场景，不要从天气写起
- 本章目标：这一章结束时局面必须发生变化
- 结尾钩子：留住读者的那一个问题

> 写完删掉这段提示，正文从这里开始。
`;

const SERIAL_OUTLINE_BODY = `# 主线大纲

- 一句话故事：
- 主角想要：
- 最大的阻力：
- 结局方向：

> 这一页只回答「这本书到底讲什么」。
`;

const ANTHOLOGY_PLAN_BODY = `# 篇目规划

| 篇名 | 一句话核心 | 与其他篇的联系 |
| --- | --- | --- |
| 第一篇 |  |  |
| 第二篇 |  |  |
| 第三篇 |  |  |

> 短篇集可以没有主线，但每一篇都要能独立读完，又共同指向同一个母题。
`;

const ANTHOLOGY_PIECE_BODY = `## 本篇写作提示

- 独立成篇：这一篇单独拿出来也要有完整的起承转合
- 共同母题：它与整本集子共享的那一个念头
- 结尾余味：最后一句要让读者停一下

> 写完删掉这段提示，正文从这里开始。
`;

const SCRIPT_SCENE_PLAN_BODY = `# 分场大纲

- 第一幕：
- 第二幕：
- 第三幕：
- 关键场景：
- 结尾落点：

> 剧本式按「场」推进：每一场都要有目标、阻碍与变化。
`;

const SCRIPT_SCENE_BODY = `## 本场写作提示

- 场景：时间、地点、在场的人
- 出场人物：这一场谁想要什么
- 本场冲突：谁挡住了谁
- 转场钩子：这一场结束后观众想知道什么

> 写完删掉这段提示，正文从这里开始。
`;

export const BOOK_TEMPLATES: readonly BookTemplateDefinition[] = [
  {
    id: "serial",
    label: "分卷长篇",
    summary: "先立卷纲，再按章推进；适合百万字级连载。",
    files: [
      { relPath: "volumes/第一卷-卷纲.md", title: "第一卷 卷纲", body: SERIAL_VOLUME_BODY },
      { relPath: "outline/主线大纲.md", title: "主线大纲", body: SERIAL_OUTLINE_BODY },
      { relPath: "chapters/第一章.md", title: "第一章", body: SERIAL_CHAPTER_BODY }
    ]
  },
  {
    id: "anthology",
    label: "短篇集",
    summary: "按篇规划，每篇独立成篇；适合单元故事与合集。",
    files: [
      { relPath: "outline/篇目规划.md", title: "篇目规划", body: ANTHOLOGY_PLAN_BODY },
      { relPath: "chapters/第一篇.md", title: "第一篇", body: ANTHOLOGY_PIECE_BODY }
    ]
  },
  {
    id: "script",
    label: "剧本式",
    summary: "按场推进，先排分场大纲；适合影视化写作。",
    files: [
      { relPath: "outline/分场大纲.md", title: "分场大纲", body: SCRIPT_SCENE_PLAN_BODY },
      { relPath: "chapters/第一场.md", title: "第一场", body: SCRIPT_SCENE_BODY }
    ]
  }
];

/** 跨进程来的模板 id 一律当不可信：不认识的返回 undefined（＝按旧流程建空骨架）。 */
export function normalizeBookTemplate(value: unknown): BookTemplateId | undefined {
  return BOOK_TEMPLATE_IDS.includes(value as BookTemplateId)
    ? (value as BookTemplateId)
    : undefined;
}

/** 某一套模板要写哪些文件；未选模板（undefined）返回空表。 */
export function bookTemplateFiles(id: BookTemplateId | undefined): readonly BookTemplateFile[] {
  if (id === undefined) return [];
  return BOOK_TEMPLATES.find((template) => template.id === id)?.files ?? [];
}

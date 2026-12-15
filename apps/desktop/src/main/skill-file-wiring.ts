import { listSkillFiles, parseFrontmatter, readSkillFile } from "@mochen/fs-store";
import {
  splitSkillId,
  stripSkillOrigin,
  type SkillContent,
  type SkillRef,
  type SkillSource
} from "@mochen/contracts";
import {
  createSkillPackImportService,
  registerSkillPackIpc,
  type SkillPackDialogLike
} from "./skill-pack-import-service.js";
import { registerSkillBackupOpenIpc } from "./skill-backup-open.js";
import { registerSkillBackupListIpc } from "./skill-backup-list.js";
import { registerSkillRestoreBackupIpc } from "./skill-restore-backup.js";

/**
 * 技能读取的三条通路与导入的两条通道，装配都在这一份里（2026-12-12）。
 *
 * 【为什么从 index.ts 搬出来】装配层贴着 800 行预算，而这里没有一件是 Electron 专属的事：
 * 全是「拆 id → 问目录 → 读/列 → 拼一句话」的纯读逻辑（导入那条也只有写盘）。搬出来之后
 * ①装配层只剩一次调用；②这几条守卫第一次能单独测（此前只能整机跑）。
 *
 * 【判据一份都没搬走，只搬接线】
 * - 「技能目录在哪」借 `dirOf`（skill-service 那一份）；
 * - 「哪些文件算文本、子路径允许多深、越界怎么判」借 fs-store 的 `listSkillFiles` / `readSkillFile`；
 * - 「目录名合不合法、同名在不在、包里哪些文件写得进去」借 skill-pack-import-service 那一套。
 * 这里只多做两件装配才看得见的事：把 `来源:目录名` 拆开去问目录（拆法用 contracts 的
 * `splitSkillId`），以及把清单里的目录名前缀摘掉——模型回填给 `read_skill_file` 的应该是
 * `references/a.md` 这种相对技能目录的形状。
 */

/** 与其它 registerXxxIpc 同款的窄句柄。 */
type Handler = (channel: string, fn: (...args: unknown[]) => unknown) => void;

export interface WireSkillFilesDeps {
  /** 技能库整表（已合并全局与书内两份）。 */
  list: () => Promise<SkillRef[]>;
  /** 按来源读一份技能文件（skill-service 的 read，带它的读取守卫）。 */
  readBody: (source: SkillSource, relPath: string) => Promise<SkillContent>;
  /** 某个来源的技能根；书还没打开 / 没配好时返回 null。 */
  dirOf: (source: SkillSource) => string | null;
  /** 这本书里停用的技能 id（P0-4）。 */
  disabledIds: () => readonly string[];
  /** IPC 注册句柄（装配层传 ipcMain.handle，测试传注册表）。 */
  handle: Handler;
  /** 主进程弹框（选 zip 文件 / 选目录），由装配层把窗口接上。 */
  pick: SkillPackDialogLike["showOpenDialog"];
  /**
   * 打开一个目录（2026-12-12，Electron 的 `shell.openPath`）。
   * 由装配层递进来，不在这里 import electron：这一份模块被用例直接 import，
   * 顶层引 electron 会让整份接线测试先撞上「node 里没有 electron」。
   */
  openPath: (target: string) => Promise<string>;
}

export interface SkillWiring {
  /** 递给 `use_skill` 的清单：停用的不出现（推荐排序在渲染层另按同一清单过滤）。 */
  listSkills: () => Promise<SkillRef[]>;
  /** 递给 `use_skill` 的正文：读不到抛中文错误（由工具层转成回执）。 */
  readSkill: (id: string) => Promise<{ title: string; text: string }>;
  /** 附属文件清单（相对技能目录）；认不出 id 或目录没配好就回空表。 */
  listSkillFiles: (id: string) => Promise<string[]>;
  /** 读一份附属文件。读不到**抛错**——由工具层转成中文回执，不在这里假装读到了空内容。 */
  readSkillFile: (id: string, relPath: string) => Promise<{ text: string; truncated: boolean }>;
}

/**
 * 把三条读取与两条导入通道一次接上。
 *
 * 合成一个入口是为了让装配层只剩一次调用：五处各写一遍会在 `index.ts` 里占掉几十行，
 * 而那里是行数预算最紧的地方（同一种合并先例见 `registerUpdateIpc`）。
 */
export function wireSkillFiles(deps: WireSkillFilesDeps): SkillWiring {
  // 导入的落点借只读那套的 `dirOf("global")`：`<appData>/skills` 全仓只许拼一次。
  registerSkillPackIpc(
    deps.handle,
    createSkillPackImportService({
      globalSkillsDir: () => deps.dirOf("global"),
      dialog: { showOpenDialog: deps.pick }
    })
  );
  // 打开留档目录（2026-12-12）：同样借 `dirOf("global")` 拼 `<技能根>/.backup`，
  // 渲染层递不进路径（见 skill-backup-open.ts 的文件头）。
  registerSkillBackupOpenIpc(deps.handle, {
    globalSkillsDir: () => deps.dirOf("global"),
    openPath: deps.openPath
  });
  // 恢复上一版（2026-12-13）：同样无参。恢复谁、从哪份留档恢复，读的是本次会话的记忆
  // （`skill-pack-result.ts` 的 summarize 记下、`skill-restore-backup.ts` 用掉）。
  registerSkillRestoreBackupIpc(deps.handle, { globalSkillsDir: () => deps.dirOf("global") });
  // 按版本挑留档（2026-12-13）：一条无参清单 + 一条只收两个名字的恢复。
  // 恢复那条的参数形状由 ipc-guard 的 `id()` 两道把关，这里不重复判。
  registerSkillBackupListIpc(deps.handle, { globalSkillsDir: () => deps.dirOf("global") });
  return {
    listSkills: async () => {
      const disabled = new Set(deps.disabledIds());
      return (await deps.list()).filter((ref) => !disabled.has(ref.id));
    },
    readSkill: async (id) => {
      const parsed = splitSkillId(id);
      // 拆不出 id ⇒ 不猜来源、不去读盘：抛中文，让装配层把「读不到」如实说出去。
      if (parsed === null) throw new Error(`认不出这份技能：${id}。`);
      // 【停用是一道硬闸，不是建议】P0-4：被停用的技能**显式读取也不放行**。
      // 理由：技能 id 会长期留在会话历史与提示词里，模型完全照着旧 id 调 use_skill；
      // 若显式读能绕过，停用开关就只会挡住清单，挡不住真正注入上下文的正文——
      // 用户以为关了，其实没关。要恢复只能回技能库把它启用（那是一份写进 book.json 的显式动作）。
      if (deps.disabledIds().includes(id)) {
        throw new Error(
          `技能「${id}」在这本书里已停用，正文不读、也不带进这一轮上下文。要恢复就到技能库把它启用。`
        );
      }
      const content = await deps.readBody(parsed.source, `${parsed.dirName}/SKILL.md`);
      // 【标题为什么不是目录名】占用条与给模型看的提示词块都用这个 title。
      // 目录名是给机器认的（chapter-intent），用户读到的是技能自己 frontmatter 里
      // 那个名字（落笔前先问清楚）——技能库那页显示的正是后者，
      // 两边不一致就成了「同一份技能，列表里一个名、上下文里另一个名」。
      // frontmatter 里没写 name 时才退回目录名：宁可显示机器名，也不要空着。
      // 只认字符串：frontmatter 的值类型是 `string | string[]`，写成列表的 name
      // 流进标题会变成「a,b」这种怪东西——宁可当它没写。
      const front = parseFrontmatter(content.content);
      const raw = front.data.name;
      const named = typeof raw === "string" ? raw.trim() : "";
      // 【只递正文，不递 frontmatter】2026-11-12：原先递的是**整份文件**，于是模型
      // use_skill 读到的第一眼是 `---\nname: 文风检查\ndescription: …\nstage: 正文\n---`——
      // 五行业务元数据摆在一份方法的开头，读起来像配置不像技能。而这三条信息模型都不需要：
      // name 就在回执标题里（【技能：文风检查…】），description 在技能清单里，
      // stage / appliesTo 只用于推荐打分。
      // 这不是「装配层该做的事」漏到这里：title 那一行已经解析过 frontmatter，
      // 取 `.body` 只是同一次解析的另一个字段，零成本。
      // 【2026-11-12 再剥一层出处】市场技能正文末尾统一有一节 `## 出处`（「改编自 …（MIT）」）。
      // 那是给人和许可证看的，不是方法：读到方法的末尾跟着一段版权声明，模型会把它当正文的一部分学。
      // 技能详情页照常显示（那条走渲染层的 readSkill，与本函数无关），这里只少递那一遍。
      const body = stripSkillOrigin(front.body.trim());
      return {
        title: named === "" ? parsed.dirName : named,
        // 只剩 frontmatter、没有正文的技能是坏技能：把原文递出去，让模型看见病在哪，
        // 别回一段空白让它以为「这技能本来就没内容」。
        text: body === "" ? content.content : body
      };
    },
    listSkillFiles: async (id) => {
      const parsed = splitSkillId(id);
      if (parsed === null) return [];
      const root = deps.dirOf(parsed.source);
      if (root === null) return [];
      const prefix = `${parsed.dirName}/`;
      // 列不出来就回空表：`use_skill` 末尾那一行省略即可，不必为一句「列不出来」多烧一条回执。
      const all = await listSkillFiles(root, parsed.dirName).catch(() => []);
      return all.filter((one) => one.startsWith(prefix)).map((one) => one.slice(prefix.length));
    },
    readSkillFile: async (id, relPath) => {
      const parsed = splitSkillId(id);
      if (parsed === null) throw new Error(`认不出这份技能：${id}。`);
      // 停用是硬闸（P0-4）：附属文件不能成为绕过「正文不读」那条路的后门——
      // 只挡清单不挡正文，停用开关就等于没关。
      if (deps.disabledIds().includes(id)) {
        throw new Error(
          `技能「${id}」在这本书里已停用，正文与附属文件都不读。要恢复就到技能库把它启用。`
        );
      }
      const root = deps.dirOf(parsed.source);
      if (root === null) throw new Error("还没打开作品目录，读不到书内技能。");
      const got = await readSkillFile(root, `${parsed.dirName}/${relPath}`);
      return { text: got.content, truncated: got.truncated };
    }
  };
}

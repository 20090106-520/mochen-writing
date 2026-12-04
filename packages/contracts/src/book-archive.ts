import type { BookProject } from "./book-project.js";
import type { BookTemplateId } from "./book-template.js";
import type { PermissionMode } from "./permission.js";
import type { BookOpenResult } from "./ipc.js";

/**
 * 整本备份导出成**一个文件**（2026-12-02）。
 *
 * 与 `book-backup:create` 的区别：那里是复制到书内的 `.mochen/backups/`（同一块盘、随书走），
 * 这里是打到书**外面**的一个 zip 里——可以拷到 U 盘、发给别人、换机器时带走。
 * 内容包含正文、设定（`.mochen/data/`）与改稿历史（`.mochen/changes/`），
 * 但不含 `.mochen/backups/`（备份里不叠备份）。
 */
export type BookArchiveExportResult =
  | { ok: true; filePath: string; fileCount: number }
  | { ok: false; reason: "no-book" | "canceled" | "io-error"; message: string };

/** 从备份文件恢复的两种方式：合并只补缺失，覆盖用文件内容替换整本书。 */
export type BookArchiveRestoreMode = "merge" | "overwrite";

/**
 * `book-archive:restore` 的回执（2026-12-02）。
 *
 * 成功侧带回重新打开后的整本书：合并/覆盖都可能改变文稿清单，渲染层必须按
 * `applyOpened` 同一份落点刷新，不能自己猜。`skipped` 只在合并档有意义（已有文件没动）。
 */
export type BookArchiveRestoreResult =
  | {
      ok: true;
      mode: BookArchiveRestoreMode;
      fileCount: number;
      skipped: number;
      book: BookOpenResult;
    }
  | {
      ok: false;
      reason: "no-book" | "canceled" | "invalid-archive" | "io-error";
      message: string;
    };

/** 新建作品时可选的附加项：开书立项与结构模板都在这里，省略时请求体不出现这两项。 */
export interface BookCreateExtras {
  project?: BookProject;
  template?: BookTemplateId;
  /** 新书权限档（2026-12-03）：省略＝不传，主进程按 contracts 默认档落盘（旧流程逐字不变）。 */
  permissionMode?: PermissionMode;
}

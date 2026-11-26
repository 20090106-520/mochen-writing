import path from "node:path";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { parseBookMeta, type BookMeta } from "@mochen/contracts";
import {
  bookMetaJson,
  defaultAtomicFs,
  writeFileAtomic,
  type AtomicWriteFs
} from "@mochen/fs-store";
import { BACKUP_NAME_RE } from "./book-backup.js";

/**
 * `book.json` 坏了之后的自救（2026-11-26）。
 *
 * 症状：`book.json` 是一本书的门牌，它解析不了，这本书**打不开**——
 * 而「从备份恢复」的面板又必须先打开书（`book-backup` 的 list/restore 都要 `bookRoot()`），
 * 于是用户最需要那枚按钮的时候，它正好够不到。普通目录备份里其实一直有 `book.json`
 * （`copyTree` 只跳过 `.mochen`），救得回来，但过去只能去资源管理器手动拷。
 *
 * 口径：
 * 1. **只从备份里拿，不凭正文瞎猜**——正文能重建出目录，但重建不出阶段、摘要、伏笔台账；
 *    猜一份形状对、内容空的 meta 比打不开更坏（用户会以为设置丢了）。
 * 2. **坏文件先另存**（`.mochen/broken/book.json-<时间戳>`），修复不销毁证据。
 * 3. **只认最新的那份能解析的备份**：备份按目录名排就是按时间排，逐份往回试，
 *    第一份能过 `parseBookMeta` 的就是它。全都过不了才回 `no-backup`。
 * 4. 没有备份 ≠ 静默失败：调用方（`book-service.open`）把原因拼进原来的错误话术里，
 *    界面上要能读到「备份在哪、还能怎么救」。
 */

export interface RepairBookMetaOptions {
  /** 坏文件另存名的时钟；测试钉死时序用，生产取系统时间。 */
  now?: () => Date;
  /** 原子写的 fs 面；测试注入坏 rename 走失败分支持用。 */
  fs?: AtomicWriteFs;
}

export type RepairBookMetaResult =
  | {
      ok: true;
      meta: BookMeta;
      /** 用上的备份目录名（`book-<时间戳>`）。 */
      backupName: string;
      /** 坏掉的原文另存在书内的相对路径（正斜杠）。 */
      brokenCopyRelPath: string;
    }
  | {
      ok: false;
      reason: "no-backup-dir" | "no-backup" | "io-error";
      /** 一句能拼进错误话术的中文，说清「备份在哪 / 还能怎么救」。 */
      message: string;
    };

/** 坏文件另存目录（书根相对，正斜杠是 IPC 与界面上的口径）。 */
export const BROKEN_META_DIR = ".mochen/broken";

/** 时间戳段：与 `changes.ts` 的备份目录同一口径（ISO 串里的 `:` 与 `.` 换掉）。 */
function stampOf(now: Date): string {
  return now.toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

async function listBackupNames(root: string): Promise<string[] | null> {
  try {
    const entries = await readdir(path.join(root, ".mochen", "backups"), { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && BACKUP_NAME_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort()
      .reverse();
  } catch {
    return null;
  }
}

/**
 * 从最近一份能解析的备份里把 `book.json` 拉回来。`brokenRaw` 是刚读出来、解析失败的那份原文——
 * 由调用方递进来，而不是这里再读一遍：两次读取之间文件可能又变了，另存的必须是**当时判坏的那份**。
 */
export async function repairBookMetaFromBackup(
  root: string,
  brokenRaw: string,
  options: RepairBookMetaOptions = {}
): Promise<RepairBookMetaResult> {
  const fs = options.fs ?? defaultAtomicFs;
  const names = await listBackupNames(root);
  if (names === null) {
    return {
      ok: false,
      reason: "no-backup-dir",
      message: "这本书里没有 .mochen/backups 备份目录，也没有第二份 book.json 可用。"
    };
  }

  for (const name of names) {
    const backupMetaPath = path.join(root, ".mochen", "backups", name, "book.json");
    let raw: string;
    let meta: BookMeta;
    try {
      raw = await readFile(backupMetaPath, "utf8");
      meta = parseBookMeta(JSON.parse(raw));
    } catch {
      // 这一份也坏 / 没带 book.json：换下一份，不在一份坏备份上停住。
      continue;
    }

    try {
      const now = (options.now ?? (() => new Date()))();
      const brokenRelPath = `${BROKEN_META_DIR}/book.json-${stampOf(now)}`;
      const brokenAbsPath = path.join(root, ...brokenRelPath.split("/"));
      await mkdir(path.dirname(brokenAbsPath), { recursive: true });
      await writeFileAtomic(brokenAbsPath, brokenRaw, fs);
      // 写回的是过了一遍 zod 的规范形状，不是备份里那串原始字节：
      // 与 `book-meta.ts`「盘上形状只由一家定」同一条规矩。
      await writeFileAtomic(path.join(root, "book.json"), bookMetaJson(meta), fs);
      return { ok: true, meta, backupName: name, brokenCopyRelPath: brokenRelPath };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: "io-error", message: `写回 book.json 失败：${message}` };
    }
  }

  return {
    ok: false,
    reason: "no-backup",
    message:
      `备份目录里有 ${names.length} 份备份，但没有一份带着能解析的 book.json。` +
      "可以手动把最近一份备份里的 book.json 复制回书根，或从正文重建这本书。"
  };
}

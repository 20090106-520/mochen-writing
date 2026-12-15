import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  parseBookMeta,
  type BookArchiveExportResult,
  type BookArchiveRestoreMode,
  type BookArchiveRestoreResult,
  type BookOpenResult
} from "@mochen/contracts";
import {
  buildArchiveZip,
  isWriteScratchName,
  readArchiveZip,
  type ArchiveEntry
} from "@mochen/fs-store";
import { handleTrusted, type DenyInfo, type IpcRegistrar } from "./ipc-guard.js";

/**
 * 整本备份的「一个文件」那一路（2026-12-02）。
 *
 * 与 `book-backup.ts` 的分工：
 * - 那边是复制到 `<书>/.mochen/backups/`，同一块盘、随书走、Explorer 直开；
 * - 这边是打到书**外面**的一个 zip，带正文、设定（`.mochen/data/`）与改稿历史
 *   （`.mochen/changes/`），可以拷进 U 盘或发给别人。
 * 两份都保留：日常防丢靠自动备份，换机器/求援靠这个文件。
 *
 * 【恢复的两种方式】
 * - 合并：只补当前书里没有的文件，已有的一个字都不动；
 * - 覆盖：把备份文件里的内容写进一个临时目录，整本书目录换过去，再重新打开。
 *   覆盖是用户明确点的动作，不做「猜他要哪一半」的折中。
 */

export interface BookArchiveDialogLike {
  showSaveDialog(options: {
    title: string;
    defaultPath?: string;
    filters: { name: string; extensions: string[] }[];
  }): Promise<{ canceled: boolean; filePath?: string }>;
  showOpenDialog(options: {
    title: string;
    filters: { name: string; extensions: string[] }[];
    properties: string[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface BookArchiveServiceDeps {
  /** 当前书根；没开书回 null。 */
  bookRoot(): string | null;
  /** 覆盖前先关书：主进程快照还指着旧目录时不能整个搬走。 */
  closeBook(): Promise<void>;
  /** 恢复后重新打开；回执把它交给渲染层按开书同一份落点刷新。 */
  openBook(root: string): Promise<BookOpenResult>;
  dialog: BookArchiveDialogLike;
  now?: () => Date;
}

export interface BookArchiveService {
  exportArchive(): Promise<BookArchiveExportResult>;
  restore(mode: BookArchiveRestoreMode): Promise<BookArchiveRestoreResult>;
}

const ARCHIVE_FILTER = { name: "墨宸作品备份", extensions: ["zip"] };
const MAX_ENTRIES = 20000;
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function dayOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function ioText(what: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${what}失败：${message}`;
}

async function exists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false
  );
}

/** 递归收整本书；`.mochen/backups/` 整个跳过（备份里不叠备份），原子写半成品也跳过。 */
async function collectTree(root: string, dir: string, out: ArchiveEntry[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (isWriteScratchName(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (rel === ".mochen/backups") continue;
      await collectTree(root, full, out);
      continue;
    }
    if (!entry.isFile()) continue;
    out.push({ name: rel, data: await readFile(full) });
  }
}

/**
 * 归档内路径 → 安全的相对路径；越界/绝对路径一律抛。
 *
 * 2026-12-12 起也导出给 `skill-pack-import-service.ts` 用：同样是「从 zip 里读出来的名字」，
 * 同样是穿越那条判据——两边各写一份，迟早一边拦住另一边放过（铁律 6）。
 */
export function safeEntryName(name: string): string {
  if (name === "" || name.includes("\0")) throw new Error("归档里有一条空路径");
  const posix = name.replaceAll("\\", "/");
  if (posix.startsWith("/") || /^[A-Za-z]:/.test(posix)) {
    throw new Error(`归档里有绝对路径：${name}`);
  }
  const parts = posix.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`归档里有越界路径：${name}`);
  }
  return parts.join("/");
}

function writeAll(root: string, entries: readonly { relPath: string; data: Uint8Array }[]) {
  return (async () => {
    for (const entry of entries) {
      const target = path.join(root, ...entry.relPath.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, entry.data);
    }
  })();
}

export function createBookArchiveService(deps: BookArchiveServiceDeps): BookArchiveService {
  const now = deps.now ?? (() => new Date());

  return {
    async exportArchive(): Promise<BookArchiveExportResult> {
      const root = deps.bookRoot();
      if (root === null) {
        return {
          ok: false,
          reason: "no-book",
          message: "还没打开作品——导出跟着当前这本书走。"
        };
      }
      const safeTitle =
        path
          .basename(root)
          .replace(/[\\/:*?"<>|]/g, "-")
          .trim() || "作品";
      const saved = await deps.dialog.showSaveDialog({
        title: "导出整本备份文件",
        defaultPath: `${safeTitle}-墨宸备份-${dayOf(now())}.zip`,
        filters: [ARCHIVE_FILTER, { name: "所有文件", extensions: ["*"] }]
      });
      if (saved.canceled || saved.filePath === undefined || saved.filePath === "") {
        return { ok: false, reason: "canceled", message: "" };
      }
      try {
        const entries: ArchiveEntry[] = [];
        await collectTree(root, root, entries);
        await writeFile(saved.filePath, buildArchiveZip(entries));
        return { ok: true, filePath: saved.filePath, fileCount: entries.length };
      } catch (error) {
        return { ok: false, reason: "io-error", message: ioText("导出备份文件", error) };
      }
    },

    async restore(mode): Promise<BookArchiveRestoreResult> {
      const root = deps.bookRoot();
      if (root === null) {
        return {
          ok: false,
          reason: "no-book",
          message: "还没打开作品——恢复要有当前这本书作落点。"
        };
      }
      const picked = await deps.dialog.showOpenDialog({
        title: "选择整本备份文件",
        filters: [ARCHIVE_FILTER, { name: "所有文件", extensions: ["*"] }],
        properties: ["openFile"]
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return { ok: false, reason: "canceled", message: "" };
      }
      let accepted: { relPath: string; data: Uint8Array }[];
      try {
        const bytes = await readFile(picked.filePaths[0]!);
        const raw = readArchiveZip(bytes);
        if (raw.length > MAX_ENTRIES) {
          return {
            ok: false,
            reason: "invalid-archive",
            message: `备份文件里有 ${raw.length} 个文件，超过 ${MAX_ENTRIES} 的上限。`
          };
        }
        let total = 0;
        accepted = [];
        for (const entry of raw) {
          // 有些压缩工具会带目录条目（名字以 / 结尾）：它们不写文件，跳过即可。
          if (entry.name.endsWith("/")) continue;
          const relPath = safeEntryName(entry.name);
          if (relPath === "book.json") {
            // 只认这一份是书：JSON 坏了就不是备份，宁可当场拒绝也不写成一本打不开的书。
            parseBookMeta(JSON.parse(new TextDecoder().decode(entry.data)));
          }
          // 备份里叠着的旧备份、原子写半成品都不写回书里。
          if (relPath.startsWith(".mochen/backups/")) continue;
          if (isWriteScratchName(path.posix.basename(relPath))) continue;
          total += entry.data.byteLength;
          if (total > MAX_TOTAL_BYTES) {
            return {
              ok: false,
              reason: "invalid-archive",
              message: "备份文件解压后超过 1 GB，不像是纯文稿备份。"
            };
          }
          accepted.push({ relPath, data: entry.data });
        }
        if (!accepted.some((entry) => entry.relPath === "book.json")) {
          return {
            ok: false,
            reason: "invalid-archive",
            message: "这份文件里没有 book.json，不像是一本书的备份。"
          };
        }
      } catch (error) {
        return {
          ok: false,
          reason: "invalid-archive",
          message: `这份文件不是可用的整本备份：${
            error instanceof Error ? error.message : String(error)
          }`
        };
      }

      if (mode === "merge") {
        try {
          let written = 0;
          let skipped = 0;
          for (const entry of accepted) {
            const target = path.join(root, ...entry.relPath.split("/"));
            if (await exists(target)) {
              skipped += 1;
              continue;
            }
            await mkdir(path.dirname(target), { recursive: true });
            await writeFile(target, entry.data);
            written += 1;
          }
          return { ok: true, mode, fileCount: written, skipped, book: await deps.openBook(root) };
        } catch (error) {
          return { ok: false, reason: "io-error", message: ioText("合并备份", error) };
        }
      }

      // 覆盖：先落到旁边的临时目录，整书目录一次换过去；换之前先关书。
      try {
        await deps.closeBook();
      } catch (error) {
        return { ok: false, reason: "io-error", message: ioText("关闭当前作品", error) };
      }
      const parent = path.dirname(root);
      const base = path.basename(root);
      const stamp = `${now().getTime()}-${process.pid}`;
      const staging = path.join(parent, `.${base}.mochen-restore-${stamp}`);
      const old = path.join(parent, `.${base}.mochen-old-${stamp}`);
      try {
        await mkdir(staging, { recursive: true });
        await writeAll(staging, accepted);
      } catch (error) {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined);
        return {
          ok: false,
          reason: "io-error",
          message: `${ioText("写出备份内容", error)}（当前这本书没有动）`
        };
      }
      try {
        await rename(root, old);
      } catch (error) {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined);
        return { ok: false, reason: "io-error", message: ioText("腾出书的目录", error) };
      }
      try {
        await rename(staging, root);
      } catch (error) {
        await rename(old, root).catch(() => undefined);
        await rm(staging, { recursive: true, force: true }).catch(() => undefined);
        return { ok: false, reason: "io-error", message: ioText("换上新内容", error) };
      }
      let book: BookOpenResult;
      try {
        book = await deps.openBook(root);
      } catch (error) {
        // 新内容打不开就换回原来那本：恢复失败不能把用户原本能写的书弄没。
        await rm(root, { recursive: true, force: true }).catch(() => undefined);
        await rename(old, root).catch(() => undefined);
        return {
          ok: false,
          reason: "invalid-archive",
          message: `备份文件里的书打不开，已恢复原来的书：${
            error instanceof Error ? error.message : String(error)
          }`
        };
      }
      await rm(old, { recursive: true, force: true }).catch(() => undefined);
      return { ok: true, mode, fileCount: accepted.length, skipped: 0, book };
    }
  };
}

export function registerBookArchiveIpc(register: IpcRegistrar, service: BookArchiveService): void {
  // 被闸挡下时照契约回形状：渲染层按 `ok/reason` 读，抛错会让对话框悬在 await 上。
  const deny = (info: DenyInfo): unknown => ({
    ok: false,
    reason: "io-error",
    message: info.message
  });
  handleTrusted(register, IPC_CHANNELS.bookArchiveExport, () => service.exportArchive(), {
    deny
  });
  handleTrusted(
    register,
    IPC_CHANNELS.bookArchiveRestore,
    (_event, mode) => service.restore(mode === "overwrite" ? "overwrite" : "merge"),
    { deny }
  );
}

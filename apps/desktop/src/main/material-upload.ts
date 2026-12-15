import { copyFile, mkdir, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  IPC_CHANNELS,
  MATERIAL_UPLOAD_ATTACHMENT_MAX_BYTES,
  MATERIAL_UPLOAD_DOCX_EXT,
  MATERIAL_UPLOAD_MAX_BYTES,
  MATERIAL_UPLOAD_MAX_FILES,
  MATERIAL_UPLOAD_TEXT_EXTS,
  detectTxtEncoding,
  docxXmlToText,
  extOf,
  materialUploadKindOf,
  materialUploadTitle,
  materialUploadTitleVariant,
  planMaterialUploadPaths,
  proseCharCount,
  stemOf,
  type MaterialUploadItem,
  type MaterialUploadResult,
  type MaterialUploadSkipped
} from "@mochen/contracts";
import {
  createDocFile,
  readArchiveZip,
  defaultAtomicFs,
  type AtomicWriteFs
} from "@mochen/fs-store";
import { handleTrusted, type IpcRegistrar } from "./ipc-guard.js";

/**
 * 上传文件 / 文件夹到素材库（2026-12-13）。两条通道，都没有参数：
 * - `materials:upload-files`：弹多选文件框 → 逐个读 → 落 `materials/`；
 * - `materials:upload-folder`：弹选目录框 → 递归收文本类文件（跳过点目录与 `node_modules`）→ 同上。
 *
 * 【为什么选文件框必须在主进程】渲染层没有任意读盘的能力，这正是沙箱的意义：
 * 它连一个路径都递不进来，也就不存在「传个 `../..` 读到别处」这条路。
 *
 * 【为什么写盘不另造通路】落盘走 `createDocFile` 的既有守卫（安全路径 / 文稿目录 /
 * 已存在拒绝 / 原子写），与行内新建、TXT 导入同一扇门——判据一份都不新造。
 *
 * 【撞名怎么处理】`planMaterialUploadPaths` 在写第一个字之前就把整批路径规划好：
 * 已存在 / 批内重名都自动加序号（`（2）`、`（3）`……），**绝不覆盖**已有素材。
 * 不采用导入那条「改好标题再导」的说法：这个入口没有改标题的地方，那是死路。
 *
 * 【非文本文件】PDF、图片、压缩包这类解不出字的，原样复制进 `materials/attachments/`
 * 再写一张说明卡——收得住、说得清（卡上写明「文字模型读不到」），不假装解析过。
 */

/** 与 pick-directory 同形的窄接口：dialog 的重载签名不好直接对接可测试的窄面。 */
export interface MaterialUploadDialogLike {
  showOpenDialog(options: {
    title: string;
    filters?: { name: string; extensions: string[] }[];
    properties: string[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface MaterialUploadServiceDeps {
  /** 当前书的根与已有文稿清单（撞名判定用）；没开书返回 null。 */
  book: () => { root: string; docRelPaths: string[] } | null;
  dialog: MaterialUploadDialogLike;
  /** 读文件字节（测试缝）。 */
  readBytes?: (filePath: string) => Promise<Buffer>;
  /** 原子写 fs 缝（测试缝），与 book-service 同源。 */
  fs?: AtomicWriteFs;
  /** 一次最多收多少个文件（防呆）。 */
  maxFiles?: number;
}

export interface MaterialUploadService {
  files(): Promise<MaterialUploadResult>;
  folder(): Promise<MaterialUploadResult>;
}

/** 附件目录（书内，正斜杠）。扫描器只认 `.md`，所以附件本身不会冒充文稿。 */
const ATTACHMENT_DIR = "materials/attachments";

/** 撞名改名的上限（与 contracts 里那份规划同一档）：连撞 20 次就认了。 */
const ATTACHMENT_VARIANT_LIMIT = 20;

/** 字节数 → 人话（说明卡上写的那一栏）。 */
function bytesLabel(size: number): string {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
}

/** 收录日期按 `YYYY-MM-DD` 记（本地时区），与网搜素材卡同一口径。 */
function stampOf(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** 附件名：过一遍文件名安全判据，撞名加序号；重名到上限回 null（调用方按 skipped 报）。 */
function attachmentFileName(fileName: string, used: Set<string>): string | null {
  const ext = extOf(fileName);
  const safeExt = /^[a-z0-9]{1,8}$/.test(ext) ? `.${ext}` : "";
  const base = materialUploadTitle(stemOf(fileName));
  let name = `${base}${safeExt}`;
  let attempt = 1;
  while (used.has(name)) {
    if (attempt > ATTACHMENT_VARIANT_LIMIT) return null;
    name = `${materialUploadTitleVariant(base, attempt)}${safeExt}`;
    attempt += 1;
  }
  used.add(name);
  return name;
}

/** 附件说明卡：路径、大小、来源、以及「字读不到」这个事实——不粉饰。 */
function attachmentCardBody(
  relAttachment: string,
  fileName: string,
  size: number,
  at: string
): string {
  return [
    `附件：${relAttachment}（${bytesLabel(size)}）`,
    `上传：${at}，来自「${fileName}」。`,
    "",
    "这份文件不是纯文本（PDF / 图片 / 压缩包这一类），里面的字模型读不到。",
    "要用它写稿，先转成 txt 或 docx 再传一次；只想收着原件的，留这份说明就够。"
  ].join("\n");
}

/** 解 docx 的正文：只认 `word/document.xml`，解不开回 null（调用方按 skipped 报）。 */
function docxToText(bytes: Buffer): string | null {
  try {
    const entries = readArchiveZip(bytes);
    const doc = entries.find((entry) => entry.name === "word/document.xml");
    if (doc === undefined) return null;
    return docxXmlToText(
      Buffer.from(doc.data.buffer, doc.data.byteOffset, doc.data.byteLength).toString("utf8")
    );
  } catch {
    return null;
  }
}

export function createMaterialUploadService(
  deps: MaterialUploadServiceDeps
): MaterialUploadService {
  const readBytes = deps.readBytes ?? ((filePath: string) => readFile(filePath));
  const fs = deps.fs ?? defaultAtomicFs;
  const maxFiles = deps.maxFiles ?? MATERIAL_UPLOAD_MAX_FILES;

  /** 递归收文本类文件（文件夹那条用）。点目录与 `node_modules` 跳过——那不是资料。 */
  async function collect(dir: string, out: string[]): Promise<void> {
    if (out.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= maxFiles) return;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await collect(full, out);
        continue;
      }
      if (!entry.isFile()) continue;
      if (materialUploadKindOf(entry.name) === null) continue;
      out.push(full);
    }
  }

  /** 附件目录里已有的名字：撞名判定要连盘上那份一起看。 */
  async function takenAttachments(root: string): Promise<Set<string>> {
    const entries = await readdir(path.join(root, "materials", "attachments")).catch(() => []);
    return new Set<string>(entries);
  }

  /**
   * 一批文件的主流程。整批**先规划、再逐篇写**：规划阶段就把撞名解决掉，
   * 写到一半失败时把已落成的几篇原样交回（不吞掉，用户知道自己有什么）。
   */
  async function run(paths: string[], truncated: boolean): Promise<MaterialUploadResult> {
    const book = deps.book();
    if (book === null)
      return { ok: false, reason: "no-book", message: "尚未打开作品目录，先在左栏打开一本书。" };
    const planned = planMaterialUploadPaths(
      paths.map((one) => path.basename(one)),
      new Set(book.docRelPaths)
    );
    const created: MaterialUploadItem[] = [];
    const skipped: MaterialUploadSkipped[] = [];
    const attachmentsUsed = await takenAttachments(book.root);
    const at = stampOf(new Date());

    for (let index = 0; index < paths.length; index += 1) {
      const full = paths[index]!;
      const name = path.basename(full);
      const plan = planned[index]!;
      if (plan.relPath === null) {
        skipped.push({ name, reason: "这个名字当不了文件名（连试 20 次都撞名）。" });
        continue;
      }
      const info = await stat(full).catch(() => null);
      if (info === null || !info.isFile()) {
        skipped.push({ name, reason: "读不到这个文件（可能已被移走或没有权限）。" });
        continue;
      }
      const kind = materialUploadKindOf(name);
      const limit =
        kind === null ? MATERIAL_UPLOAD_ATTACHMENT_MAX_BYTES : MATERIAL_UPLOAD_MAX_BYTES;
      if (info.size > limit) {
        skipped.push({
          name,
          reason: `超过单文件 ${Math.round(limit / 1024 / 1024)} MB 上限。`
        });
        continue;
      }

      let body: string;
      if (kind === "text") {
        const bytes = await readBytes(full).catch(() => null);
        if (bytes === null) {
          skipped.push({ name, reason: "读这个文件时出错。" });
          continue;
        }
        body = new TextDecoder(detectTxtEncoding(bytes))
          .decode(bytes)
          .replace(/^\uFEFF/, "")
          .trim();
      } else if (kind === "docx") {
        const bytes = await readBytes(full).catch(() => null);
        const text = bytes === null ? null : docxToText(bytes);
        if (text === null) {
          skipped.push({ name, reason: "这个 docx 解不开（不是完整的 Word 文件）。" });
          continue;
        }
        body = text;
      } else {
        const attachmentName = attachmentFileName(name, attachmentsUsed);
        if (attachmentName === null) {
          skipped.push({ name, reason: "附件改名试到上限都撞名，换个别名再传。" });
          continue;
        }
        const targetDir = path.join(book.root, "materials", "attachments");
        try {
          await mkdir(targetDir, { recursive: true });
          await copyFile(full, path.join(targetDir, attachmentName));
        } catch {
          skipped.push({ name, reason: "复制附件时出错（磁盘满了或被占用）。" });
          continue;
        }
        body = attachmentCardBody(`${ATTACHMENT_DIR}/${attachmentName}`, name, info.size, at);
      }

      if (body.trim() === "") {
        skipped.push({ name, reason: "文件里没有读到正文。" });
        continue;
      }

      // 写盘走既有守卫：「已存在拒绝」兜在计划之外的那一层（盘面可能落后于快照）。
      let result: Awaited<ReturnType<typeof createDocFile>>;
      try {
        result = await createDocFile(book.root, plan.relPath, plan.title, fs, body);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          reason: "io-error",
          message:
            created.length === 0
              ? `写入失败：${message}`
              : `已写入前 ${created.length} 篇后中断：${message}。再传一次剩下的即可。`,
          created,
          skipped
        };
      }
      if (!result.ok) {
        if (result.reason === "already-exists") {
          skipped.push({ name, reason: `素材库里已有「${plan.title}」，没有覆盖。` });
          continue;
        }
        return {
          ok: false,
          reason: "io-error",
          message:
            created.length === 0
              ? `「${name}」写入失败：${result.message}`
              : `已写入前 ${created.length} 篇后中断：${result.message}。再传一次剩下的即可。`,
          created,
          skipped
        };
      }
      created.push({ title: plan.title, relPath: plan.relPath, chars: proseCharCount(body) });
    }

    if (truncated) {
      skipped.push({
        name: "（其余文件）",
        reason: `一次最多收 ${maxFiles} 个文件，剩下的请分几次传。`
      });
    }
    if (created.length === 0) {
      const reason = skipped[0]?.reason ?? "没有选中任何文件。";
      return {
        ok: false,
        reason: "empty",
        message:
          skipped.length === 0
            ? "没有选中任何文件。"
            : `这些文件都没收下——${reason}（共 ${skipped.length} 个）。`,
        skipped
      };
    }
    return { ok: true, created, skipped };
  }

  return {
    async files(): Promise<MaterialUploadResult> {
      if (deps.book() === null)
        return { ok: false, reason: "no-book", message: "尚未打开作品目录，先在左栏打开一本书。" };
      const picked = await deps.dialog.showOpenDialog({
        title: "选择要上传的文件（可多选）",
        filters: [
          {
            name: "文本与 Word",
            extensions: [...MATERIAL_UPLOAD_TEXT_EXTS, MATERIAL_UPLOAD_DOCX_EXT]
          },
          { name: "所有文件", extensions: ["*"] }
        ],
        properties: ["openFile", "multiSelections"]
      });
      if (picked.canceled || picked.filePaths.length === 0)
        return { ok: false, reason: "canceled", message: "" };
      return run(picked.filePaths.slice(0, maxFiles), picked.filePaths.length > maxFiles);
    },

    async folder(): Promise<MaterialUploadResult> {
      if (deps.book() === null)
        return { ok: false, reason: "no-book", message: "尚未打开作品目录，先在左栏打开一本书。" };
      const picked = await deps.dialog.showOpenDialog({
        title: "选择要上传的文件夹",
        properties: ["openDirectory"]
      });
      if (picked.canceled || picked.filePaths.length === 0)
        return { ok: false, reason: "canceled", message: "" };
      const collected: string[] = [];
      await collect(picked.filePaths[0]!, collected);
      if (collected.length === 0)
        return {
          ok: false,
          reason: "empty",
          message: "这个文件夹里没有能读的文本文件（txt / md / docx）。"
        };
      return run(collected, collected.length >= maxFiles);
    }
  };
}

export function registerMaterialUploadIpc(
  register: IpcRegistrar,
  service: MaterialUploadService
): void {
  // 两条都没有参数：选文件框与选目录框全在主进程弹，渲染层连一个路径都递不进来。
  handleTrusted(register, IPC_CHANNELS.materialsUploadFiles, () => service.files());
  handleTrusted(register, IPC_CHANNELS.materialsUploadFolder, () => service.folder());
}

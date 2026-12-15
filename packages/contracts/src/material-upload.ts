/**
 * 上传文件到素材库（2026-12-13）。
 *
 * 【为什么要有这一份】素材库过去只有两条进料口：导入 TXT（切章）与网搜落卡。
 * 用户手上的资料常常是 `docx`、一整个 `资料/` 文件夹，或者 PDF / 图片这种「读不出字、
 * 但确实要收着」的东西——这两类都进不来。这一份是那条入口的**判定层**：
 *
 * - **纯判定**（这一份）：扩展名归类、标题收口（撞名加序号）、docx 的 XML 抽文本——主进程与单测同吃一份，无 IO；
 * - **IO 与守卫**（main/material-upload.ts）：弹框、读字节、解 zip、复制附件、落盘——
 *   走 fs-store 的 `createDocFile` 既有守卫（安全路径 / 文稿目录 / 已存在拒绝 / 原子写），
 *   不另写第二套。
 *
 * 【为什么非文本文件也收】「上传文件的地方」如果只认 txt，用户传一个 PDF 得到的是一句拒绝，
 * 那就不叫上传入口。所以客户端不支持的格式**原样复制**进 `materials/attachments/`，
 * 再写一张说明卡（写明路径与「文字模型读不到」这个事实）——收得住、说得清，不假装解析过。
 */

import { planDocRelPath, sanitizeDocFileName } from "./book.js";

/** 单个文本 / docx 文件的字节上限。与 TXT 导入同一档：一部 700 万字长篇还有余。 */
export const MATERIAL_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

/** 单个附件（PDF / 图片 / 压缩包）的字节上限：附件不解码，只搬运，放宽一档。 */
export const MATERIAL_UPLOAD_ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024;

/** 一次上传的文件数上限（文件夹递归也在内）：防呆，别把整个下载目录当素材拖进来。 */
export const MATERIAL_UPLOAD_MAX_FILES = 200;

/** 标题上限：与网搜素材卡同一档（60 字），撑得住一句完整文件名。 */
export const MATERIAL_UPLOAD_TITLE_MAX = 60;

/** 文件名全空时的兜底名字：宁可叫「上传的素材」，也不落一篇没有名字的文稿。 */
export const MATERIAL_UPLOAD_FALLBACK_TITLE = "上传的素材";

/**
 * 能直接解成文字的扩展名（小写、不带点）。
 *
 * 刻意只收纯文本与 md 这两类「进来就是字」的：`html` 要剥标签、`rtf` 要解控制字，
 * 半吊子的解析比不收更糟（素材会被静悄悄污染）。`docx` 单独一条路，因为它要先解 zip。
 */
export const MATERIAL_UPLOAD_TEXT_EXTS = [
  "txt",
  "text",
  "md",
  "markdown",
  "json",
  "csv",
  "log"
] as const;

/** docx 的扩展名（解 zip 取 `word/document.xml`）。 */
export const MATERIAL_UPLOAD_DOCX_EXT = "docx";

/** 能给出「这是哪一类」的文件名判据。附件一律返回 null，由调用方按附件处理。 */
export function materialUploadKindOf(fileName: string): "text" | "docx" | null {
  const ext = extOf(fileName);
  if (ext === MATERIAL_UPLOAD_DOCX_EXT) return "docx";
  return (MATERIAL_UPLOAD_TEXT_EXTS as readonly string[]).includes(ext) ? "text" : null;
}

/** 小写扩展名（不带点）；没有扩展名回空串。 */
export function extOf(fileName: string): string {
  const base = fileName.replaceAll("\\", "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

/** 去掉扩展名的文件名（标题的原料）。 */
export function stemOf(fileName: string): string {
  const base = fileName.replaceAll("\\", "/").split("/").pop() ?? "";
  const ext = extOf(base);
  return ext === "" ? base : base.slice(0, base.length - ext.length - 1);
}

/**
 * 文件名 → 文稿标题：折叠空白、截到上限、过 `sanitizeDocFileName`（唯一一份文件名安全判据）。
 * 当不了文件名的（`CON`、纯符号）退回兜底名——**绝不**让写入那一步报一句「改好标题再导」
 * 而界面上根本没有改标题的地方。
 */
export function materialUploadTitle(
  raw: string,
  fallback: string = MATERIAL_UPLOAD_FALLBACK_TITLE
): string {
  const flat = raw.replace(/\s+/g, " ").trim();
  if (flat === "") return fallback;
  const capped =
    flat.length <= MATERIAL_UPLOAD_TITLE_MAX
      ? flat
      : `${flat.slice(0, MATERIAL_UPLOAD_TITLE_MAX)}…`;
  const safe = sanitizeDocFileName(capped);
  return safe === null || safe === "" ? fallback : safe;
}

/**
 * 撞名时的改名：加序号后缀（`（2）`、`（3）`……），**绝不覆盖已有内容**。
 * 与网搜素材卡的 `materialCardTitleVariant` 同一套做法（那边的界面同样没有改标题的地方），
 * 但真身各在自己包里：contracts 不能 import 渲染层。
 */
export function materialUploadTitleVariant(base: string, attempt: number): string {
  const n = Math.max(1, Math.trunc(attempt));
  const suffix = `（${n + 1}）`;
  const room = Math.max(1, MATERIAL_UPLOAD_TITLE_MAX - suffix.length);
  const head = base.length > room ? base.slice(0, room) : base;
  const safe = sanitizeDocFileName(`${head}${suffix}`);
  return safe === null || safe === "" ? `${MATERIAL_UPLOAD_FALLBACK_TITLE}${suffix}` : safe;
}

/** 撞名改名的上限：连撞 20 次就认了（那说明书里真有一堆同名素材）。 */
const TITLE_VARIANT_LIMIT = 20;

export interface MaterialUploadPlanItem {
  title: string;
  /** 规划出来的书内相对路径；null = 这个名字连试 20 次都落不下（调用方按 skipped 报）。 */
  relPath: string | null;
}

/**
 * 给一批文件名规划素材路径（纯函数，主进程与单测同吃一份）。
 *
 * 撞名判定同时看**盘上快照**与**批内已占**：`materials/参考.md` 已存在时，第二个同名文件
 * 落成 `materials/参考（2）.md`——不覆盖、不把用户堵在「改好标题再导」上。
 */
export function planMaterialUploadPaths(
  fileNames: readonly string[],
  taken: ReadonlySet<string>
): MaterialUploadPlanItem[] {
  const used = new Set(taken);
  return fileNames.map((fileName) => {
    const base = materialUploadTitle(stemOf(fileName));
    let title = base;
    let relPath = planDocRelPath("material", title);
    let attempt = 1;
    while (relPath === null || used.has(relPath)) {
      if (attempt > TITLE_VARIANT_LIMIT) return { title: base, relPath: null };
      title = materialUploadTitleVariant(base, attempt);
      relPath = planDocRelPath("material", title);
      attempt += 1;
    }
    used.add(relPath);
    return { title, relPath };
  });
}

/** XML 里那五个具名实体（docx 的正文只有这五个是常客）。 */
const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'"
};

/** 解 XML 实体：具名五个 + 十进制 / 十六进制数值引用。解不出的原样留着，不吞字。 */
function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&(amp|lt|gt|quot|apos);/g, (all) => XML_ENTITIES[all] ?? all)
    .replace(/&#(\d+);/g, (all, code: string) => {
      const point = Number(code);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : all;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (all, code: string) => {
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : all;
    });
}

/**
 * `word/document.xml` → 纯文本（纯函数，唯一一份）。
 *
 * 只做三件 docx 里真会发生的事：
 * ① `<w:p>` 收尾＝换行（段落是 docx 的正文单位，丢了它整篇会挤成一行）；
 * ② `<w:br/>` 与 `<w:tab/>` 各留一个换行 / 制表；其余标签全剥；
 * ③ 解实体、去行尾空白、把三连空行压成两行（Word 的空段会成片出现）。
 *
 * 刻意不认样式、不认表格结构、不认批注——素材要的是字，不是排版。
 */
export function docxXmlToText(xml: string): string {
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    // 空段落 Word 写成自闭合的 `<w:p/>`：只认 `</w:p>` 会把这些空行整片吞掉。
    .replace(/<w:p\b[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n");
  const text = decodeXmlEntities(withBreaks.replace(/<[^>]+>/g, ""));
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 一篇落成的素材（回执里给界面看的那几栏）。 */
export interface MaterialUploadItem {
  title: string;
  relPath: string;
  chars: number;
}

/** 一个没收下的文件：名字 + 一句人话（界面原样摆出来，不藏）。 */
export interface MaterialUploadSkipped {
  name: string;
  reason: string;
}

/**
 * 上传回执。`canceled` 与 `empty` 单列：前者是用户点了取消（正常操作，界面不发红），
 * 后者是「一个都没收下」（要如实说，别把空手说成完成）。
 */
export type MaterialUploadResult =
  | {
      ok: true;
      created: MaterialUploadItem[];
      skipped: MaterialUploadSkipped[];
    }
  | {
      ok: false;
      reason: "canceled" | "no-book" | "empty" | "read-error" | "io-error";
      message: string;
      /** 半途失败时已经落成的那几篇（不吞掉，用户知道自己有什么）。 */
      created?: MaterialUploadItem[];
      skipped?: MaterialUploadSkipped[];
    };

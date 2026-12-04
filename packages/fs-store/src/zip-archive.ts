/**
 * 整本备份的 ZIP 容器（2026-12-02）。
 *
 * 与 `zip.ts`（EPUB 专用）刻意分开：那一份的注释把「不做 Unicode 文件名标志位」钉成
 * EPUB 的刻意选择，而整本书里的目录名是中文（`chapters/第一章.md`），没有 UTF-8 标志位
 * 别的解压工具会把它读成乱码。这里只做整本备份需要的两件事：
 * 写入（deflate，文件名带 UTF-8 位）与读回（stored / deflate）。
 *
 * 仍然零依赖：`node:zlib` 自带 `deflateRawSync` / `inflateRawSync` / `crc32`。
 */

import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export interface ArchiveEntry {
  /** 归档内路径，正斜杠分隔。 */
  name: string;
  data: Uint8Array;
}

/** 通用标志位 bit 11：文件名与注释是 UTF-8。中文目录名必须置这一位。 */
const UTF8_FLAG = 0x0800;
const DOS_TIME = 0;
const DOS_DATE = 33; // 1980-01-01，zip 纪元起点

/** 造一个 zip。条目顺序即归档顺序，不做目录条目。 */
export function buildArchiveZip(entries: readonly ArchiveEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
    const body = deflateRawSync(raw, { level: 9 });
    const sum = crc32(raw) >>> 0;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, body);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + body.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, end]);
}

/** 找不到中央目录结束记录时抛这一句（调用方转成「这份文件不是备份」）。 */
function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error("这不是一个完整的 zip 文件");
}

/**
 * 读回 zip。只支持 stored 与 deflate、不加密、不 ZIP64——正是本模块写出来的形状。
 * 任何越界、校验失败都抛一句中文 Error，由调用方转成 `invalid-archive`。
 */
export function readArchiveZip(bytes: Uint8Array): ArchiveEntry[] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: ArchiveEntry[] = [];

  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error(`第 ${i + 1} 条目录记录坏了`);
    }
    const flags = buf.readUInt16LE(p + 8);
    if ((flags & 0x0001) !== 0) throw new Error("备份文件加了密，读不了");
    const method = buf.readUInt16LE(p + 10);
    const sum = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const nameStart = p + 46;
    if (nameStart + nameLen > buf.length) throw new Error("文件名越界");
    const name = Buffer.from(buf.subarray(nameStart, nameStart + nameLen)).toString("utf8");
    p = nameStart + nameLen + extraLen + commentLen;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`${name} 的本地文件头坏了`);
    }
    const dataStart =
      localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (dataStart + compSize > buf.length) throw new Error(`${name} 的内容越界`);
    const body = buf.subarray(dataStart, dataStart + compSize);

    let data: Uint8Array;
    if (method === 0) {
      data = new Uint8Array(body);
    } else if (method === 8) {
      try {
        data = new Uint8Array(inflateRawSync(body));
      } catch {
        throw new Error(`${name} 解压失败`);
      }
    } else {
      throw new Error(`${name} 用了不支持的压缩方式（${method}）`);
    }
    if (data.byteLength !== uncompSize) throw new Error(`${name} 的长度对不上`);
    if (crc32(data) >>> 0 !== sum) throw new Error(`${name} 校验不通过`);

    out.push({ name, data });
  }
  return out;
}

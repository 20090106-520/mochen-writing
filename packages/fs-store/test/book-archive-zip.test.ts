/**
 * 整本备份 ZIP 容器（2026-12-02）。
 *
 * 关键不是「字节看起来对」，而是「写出去能读回来、别人能解开」：
 * 中文目录名带 UTF-8 标志位、内容按字节原样往返、坏文件当场拒绝。
 */
import { describe, expect, it } from "vitest";
import { buildArchiveZip, readArchiveZip } from "../src/zip-archive.js";

const encoder = new TextEncoder();

describe("整本备份 ZIP 往返", () => {
  it("中文路径与内容原样往返", () => {
    const zip = buildArchiveZip([
      { name: "book.json", data: encoder.encode('{"title":"海雾手记"}') },
      { name: "chapters/第一章.md", data: encoder.encode("正文一") },
      { name: ".mochen/data/story-bible.json", data: encoder.encode("[]") }
    ]);
    const back = readArchiveZip(zip);
    expect(back.map((entry) => entry.name)).toEqual([
      "book.json",
      "chapters/第一章.md",
      ".mochen/data/story-bible.json"
    ]);
    expect(new TextDecoder().decode(back[1]!.data)).toBe("正文一");
  });

  it("文件名置了 UTF-8 标志位（bit 11）：别的解压工具不按 GBK 猜", () => {
    const zip = buildArchiveZip([{ name: "章节/第一篇.md", data: encoder.encode("x") }]);
    // 没有注释时 EOCD 就是最后 22 字节；中央目录偏移在 +16。
    const centralOffset = zip.readUInt32LE(zip.length - 22 + 16);
    // 中央目录第一条的通用标志位在 +8。
    expect(zip.readUInt16LE(centralOffset + 8) & 0x0800).toBe(0x0800);
  });

  it("不是 zip 的字节当场拒绝，不返回半份清单", () => {
    expect(() => readArchiveZip(encoder.encode("这不是 zip"))).toThrow(/zip/);
  });

  it("内容被改动后校验不过", () => {
    const zip = buildArchiveZip([{ name: "a.md", data: encoder.encode("原始") }]);
    // 找本地文件头（0x04034b50）之后跳过 30 + 文件名长度，改一个字节。
    const nameLen = zip.readUInt16LE(26);
    const dataStart = 30 + nameLen;
    zip[dataStart] = zip[dataStart]! ^ 0xff;
    expect(() => readArchiveZip(zip)).toThrow(/校验|解压/);
  });
});

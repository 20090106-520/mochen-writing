/// <reference types="node" />
import { describe, expect, it } from "vitest";
import {
  buildPitchPptx,
  buildPitchSlides,
  buildStoredZip,
  crc32,
  type PitchInput
} from "./pptx-export";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** 只认我们自己写的 stored ZIP：按本地文件头逐条读出名字与内容（测试用，不引 Node 依赖）。 */
function readStoredZip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const start = offset + 30 + nameLen + extraLen;
    out.set(name, decoder.decode(bytes.subarray(start, start + compSize)));
    offset = start + compSize;
  }
  return out;
}

const baseInput: PitchInput = {
  bookTitle: "雨夜来客",
  project: {
    genre: "悬疑",
    platform: "起点",
    length: "80 万字",
    cadence: "日更",
    taboos: "无",
    pitch: "一个记不住脸的证人"
  },
  digestSummary: "记者追查一场旧案。",
  characters: [
    { title: "林晚", summary: "记者，怕黑却总在夜里出门" },
    { title: "沈彻", summary: "" }
  ],
  volumes: [{ title: "第一卷 雨夜", chapters: ["第一章 来客", "第二章 旧钥匙"] }],
  chapterTitles: ["第一章 来客", "第二章 旧钥匙"],
  chapterCount: 2,
  charCount: 12345,
  date: "2026-12-15"
};

describe("改编提案 · 页面", () => {
  it("按封面 → 梗概 → 立项 → 人物 → 分卷 → 数据的顺序出页", () => {
    const slides = buildPitchSlides(baseInput);
    expect(slides.map((slide) => slide.title)).toEqual([
      "雨夜来客",
      "故事梗概",
      "立项速记",
      "主要人物",
      "分卷脉络 · 第一卷 雨夜",
      "作品数据"
    ]);
    expect(slides[0]?.cover).toBe(true);
    expect(slides[0]?.bullets.join(" ")).toContain("题材：悬疑");
    expect(slides[1]?.bullets.join(" ")).toContain("一个记不住脸的证人");
    expect(slides[3]?.bullets).toEqual(["林晚：记者，怕黑却总在夜里出门", "沈彻"]);
    expect(slides[5]?.bullets).toContain("总字数：12,345 字");
  });

  it("缺项不摆空页：没立项不建立项页，没卷纲用章节脉络，长列表截断并说明总数", () => {
    const slides = buildPitchSlides({
      ...baseInput,
      project: undefined,
      digestSummary: "",
      characters: [],
      volumes: [],
      chapterTitles: Array.from({ length: 10 }, (_, i) => `第${i + 1}章`),
      chapterCount: 10
    });
    expect(slides.map((slide) => slide.title)).toEqual(["雨夜来客", "章节脉络", "作品数据"]);
    expect(slides[1]?.bullets).toHaveLength(9);
    expect(slides[1]?.bullets.at(-1)).toBe("……等共 10 章");
    expect(slides[0]?.title).toBe("雨夜来客");
  });
});

describe("PPTX 字节", () => {
  it("CRC32 与标准测试向量一致", () => {
    expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);
  });

  it("stored ZIP 能逐条读回名字与内容", () => {
    const zip = buildStoredZip([
      { name: "a.txt", data: encoder.encode("hello") },
      { name: "b/c.xml", data: encoder.encode("<x/>") }
    ]);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    const entries = readStoredZip(zip);
    expect(entries.get("a.txt")).toBe("hello");
    expect(entries.get("b/c.xml")).toBe("<x/>");
  });

  it("生成的 PPTX 是完整包：内容类型、关系、母版/主题与每页 slide 都在", () => {
    const result = buildPitchPptx(baseInput);
    expect(result.filename).toBe("雨夜来客-改编提案.pptx");
    expect(result.slideCount).toBe(6);
    const entries = readStoredZip(result.bytes);
    expect(entries.get("[Content_Types].xml")).toContain("/ppt/slides/slide6.xml");
    expect(entries.get("ppt/presentation.xml")).toContain('r:id="rId7"');
    expect(entries.get("ppt/_rels/presentation.xml.rels")).toContain("slides/slide6.xml");
    expect(entries.get("ppt/slideMasters/slideMaster1.xml")).toContain("sldLayoutId");
    expect(entries.get("ppt/theme/theme1.xml")).toContain("Microsoft YaHei");
    expect(entries.get("ppt/slides/slide1.xml")).toContain("雨夜来客");
    expect(entries.get("ppt/slides/slide4.xml")).toContain("林晚");
    expect(entries.get("ppt/slides/_rels/slide6.xml.rels")).toContain("slideLayout1.xml");
  });

  it("XML 特殊字符转义，标题里的斜杠等不进文件名", () => {
    const result = buildPitchPptx({
      ...baseInput,
      bookTitle: 'A&B <卷一>/提案?"',
      characters: [{ title: "A & B", summary: "<危险>" }]
    });
    const entries = readStoredZip(result.bytes);
    const slide4 = entries.get("ppt/slides/slide4.xml") ?? "";
    expect(slide4).toContain("A &amp; B：&lt;危险&gt;");
    expect(result.filename).not.toMatch(/[\\/:*?"<>|]/);
    expect(result.filename.endsWith("-改编提案.pptx")).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  MATERIAL_UPLOAD_FALLBACK_TITLE,
  MATERIAL_UPLOAD_TITLE_MAX,
  docxXmlToText,
  extOf,
  materialUploadKindOf,
  materialUploadTitle,
  materialUploadTitleVariant,
  planMaterialUploadPaths,
  stemOf
} from "../src/material-upload.js";

/** 上传到素材库的判定层（2026-12-13）：扩展名归类、标题收口、撞名规划、docx 抽文本。 */

describe("扩展名归类", () => {
  it("txt / md / docx 各自认得，大小写与路径前缀都不影响", () => {
    expect(materialUploadKindOf("资料.TXT")).toBe("text");
    expect(materialUploadKindOf("C:\\资料\\设定.md")).toBe("text");
    expect(materialUploadKindOf("旧稿.docx")).toBe("docx");
  });

  it("PDF / 图片 / 无扩展名一律归附件（null）——不假装能解析", () => {
    expect(materialUploadKindOf("参考.pdf")).toBeNull();
    expect(materialUploadKindOf("封面.png")).toBeNull();
    expect(materialUploadKindOf("README")).toBeNull();
    // 点开头但不是扩展名的（`.gitignore`）也不能当成扩展名。
    expect(extOf(".gitignore")).toBe("");
  });
});

describe("标题收口", () => {
  it("文件名里的非法字符被换掉，扩展名不进标题", () => {
    expect(stemOf("第一章:风起.txt")).toBe("第一章:风起");
    expect(materialUploadTitle(stemOf("第一章:风起.txt"))).toBe("第一章-风起");
  });

  it("超长标题截到上限；全空白退回兜底名（绝不让写盘那一步报错）", () => {
    const long = "很".repeat(MATERIAL_UPLOAD_TITLE_MAX + 30);
    expect(Array.from(materialUploadTitle(long)).length).toBe(MATERIAL_UPLOAD_TITLE_MAX + 1);
    expect(materialUploadTitle("   ")).toBe(MATERIAL_UPLOAD_FALLBACK_TITLE);
    // Windows 保留名落不了盘：宁可换兜底名，也不给一句「改好标题再导」的死路。
    expect(materialUploadTitle("CON")).toBe(MATERIAL_UPLOAD_FALLBACK_TITLE);
  });

  it("撞名改名加序号，且序号算进长度上限", () => {
    expect(materialUploadTitleVariant("参考", 1)).toBe("参考（2）");
    expect(materialUploadTitleVariant("参考", 2)).toBe("参考（3）");
    const long = "很".repeat(MATERIAL_UPLOAD_TITLE_MAX);
    expect(Array.from(materialUploadTitleVariant(long, 1)).length).toBeLessThanOrEqual(
      MATERIAL_UPLOAD_TITLE_MAX
    );
  });
});

describe("planMaterialUploadPaths", () => {
  it("盘上已占的名字自动加序号，批内重名也各自错开", () => {
    const planned = planMaterialUploadPaths(
      ["参考.txt", "参考.md", "别的.docx"],
      new Set(["materials/参考.md"])
    );
    expect(planned.map((one) => one.relPath)).toEqual([
      "materials/参考（2）.md",
      "materials/参考（3）.md",
      "materials/别的.md"
    ]);
  });

  it("没有撞名时就是标题本身", () => {
    expect(planMaterialUploadPaths(["潮汐表.txt"], new Set())).toEqual([
      { title: "潮汐表", relPath: "materials/潮汐表.md" }
    ]);
  });
});

describe("docxXmlToText", () => {
  it("段落成行、制表与换行各留一位、标签全剥、实体解开", () => {
    const xml =
      "<w:document><w:body><w:p><w:r><w:t>第一段</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>第二段</w:t><w:tab/><w:t>A&amp;B</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>第三段</w:t></w:r></w:p></w:body></w:document>";
    expect(docxXmlToText(xml)).toBe("第一段\n第二段\tA&B\n第三段");
  });

  it("连着的空段落压成一行空行；首尾空白不留在正文里", () => {
    const xml = "<w:p><w:t>甲</w:t></w:p><w:p/><w:p/><w:p/><w:p><w:t>乙</w:t></w:p>";
    expect(docxXmlToText(xml)).toBe("甲\n\n乙");
  });

  it("数值实体也认（&#20320; / &#x4F60; 都是「你」）", () => {
    expect(docxXmlToText("<w:p><w:t>&#20320;&#x4F60;</w:t></w:p>")).toBe("你你");
  });
});

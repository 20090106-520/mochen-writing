/**
 * 改编提案 PPTX 导出（2026-12-15）。
 *
 * 对应 stardustlc666/dsh-ppt 的「大纲 / Word → PPTX → 改编提案 / 平台申报」。
 * 不引第三方库：按 Open XML 写一份最小演示文稿（封面 + 梗概 + 立项 + 人物 + 分卷 + 数据），
 * 再用不压缩（stored）ZIP 打成一个包——PowerPoint / WPS / Keynote 都能打开。
 * 纯字符串 + 内存数组，不碰 Node 模块（渲染层直接调，白屏回归线不破）。
 */

/* ────────────────────────── ZIP（stored） ────────────────────────── */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(out: number[], value: number): void {
  out.push(value & 0xff, (value >>> 8) & 0xff);
}

function u32(out: number[], value: number): void {
  out.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

/** 不压缩 ZIP（method 0）：零依赖、字节稳定；PPTX 都是文本 XML，体积可接受。 */
export function buildStoredZip(entries: readonly ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const out: number[] = [];
  const central: number[] = [];
  const offsetOf: number[] = [];
  for (const entry of entries) {
    offsetOf.push(out.length);
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    u32(out, 0x04034b50);
    u16(out, 20);
    u16(out, 0x0800);
    u16(out, 0);
    u16(out, 0);
    u16(out, 0);
    u32(out, crc);
    u32(out, entry.data.length);
    u32(out, entry.data.length);
    u16(out, name.length);
    u16(out, 0);
    out.push(...name);
    out.push(...entry.data);
  }
  const centralStart = out.length;
  entries.forEach((entry, index) => {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    central.push(...[]);
    u32(central, 0x02014b50);
    u16(central, 20);
    u16(central, 20);
    u16(central, 0x0800);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u32(central, crc);
    u32(central, entry.data.length);
    u32(central, entry.data.length);
    u16(central, name.length);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u32(central, 0);
    u32(central, offsetOf[index]!);
    central.push(...name);
  });
  out.push(...central);
  u32(out, 0x06054b50);
  u16(out, 0);
  u16(out, 0);
  u16(out, entries.length);
  u16(out, entries.length);
  u32(out, central.length);
  u32(out, centralStart);
  u16(out, 0);
  return new Uint8Array(out);
}

/* ────────────────────────── 提案内容 ────────────────────────── */

export interface PitchCharacter {
  title: string;
  summary: string;
}

export interface PitchVolume {
  title: string;
  chapters: readonly string[];
}

export interface PitchInput {
  bookTitle: string;
  project?:
    | {
        genre?: string;
        platform?: string;
        length?: string;
        cadence?: string;
        taboos?: string;
        pitch?: string;
      }
    | undefined;
  digestSummary?: string | undefined;
  characters: readonly PitchCharacter[];
  volumes: readonly PitchVolume[];
  chapterTitles: readonly string[];
  chapterCount: number;
  charCount: number;
  date: string;
}

export interface PitchSlide {
  title: string;
  bullets: readonly string[];
  /** 封面页：标题居中放大、不摆项目符号。 */
  cover?: boolean;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`;
}

function projectBullets(project: PitchInput["project"]): string[] {
  if (project === undefined) return [];
  const labels: [keyof NonNullable<PitchInput["project"]>, string][] = [
    ["genre", "题材 / 频道"],
    ["platform", "目标平台"],
    ["length", "预计篇幅"],
    ["cadence", "更新节奏"],
    ["taboos", "雷点 / 禁忌"],
    ["pitch", "一句话卖点"]
  ];
  return labels.flatMap(([key, label]) => {
    const value = project[key];
    return value === undefined || value.trim() === "" ? [] : [`${label}：${clip(value, 80)}`];
  });
}

export function buildPitchSlides(input: PitchInput): PitchSlide[] {
  const title = input.bookTitle.trim() === "" ? "未命名作品" : input.bookTitle.trim();
  const slides: PitchSlide[] = [];

  const coverLine = [
    input.project?.genre === undefined || input.project.genre.trim() === ""
      ? ""
      : `题材：${clip(input.project.genre, 40)}`,
    input.project?.platform === undefined || input.project.platform.trim() === ""
      ? ""
      : `平台：${clip(input.project.platform, 40)}`,
    `改编提案 · ${input.date}`
  ].filter((line) => line !== "");
  slides.push({ title, bullets: coverLine, cover: true });

  const pitch = input.project?.pitch?.trim() ?? "";
  const summary = input.digestSummary?.trim() ?? "";
  if (pitch !== "" || summary !== "") {
    slides.push({
      title: "故事梗概",
      bullets: [
        ...(pitch === "" ? [] : [`一句话卖点：${clip(pitch, 100)}`]),
        ...(summary === "" ? [] : [clip(summary, 220)])
      ]
    });
  }

  const project = projectBullets(input.project);
  if (project.length > 0) slides.push({ title: "立项速记", bullets: project });

  if (input.characters.length > 0) {
    slides.push({
      title: "主要人物",
      bullets: input.characters
        .slice(0, 6)
        .map((person) =>
          person.summary.trim() === ""
            ? person.title
            : `${person.title}：${clip(person.summary, 80)}`
        )
    });
  }

  if (input.volumes.length > 0) {
    for (const volume of input.volumes.slice(0, 4)) {
      const chapters = volume.chapters.slice(0, 6).map((chapter) => clip(chapter, 60));
      if (volume.chapters.length > 6) chapters.push(`……等共 ${volume.chapters.length} 章`);
      slides.push({
        title: `分卷脉络 · ${clip(volume.title, 40)}`,
        bullets: chapters.length === 0 ? ["（这一卷还没有列章）"] : chapters
      });
    }
  } else if (input.chapterTitles.length > 0) {
    const chapters = input.chapterTitles.slice(0, 8).map((chapter) => clip(chapter, 60));
    if (input.chapterTitles.length > 8) chapters.push(`……等共 ${input.chapterTitles.length} 章`);
    slides.push({ title: "章节脉络", bullets: chapters });
  }

  slides.push({
    title: "作品数据",
    bullets: [
      `章节：${input.chapterCount} 章`,
      `总字数：${input.charCount.toLocaleString("zh-CN")} 字`,
      `主要人物：${input.characters.length} 位`,
      `卷纲：${input.volumes.length} 卷`,
      `资料截止：${input.date}`
    ]
  });
  return slides;
}

/* ────────────────────────── PPTX（Open XML） ────────────────────────── */

const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const EMPTY_GROUP =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>' +
  '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

function runXml(text: string, size: number, color: string, bold: boolean): string {
  const attrs = `lang="zh-CN" sz="${size}"${bold ? ' b="1"' : ""} dirty="0"`;
  return (
    `<a:r><a:rPr ${attrs}><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>` +
    `<a:latin typeface="Microsoft YaHei"/><a:ea typeface="Microsoft YaHei"/></a:rPr>` +
    `<a:t>${escapeXml(text)}</a:t></a:r>`
  );
}

function paragraphXml(
  text: string,
  size: number,
  color: string,
  bullet: boolean,
  bold = false
): string {
  const pPr = bullet ? '<a:pPr marL="285750" indent="-285750"><a:buChar char="•"/></a:pPr>' : "";
  const run = text === "" ? "<a:endParaRPr/>" : runXml(text, size, color, bold);
  return `<a:p>${pPr}${run}</a:p>`;
}

function titleShapeXml(text: string, cover: boolean): string {
  const y = cover ? 2000000 : 620000;
  const h = cover ? 1500000 : 1000000;
  const size = cover ? 4000 : 3200;
  const align = cover ? "ctr" : "l";
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="838200" y="${y}"/><a:ext cx="10515600" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${cover ? "b" : "t"}"/>` +
    `<a:lstStyle/><a:p><a:pPr algn="${align}"/>${runXml(text, size, cover ? "1F2430" : "D97757", true)}</a:p>` +
    `</p:txBody></p:sp>`
  );
}

function bodyShapeXml(lines: readonly string[], cover: boolean): string {
  const y = cover ? 3700000 : 1800000;
  const h = cover ? 2000000 : 4300000;
  const size = cover ? 2000 : 1800;
  const paragraphs =
    lines.length === 0
      ? paragraphXml("", size, "3B3B3B", false)
      : lines
          .slice(0, 8)
          .map((line) =>
            cover
              ? `<a:p><a:pPr algn="ctr"/>${runXml(line, size, "555555", false)}</a:p>`
              : paragraphXml(line, size, "333333", true)
          )
          .join("");
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="838200" y="${y}"/><a:ext cx="10515600" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"/>` +
    `<a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
  );
}

function slideXml(slide: PitchSlide): string {
  const cover = slide.cover === true;
  const bg = cover ? "F7F3EA" : "FFFFFF";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree>${EMPTY_GROUP}` +
    titleShapeXml(slide.title, cover) +
    bodyShapeXml(slide.bullets, cover) +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
}

function themeXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="${NS_A}" name="Mochen"><a:themeElements><a:clrScheme name="Mochen"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2430"/></a:dk2><a:lt2><a:srgbClr val="F7F3EA"/></a:lt2><a:accent1><a:srgbClr val="D97757"/></a:accent1><a:accent2><a:srgbClr val="3B82F6"/></a:accent2><a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="8B5CF6"/></a:accent4><a:accent5><a:srgbClr val="EC4899"/></a:accent5><a:accent6><a:srgbClr val="F59E0B"/></a:accent6><a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme><a:fontScheme name="Mochen"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Mochen"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

function contentTypesXml(slideCount: number): string {
  const slides = Array.from(
    { length: slideCount },
    (_, i) =>
      `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
  ).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
    `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
    `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
    `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
    `<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>` +
    `<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
    slides +
    `</Types>`
  );
}

function presentationXml(slideCount: number): string {
  const ids = Array.from(
    { length: slideCount },
    (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`
  ).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:presentation xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">` +
    `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst>${ids}</p:sldIdLst>` +
    `<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/>` +
    `</p:presentation>`
  );
}

function presentationRelsXml(slideCount: number): string {
  const slides = Array.from(
    { length: slideCount },
    (_, i) =>
      `<Relationship Id="rId${i + 2}" Type="${NS_REL}/slide" Target="slides/slide${i + 1}.xml"/>`
  ).join("");
  const tail = slideCount + 2;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>` +
    slides +
    `<Relationship Id="rId${tail}" Type="${NS_REL}/presProps" Target="presProps.xml"/>` +
    `<Relationship Id="rId${tail + 1}" Type="${NS_REL}/viewProps" Target="viewProps.xml"/>` +
    `<Relationship Id="rId${tail + 2}" Type="${NS_REL}/theme" Target="theme/theme1.xml"/>` +
    `</Relationships>`
  );
}

function slideMasterXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:sldMaster xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">` +
    `<p:cSld><p:spTree>${EMPTY_GROUP}</p:spTree></p:cSld>` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
    `</p:sldMaster>`
  );
}

function slideLayoutXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:sldLayout xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" type="blank" preserve="1">` +
    `<p:cSld name="Blank"><p:spTree>${EMPTY_GROUP}</p:spTree></p:cSld>` +
    `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>` +
    `</p:sldLayout>`
  );
}

function relsXml(items: readonly { id: string; type: string; target: string }[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    items
      .map((item) => `<Relationship Id="${item.id}" Type="${item.type}" Target="${item.target}"/>`)
      .join("") +
    `</Relationships>`
  );
}

export interface PitchPptxResult {
  bytes: Uint8Array;
  filename: string;
  slideCount: number;
  slides: PitchSlide[];
}

export function buildPitchPptx(input: PitchInput): PitchPptxResult {
  const slides = buildPitchSlides(input);
  const encoder = new TextEncoder();
  const text = (name: string, xml: string): ZipEntryInput => ({
    name,
    data: encoder.encode(xml)
  });
  const entries: ZipEntryInput[] = [
    text("[Content_Types].xml", contentTypesXml(slides.length)),
    text(
      "_rels/.rels",
      relsXml([
        { id: "rId1", type: `${NS_REL}/officeDocument`, target: "ppt/presentation.xml" },
        {
          id: "rId2",
          type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
          target: "docProps/core.xml"
        },
        { id: "rId3", type: `${NS_REL}/extended-properties`, target: "docProps/app.xml" }
      ])
    ),
    text(
      "docProps/core.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
        `<dc:title>${escapeXml(input.bookTitle)} 改编提案</dc:title><dc:creator>墨宸 AI</dc:creator>` +
        `<cp:lastModifiedBy>墨宸 AI</cp:lastModifiedBy></cp:coreProperties>`
    ),
    text(
      "docProps/app.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
        `<Application>墨宸 AI</Application><Slides>${slides.length}</Slides></Properties>`
    ),
    text("ppt/presentation.xml", presentationXml(slides.length)),
    text("ppt/_rels/presentation.xml.rels", presentationRelsXml(slides.length)),
    text(
      "ppt/presProps.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"/>`
    ),
    text(
      "ppt/viewProps.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:gridSpacing cx="72008" cy="72008"/></p:viewPr>`
    ),
    text("ppt/theme/theme1.xml", themeXml()),
    text("ppt/slideMasters/slideMaster1.xml", slideMasterXml()),
    text(
      "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      relsXml([
        { id: "rId1", type: `${NS_REL}/slideLayout`, target: "../slideLayouts/slideLayout1.xml" },
        { id: "rId2", type: `${NS_REL}/theme`, target: "../theme/theme1.xml" }
      ])
    ),
    text("ppt/slideLayouts/slideLayout1.xml", slideLayoutXml()),
    text(
      "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      relsXml([
        { id: "rId1", type: `${NS_REL}/slideMaster`, target: "../slideMasters/slideMaster1.xml" }
      ])
    )
  ];
  slides.forEach((slide, index) => {
    const n = index + 1;
    entries.push(text(`ppt/slides/slide${n}.xml`, slideXml(slide)));
    entries.push(
      text(
        `ppt/slides/_rels/slide${n}.xml.rels`,
        relsXml([
          { id: "rId1", type: `${NS_REL}/slideLayout`, target: "../slideLayouts/slideLayout1.xml" }
        ])
      )
    );
  });
  const safeTitle =
    input.bookTitle
      .replace(/[\\/:*?"<>|]/g, "-")
      .trim()
      .slice(0, 40) || "未命名作品";
  return {
    bytes: buildStoredZip(entries),
    filename: `${safeTitle}-改编提案.pptx`,
    slideCount: slides.length,
    slides
  };
}

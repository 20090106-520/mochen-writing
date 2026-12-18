import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APPEARANCE_UI_FONT_STACKS } from "@mochen/contracts";

/** 仓库里 UI 字体栈的三处真身。字体精致化（2026-11-10）之后它们必须逐字一致：
 *  漂了的首帧兜底（styles.css :root）会让主题就绪前闪一次字体。
 *  2026-12-16 起首位换成内置 MiSans（styles/mi-sans.css），Inter 退居其后当回退；
 *  2026-12-17 用户选定 deepwrite 原版：Inter 回到首位，中文按系统族落 PingFang / 雅黑。 */
const RENDERER_SRC = path.resolve(__dirname, "..");
const stylesCss = readFileSync(path.join(RENDERER_SRC, "styles.css"), "utf8");
const fontsCss = readFileSync(path.join(RENDERER_SRC, "styles/fonts.css"), "utf8");
const miSansCss = readFileSync(path.join(RENDERER_SRC, "styles/mi-sans.css"), "utf8");
const MI_SANS_DIR = path.join(RENDERER_SRC, "assets/fonts/misans");

/** 把一条栈压成可比较的形状：去空白、引号统一成双引号。 */
const normalize = (stack: string): string => stack.replace(/\s+/g, "").replace(/'/g, '"');

describe("UI 字体栈 · 三处真身同步", () => {
  it("contracts 的 system 栈以 Inter 打头（deepwrite 原版），中文按系统族落雅黑", () => {
    expect(APPEARANCE_UI_FONT_STACKS.system.startsWith("Inter,")).toBe(true);
    // 默认栈不再引用 MiSans（资源仍随包保留，但字号观感回到 Inter 原版）。
    expect(APPEARANCE_UI_FONT_STACKS.system).not.toContain("MiSans");
    // Windows 中文回退到微软雅黑，macOS 排在它前面的 PingFang 仍保留。
    expect(APPEARANCE_UI_FONT_STACKS.system).toContain('"PingFang SC"');
    expect(APPEARANCE_UI_FONT_STACKS.system).toContain('"Microsoft YaHei"');
    expect(APPEARANCE_UI_FONT_STACKS.system.indexOf('"PingFang SC"')).toBeLessThan(
      APPEARANCE_UI_FONT_STACKS.system.indexOf('"Microsoft YaHei"')
    );
  });

  it("styles.css 的 --ui-font 首帧兜底与 contracts 逐字一致", () => {
    const declared = stylesCss.match(/--ui-font:\s*([^;]+);/);
    const declaredStack = declared?.[1];
    expect(declaredStack, "styles.css 里必须还有 --ui-font 这一条").toBeTypeOf("string");
    expect(normalize(declaredStack as string)).toBe(normalize(APPEARANCE_UI_FONT_STACKS.system));
  });

  it("styles.css :root 的 font-family 兜底链与 contracts 同步（':root 括号里的那份'）", () => {
    // :root 里 font-family: var(--ui-font, <兜底链>) —— 把兜底链抠出来比。
    const block = stylesCss.match(/:root\s*\{[\s\S]*?\n\}/)![0];
    const fallback = block.match(/font-family:\s*var\(\s*--ui-font,\s*([\s\S]*?)\)/);
    const chainMatch = fallback?.[1];
    expect(chainMatch, ":root 的 font-family 兜底链必须存在").toBeTypeOf("string");
    const chain = (chainMatch as string).replace(/[\r\n]+/g, " ");
    expect(normalize(chain)).toBe(normalize(APPEARANCE_UI_FONT_STACKS.system));
  });

  it("Inter 可变字体已打包且声明覆盖 100–900 全字重", () => {
    expect(fontsCss).toContain("InterVariable.woff2");
    expect(fontsCss).toMatch(/font-weight:\s*100\s+900/);
    // 字体文件本体在资产目录里——声明写了、文件丢了，打包后就是静默回落。
    expect(() =>
      readFileSync(path.join(RENDERER_SRC, "assets/fonts/InterVariable.woff2"))
    ).not.toThrow();
  });
});

describe("MiSans 字体资源（2026-12-16 内置；2026-12-17 起退出默认栈）", () => {
  const faces = miSansCss.match(/@font-face\{[^}]*\}/g) ?? [];

  it("styles.css 在 fonts.css 之后引入 mi-sans.css", () => {
    expect(stylesCss).toContain('@import "./styles/mi-sans.css";');
    expect(stylesCss.indexOf("./styles/mi-sans.css")).toBeGreaterThan(
      stylesCss.indexOf("./styles/fonts.css")
    );
  });

  it("每条 @font-face 都是 MiSans、可变字重 100–900、指向真实存在的切片文件", () => {
    expect(faces.length).toBeGreaterThan(10);
    const referenced = new Set<string>();
    for (const face of faces) {
      expect(face).toContain('font-family:"MiSans"');
      expect(face).toMatch(/font-weight:\s*100\s+900/);
      const file = face.match(/url\("\.\.\/assets\/fonts\/misans\/([^"]+)"\)/)?.[1];
      expect(file, `缺切片路径：${face.slice(0, 80)}`).toBeTypeOf("string");
      expect(existsSync(path.join(MI_SANS_DIR, file as string)), `${file} 不存在`).toBe(true);
      referenced.add(file as string);
    }
    // 声明数与目录里的切片数一一对应：多出来的文件是死资产，少了就是打包后静默缺字。
    const onDisk = readdirSync(MI_SANS_DIR).filter((name) => name.endsWith(".woff2"));
    expect(referenced.size).toBe(faces.length);
    expect(new Set(onDisk)).toEqual(referenced);
  });

  it("许可原文随字体一起带着（MiSans 协议要求保留版权声明与协议）", () => {
    expect(existsSync(path.join(MI_SANS_DIR, "LICENSE-MiSans.txt"))).toBe(true);
    expect(existsSync(path.join(MI_SANS_DIR, "LICENSE-MiSans.pdf"))).toBe(true);
  });
});

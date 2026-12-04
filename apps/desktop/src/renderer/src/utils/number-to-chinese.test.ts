import { describe, expect, it } from "vitest";
import { applyNumberToChinese } from "./number-to-chinese";

describe("applyNumberToChinese · 有选区只改选区", () => {
  it("选中一章编号：只转选区里的数字，选区外的数字原样留着", () => {
    const value = "第123章与第34章";
    // 选中 [1,4) 的 "123"：转成「一百二十三」后选区跟着变长。
    const next = applyNumberToChinese({ value, start: 1, end: 4 });
    expect(next.changed).toBe(true);
    expect(next.count).toBe(1);
    expect(next.value).toBe("第一百二十三章与第34章");
    expect(next.value.slice(next.start, next.end)).toBe("一百二十三");
  });

  it("选中一句里的多个数字：逐处转换，处数如实报", () => {
    const value = "第12章与第34章";
    const next = applyNumberToChinese({ value, start: 0, end: value.length });
    expect(next.value).toBe("第十二章与第三十四章");
    expect(next.count).toBe(2);
  });
});

describe("applyNumberToChinese · 空选区整篇、跳过 frontmatter", () => {
  const value = "---\ntitle: 第2章\n---\n第12章，共1234人。";

  it("frontmatter 的 title 原样保留，只转正文", () => {
    const next = applyNumberToChinese({ value, start: 0, end: 0 });
    expect(next.changed).toBe(true);
    expect(next.count).toBe(2);
    expect(next.value.startsWith("---\ntitle: 第2章\n---\n")).toBe(true);
    expect(next.value.split("---\n")[2]).toBe("第十二章，共一千二百三十四人。");
  });

  it("光标在 frontmatter 里时不被正文的增量带偏", () => {
    const next = applyNumberToChinese({ value, start: 8, end: 8 });
    expect(next.start).toBe(8);
    expect(next.end).toBe(8);
  });

  it("光标在正文末尾：按前面新增的字数后移", () => {
    const next = applyNumberToChinese({ value, start: value.length, end: value.length });
    // 正文 12 个码元 → 15 个码元，增量 3。
    expect(next.start).toBe(value.length + 3);
    expect(next.end).toBe(value.length + 3);
  });

  it("光标只被**它前面**的转换推着走，不被后面的字带偏", () => {
    const text = "123 与 45";
    // 光标停在「与」前面（下标 4）：只有前面的「123」变成「一百二十三」(+2)。
    const middle = applyNumberToChinese({ value: text, start: 4, end: 4 });
    expect(middle.value).toBe("一百二十三 与 四十五");
    expect(middle.start).toBe(6);
    // 光标在最前面：一个字都没被推到，留在 0。
    const head = applyNumberToChinese({ value: text, start: 0, end: 0 });
    expect(head.start).toBe(0);
  });

  it("光标戳在一个数字中间：跟到改写后那一串的末尾", () => {
    const next = applyNumberToChinese({ value: "1234人", start: 2, end: 2 });
    expect(next.value).toBe("一千二百三十四人");
    expect(next.value.slice(0, next.start)).toBe("一千二百三十四");
  });
});

describe("applyNumberToChinese · 读数口径", () => {
  it("小数与千分位按一个数读，而不是拆成几段", () => {
    const next = applyNumberToChinese({
      value: "圆周率 3.14，共 1,234 人。",
      start: 0,
      end: 0
    });
    expect(next.value).toBe("圆周率 三点一四，共 一千二百三十四 人。");
    expect(next.count).toBe(2);
  });

  it("四位数紧跟「年」按年份逐位读；带空格的仍按基数读", () => {
    const next = applyNumberToChinese({ value: "2024年与 1200 年", start: 0, end: 0 });
    expect(next.value).toBe("二零二四年与 一千二百 年");
    expect(next.count).toBe(2);
  });

  it("「%」不是技术记号：12% 照常转成十二%", () => {
    const next = applyNumberToChinese({ value: "只用了 12% 的力气", start: 0, end: 0 });
    expect(next.value).toBe("只用了 十二% 的力气");
  });
});

describe("applyNumberToChinese · 不该碰的数字", () => {
  it("URL / 版本 / 日期 / 时间 / 前导零 / 代码 / 链接目标一律原样留着", () => {
    const value = "https://a.com/12 2024-12-02 12:30 v1.2.3 007 `34` [第12章](chapters/12.md)";
    const next = applyNumberToChinese({ value, start: 0, end: 0 });
    // 只有链接文字里的「12」是正文，其余都在技术记号里。
    expect(next.value).toBe(
      "https://a.com/12 2024-12-02 12:30 v1.2.3 007 `34` [第十二章](chapters/12.md)"
    );
    expect(next.count).toBe(1);
  });

  it("整篇没有可转的数字：不产生撤销点，value 逐字相同", () => {
    const value = "iPhone13 与 v1.2，还有 007。";
    const next = applyNumberToChinese({ value, start: 0, end: 0 });
    expect(next.changed).toBe(false);
    expect(next.count).toBe(0);
    expect(next.value).toBe(value);
  });
});

describe("applyNumberToChinese · 代理对边界", () => {
  it("光标落在表情中间：先吸附到完整码点，再算新下标", () => {
    const value = "😀12";
    // 下标 1 是 😀 的第二个码元（低代理），必须被吸附回 0。
    const next = applyNumberToChinese({ value, start: 1, end: 1 });
    expect(next.value).toBe("😀十二");
    expect(next.start).toBe(0);
    expect(next.end).toBe(0);
  });
});

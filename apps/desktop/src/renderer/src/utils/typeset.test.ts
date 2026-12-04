import { describe, expect, it } from "vitest";
import { applyTypeset, bodyStartOf } from "./typeset";

describe("applyTypeset · 有选区只改选区", () => {
  it("选区跨过中英边界：只在选区内部补空格，选区外的正文一字不动", () => {
    const value = "雾从iPhone13涌来";
    // 选中「从iPhone」七个码元：中英边界在选区内。
    const next = applyTypeset({ value, start: 1, end: 8 });
    expect(next.changed).toBe(true);
    expect(next.value).toBe("雾从 iPhone13涌来");
    // 光标选中改写后的那一段，长度跟着增加。
    expect(next.start).toBe(1);
    expect(next.end).toBe(9);
    expect(next.value.slice(next.start, next.end)).toBe("从 iPhone");
  });

  it("选区落在纯英文/数字里：pangu 不动字母与数字之间的间距，结果 unchanged", () => {
    const value = "雾从iPhone13涌来";
    const next = applyTypeset({ value, start: 2, end: 10 });
    expect(next.changed).toBe(false);
    expect(next.value).toBe(value);
    expect(next.start).toBe(2);
    expect(next.end).toBe(10);
  });
});

describe("applyTypeset · 空选区整篇、跳过 frontmatter", () => {
  const value = "---\ntitle: 第2章\n---\n雾从iPhone13涌来";

  it("frontmatter 的 title 原样保留，只整理正文", () => {
    const next = applyTypeset({ value, start: 0, end: 0 });
    expect(next.changed).toBe(true);
    expect(next.value.startsWith("---\ntitle: 第2章\n---\n")).toBe(true);
    expect(next.value.split("---\n")[2]).toBe("雾从 iPhone13 涌来");
  });

  it("光标停在 frontmatter 里时不会被正文的增量带偏", () => {
    const next = applyTypeset({ value, start: 8, end: 8 });
    expect(next.start).toBe(8);
    expect(next.end).toBe(8);
  });

  it("bodyStartOf：没有围栏回 0；有闭栏回闭栏之后的第一个字符", () => {
    expect(bodyStartOf("雾从iPhone13涌来")).toBe(0);
    expect(bodyStartOf(value)).toBe("---\ntitle: 第2章\n---\n".length);
    // 有开栏没闭栏：与 splitFrontmatter 一样按正文算，不动元数据。
    expect(bodyStartOf("---\ntitle: 第2章\n雾从")).toBe(0);
  });
});

describe("applyTypeset · 幂等", () => {
  it("已经是标准中英混排：不改字、不产生新的撤销点", () => {
    const value = "雾从 iPhone 涌来";
    const next = applyTypeset({ value, start: 0, end: 0 });
    expect(next.changed).toBe(false);
    expect(next.value).toBe(value);
  });
});

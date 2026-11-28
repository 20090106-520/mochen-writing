import { describe, expect, it } from "vitest";
import { nextTabScrollLeft, TAB_SCROLL_PAD } from "./tab-scroll";

describe("nextTabScrollLeft · 只在不露全貌时动", () => {
  const view = 426;

  it("完整可见（含两端 18px 留白）：原地不动", () => {
    expect(
      nextTabScrollLeft({ current: 100, tabLeft: 130, tabWidth: 44, viewWidth: view })
    ).toBe(100);
    // 右缘正好压在留白边界上，也算看得见
    expect(
      nextTabScrollLeft({ current: 0, tabLeft: 364, tabWidth: 44, viewWidth: view })
    ).toBe(0);
    expect(
      nextTabScrollLeft({ current: 0, tabLeft: TAB_SCROLL_PAD, tabWidth: 44, viewWidth: view })
    ).toBe(0);
  });

  it("左边被盖住：推到左留白，最多回到 0", () => {
    expect(
      nextTabScrollLeft({ current: 200, tabLeft: 150, tabWidth: 44, viewWidth: view })
    ).toBe(132);
    // 页签在容器左缘外（滚过头）：不能推成负数
    expect(
      nextTabScrollLeft({ current: 0, tabLeft: -40, tabWidth: 44, viewWidth: view })
    ).toBe(0);
  });

  it("右边超出：把右缘推进右留白", () => {
    expect(
      nextTabScrollLeft({ current: 0, tabLeft: 400, tabWidth: 44, viewWidth: view })
    ).toBe(36);
    expect(
      nextTabScrollLeft({ current: 300, tabLeft: 700, tabWidth: 44, viewWidth: view })
    ).toBe(336);
  });

  it("页签比视野还宽：靠左停，不来回弹", () => {
    expect(
      nextTabScrollLeft({ current: 0, tabLeft: 0, tabWidth: 500, viewWidth: view })
    ).toBe(0);
  });

  it("两端留白跟渐隐同宽（18px），不另起一份数字", () => {
    expect(TAB_SCROLL_PAD).toBe(18);
  });
});

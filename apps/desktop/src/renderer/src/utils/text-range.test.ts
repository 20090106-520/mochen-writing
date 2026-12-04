import { describe, expect, it } from "vitest";
import { snapRange } from "./text-range";

describe("snapRange · textarea 下标与完整码点", () => {
  it("越界钳回文本两端，起止颠倒时交换", () => {
    expect(snapRange("雾从海面涌来", -3, 99)).toEqual({ start: 0, end: 6 });
    expect(snapRange("雾从海面涌来", 4, 1)).toEqual({ start: 1, end: 4 });
  });

  it("光标落在代理对中间：两端吸到同一边界，不把表情撑成选区", () => {
    expect(snapRange("😀12", 1, 1)).toEqual({ start: 0, end: 0 });
  });

  it("真选区切到代理对中间：向外扩到完整码点", () => {
    expect(snapRange("😀12", 0, 1)).toEqual({ start: 0, end: 2 });
  });
});

import { describe, expect, it } from "vitest";
import { pinyinKeywords } from "./pinyin-keywords";

describe("pinyinKeywords · 给命令面板补拼音检索词", () => {
  it("中文标题同时给全拼与首字母", () => {
    expect(pinyinKeywords("潮声灯塔")).toBe("chaoshengdengta csdt");
  });

  it("中英混排按音节切开，数字原样保留（「第1章」）", () => {
    // pinyin-pro 把「1」当成一个音节，首字母取「1」本身：d1z。
    expect(pinyinKeywords("第1章")).toBe("di1zhang d1z");
  });

  it("纯英文标题退回小写原文，不重复拼一串等长的首字母", () => {
    expect(pinyinKeywords("iPhone")).toBe("iphone");
  });

  it("前后空格不参与检索；空标题返回空串", () => {
    expect(pinyinKeywords("  灯塔  ")).toBe("dengta dt");
    expect(pinyinKeywords("   ")).toBe("");
  });

  it("同一个标题第二次直接取缓存，结果稳定", () => {
    const first = pinyinKeywords("雾港");
    expect(pinyinKeywords("雾港")).toBe(first);
    expect(first).toBe("wugang wg");
  });
});

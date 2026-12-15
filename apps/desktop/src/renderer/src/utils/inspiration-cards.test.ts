import { describe, expect, it } from "vitest";
import {
  ALL_FILTER,
  INSPIRATION_CARDS,
  INSPIRATION_CATEGORIES,
  INSPIRATION_FAMILIES,
  categoriesFor,
  categoryLabel,
  drawRandomCard,
  familyLabel,
  filterInspirationCards,
  formatCardForComposer,
  type InspirationCard
} from "./inspiration-cards";

const card = (id: string): InspirationCard => {
  const hit = INSPIRATION_CARDS.find((item) => item.id === id);
  if (!hit) throw new Error(`卡库里没有 ${id}`);
  return hit;
};

describe("灵感卡 · 卡库本身", () => {
  it("52 张：描写卡 28 + 桥段卡 24，每一类恰好四张", () => {
    expect(INSPIRATION_CARDS).toHaveLength(52);
    expect(INSPIRATION_CATEGORIES).toHaveLength(13);
    expect(INSPIRATION_CARDS.filter((item) => item.family === "description")).toHaveLength(28);
    expect(INSPIRATION_CARDS.filter((item) => item.family === "plot")).toHaveLength(24);
    for (const category of INSPIRATION_CATEGORIES) {
      const inCategory = INSPIRATION_CARDS.filter((item) => item.category === category.id);
      expect(inCategory, `${category.label} 不是四张`).toHaveLength(4);
      expect(inCategory.every((item) => item.family === category.family)).toBe(true);
    }
  });

  it("每张卡都有主：id 唯一、族与分类对得上、字段都有字", () => {
    const ids = new Set<string>();
    for (const item of INSPIRATION_CARDS) {
      expect(ids.has(item.id), `id 重复：${item.id}`).toBe(false);
      ids.add(item.id);
      const category = INSPIRATION_CATEGORIES.find((one) => one.id === item.category);
      expect(category, `${item.id} 的分类 ${item.category} 不在表里`).toBeDefined();
      expect(category?.family, `${item.id} 的族与分类对不上`).toBe(item.family);
      expect(item.id.startsWith(item.family === "description" ? "desc-" : "plot-")).toBe(true);
      for (const field of [item.title, item.directive, item.example]) {
        expect(field.trim(), `${item.id} 有空字段`).not.toBe("");
        expect(field, `${item.id} 的字段带了换行`).not.toContain("\n");
        expect(field, `${item.id} 的字段首尾有空白`).toBe(field.trim());
        expect(field, `${item.id} 的字段连续空白`).not.toMatch(/\s{2,}/);
      }
      expect(item.directive.length, `${item.id} 的主指令太短`).toBeGreaterThanOrEqual(30);
      expect(item.directive.length, `${item.id} 的主指令太长`).toBeLessThanOrEqual(100);
      expect(item.example.length, `${item.id} 的参考句太短`).toBeGreaterThanOrEqual(12);
      expect(item.example.length, `${item.id} 的参考句太长`).toBeLessThanOrEqual(60);
    }
  });

  it("卡名不重样：两张同名的卡摆在列表里，用户分不清自己点的哪张", () => {
    const titles = INSPIRATION_CARDS.map((item) => item.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("族名与分类名都查得到，查不到的族/分类原样退回", () => {
    expect(INSPIRATION_FAMILIES.map((item) => item.id).sort()).toEqual(["description", "plot"]);
    expect(familyLabel("description")).toBe("描写卡");
    expect(familyLabel("plot")).toBe("桥段卡");
    expect(categoryLabel("scene")).toBe("场景");
    expect(categoryLabel("open")).toBe("开局");
    expect(categoryLabel("no-such-category")).toBe("no-such-category");
  });
});

describe("灵感卡 · 分类与筛选", () => {
  it("分类按族收：全 13、描写 7、桥段 6，顺序与总表一致", () => {
    expect(categoriesFor(ALL_FILTER).map((one) => one.id)).toEqual(
      INSPIRATION_CATEGORIES.map((one) => one.id)
    );
    expect(categoriesFor("description")).toHaveLength(7);
    expect(categoriesFor("plot")).toHaveLength(6);
    expect(categoriesFor("description").every((one) => one.family === "description")).toBe(true);
    expect(categoriesFor("plot").every((one) => one.family === "plot")).toBe(true);
  });

  it("空条件（全部 / 全部 / 空串）返回全部 52 张", () => {
    expect(
      filterInspirationCards(INSPIRATION_CARDS, {
        family: ALL_FILTER,
        category: ALL_FILTER,
        query: "   "
      })
    ).toHaveLength(52);
  });

  it("按族筛 / 按分类筛 / 族与分类一起筛各管各的", () => {
    const description = filterInspirationCards(INSPIRATION_CARDS, {
      family: "description",
      category: ALL_FILTER,
      query: ""
    });
    expect(description).toHaveLength(28);
    expect(description.every((item) => item.family === "description")).toBe(true);

    const open = filterInspirationCards(INSPIRATION_CARDS, {
      family: ALL_FILTER,
      category: "open",
      query: ""
    });
    expect(open.map((item) => item.id)).toContain("plot-open-midscene");
    expect(open.every((item) => item.category === "open")).toBe(true);

    // 族选描写、分类选桥段的开局 ⇒ 没有这种卡，如实给空集。
    expect(
      filterInspirationCards(INSPIRATION_CARDS, {
        family: "description",
        category: "open",
        query: ""
      })
    ).toEqual([]);

    // 不认识的分类同样给空集，不静默退回「全部」。
    expect(
      filterInspirationCards(INSPIRATION_CARDS, {
        family: ALL_FILTER,
        category: "no-such-category",
        query: ""
      })
    ).toEqual([]);
  });

  it("搜索：卡名、主指令、参考句、分类名、族名都算命中；多个词要同时中", () => {
    const rain = filterInspirationCards(INSPIRATION_CARDS, {
      family: ALL_FILTER,
      category: ALL_FILTER,
      query: "雨"
    });
    expect(rain.map((item) => item.id)).toContain("desc-scene-rain-night");
    expect(rain.map((item) => item.id)).toContain("desc-sound-rain");
    expect(
      rain.every((item) => `${item.title}${item.directive}${item.example}`.includes("雨"))
    ).toBe(true);

    // 「桥段卡」是族名：搜它应当把 24 张桥段卡都带出来，一张描写卡也不混。
    const plotFamily = filterInspirationCards(INSPIRATION_CARDS, {
      family: ALL_FILTER,
      category: ALL_FILTER,
      query: "桥段卡"
    });
    expect(plotFamily.every((item) => item.family === "plot")).toBe(true);
    expect(plotFamily).toHaveLength(24);

    // 两个词是 AND：既能命中「雨夜街口」（有雨、有夜），命中集又比单搜「雨」窄。
    const both = filterInspirationCards(INSPIRATION_CARDS, {
      family: ALL_FILTER,
      category: ALL_FILTER,
      query: "雨 夜"
    });
    expect(both.map((item) => item.id)).toContain("desc-scene-rain-night");
    expect(both.length).toBeLessThanOrEqual(rain.length);
    for (const item of both) {
      const text = card(item.id);
      const hay = `${text.title}\n${text.directive}\n${text.example}`;
      expect(hay).toContain("雨");
      expect(hay).toContain("夜");
    }

    // 搜一个卡库里没有的词 ⇒ 空集 + 卡面有实话（由面板读长度给空态文案）。
    expect(
      filterInspirationCards(INSPIRATION_CARDS, {
        family: ALL_FILTER,
        category: ALL_FILTER,
        query: "星际飞船"
      })
    ).toEqual([]);
  });

  it("搜索词与筛选可以叠加（在族里搜、在分类里搜）", () => {
    const inPlot = filterInspirationCards(INSPIRATION_CARDS, {
      family: "plot",
      category: ALL_FILTER,
      query: "他"
    });
    expect(inPlot.every((item) => item.family === "plot")).toBe(true);
    expect(inPlot.length).toBeGreaterThan(0);
    const inTurn = filterInspirationCards(INSPIRATION_CARDS, {
      family: ALL_FILTER,
      category: "turn",
      query: "反转"
    });
    expect(inTurn.every((item) => item.category === "turn")).toBe(true);
  });
});

describe("灵感卡 · 填进输入框的文本", () => {
  it("三行：抬头带族名与卡名、主指令原样、参考句带「只学语气，别照抄」", () => {
    const text = formatCardForComposer(card("desc-scene-rain-night"));
    const lines = text.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("【描写卡 · 雨夜街口】");
    expect(lines[1]).toBe(card("desc-scene-rain-night").directive);
    expect(lines[2]).toBe(`参考句（只学语气，别照抄）：${card("desc-scene-rain-night").example}`);
    expect(text.endsWith("\n")).toBe(false);
  });

  it("每一张卡都能生成非空的注入文本，且三行齐全", () => {
    for (const item of INSPIRATION_CARDS) {
      const text = formatCardForComposer(item);
      expect(text.split("\n"), `${item.id} 的注入文本不是三行`).toHaveLength(3);
      expect(text).toContain(item.directive);
      expect(text).toContain(item.example);
      expect(text).not.toContain("undefined");
    }
  });
});

describe("灵感卡 · 随机抽一张", () => {
  it("空组返回 null", () => {
    expect(drawRandomCard([], () => 0.5)).toBeNull();
  });

  it("rng 落在边界与越界时都收在表内", () => {
    const pool = ["a", "b", "c"];
    expect(drawRandomCard(pool, () => 0)).toBe("a");
    expect(drawRandomCard(pool, () => 0.33)).toBe("a");
    expect(drawRandomCard(pool, () => 0.34)).toBe("b");
    expect(drawRandomCard(pool, () => 0.99)).toBe("c");
    expect(drawRandomCard(pool, () => 1)).toBe("c"); // 越界收到最后一张
    expect(drawRandomCard(pool, () => -0.5)).toBe("a");
    expect(drawRandomCard(pool, () => Number.NaN)).toBe("a"); // 坏 rng 也不返回 undefined
  });

  it("默认 rng 也永远抽出表里的某一张（不会 undefined）", () => {
    for (let i = 0; i < 20; i += 1) {
      const picked = drawRandomCard(INSPIRATION_CARDS);
      expect(picked).not.toBeNull();
      expect(INSPIRATION_CARDS).toContain(picked);
    }
  });
});

import { describe, expect, it } from "vitest";
import type { StyleSample } from "@mochen/contracts";
import {
  AUTHOR_SAMPLE_TOTAL_CHARS,
  authoredSampleSection,
  bookSampleSections,
  dialogueExchangeSampleSentence,
  paragraphSampleSentence
} from "./prompt-samples.js";

/**
 * 本书正面样本（2026-12-04 ③）的契约根：整段 / 对白窗口怎么取、边界怎么退、预算怎么守。
 * 只测纯函数，不起盘、不连 provider；装配层的接线在 agent-service-prompt.test.ts。
 */
const chapter = (text: string, active = false) => ({
  kind: "chapter" as const,
  relPath: "chapters/01.md",
  title: "开局",
  text,
  chars: text.length,
  active
});
const assembled = (...items: ReturnType<typeof chapter>[]) => {
  const chars = items.reduce((sum, one) => sum + one.chars, 0);
  return { items, chars, approxTokens: chars };
};
const paragraph = (tag: string, length: number): string => `${tag}${"长".repeat(length)}。`;

describe("prompt-samples · 本书整段样本", () => {
  it("当前章是半截草稿 ⇒ 不算样本；同一句只出自已完稿那一份", () => {
    const shared = "檐下的灰雀忽然叫了一声。";
    const finishedText = [
      paragraph("甲", 4),
      paragraph("乙", 9),
      `${shared}${paragraph("", 14).slice(0, 15)}`,
      paragraph("丁", 30),
      paragraph("戊", 40)
    ].join("\n");
    const text = paragraphSampleSentence(
      assembled(chapter(finishedText), chapter(`${shared}\n${paragraph("草稿", 40)}`, true))
    );
    expect(text.split(shared).length - 1).toBe(1);
    expect(text).not.toContain("草稿");
  });

  it("已完稿非空段落不足 5 段 ⇒ 返回空串（样本线，不是质量线）", () => {
    expect(
      paragraphSampleSentence(
        assembled(chapter([1, 2, 3, 4].map((n) => paragraph("段", n)).join("\n")))
      )
    ).toBe("");
  });

  it("取段长中位那一段，不取最长也不取最短", () => {
    const short = paragraph("短", 2);
    const middle = paragraph("中", 12);
    const long = paragraph("长", 30);
    const text = paragraphSampleSentence(
      assembled(
        chapter([short, paragraph("次短", 6), middle, paragraph("次长", 20), long].join("\n"))
      )
    );
    expect(text).toContain(middle);
    expect(text).not.toContain(short);
    expect(text).not.toContain(long);
  });

  it("超过 400 字按 400 字截断展示，文案明说是截断", () => {
    const huge = paragraph("巨", 500);
    const text = paragraphSampleSentence(
      assembled(
        chapter(
          [
            paragraph("一", 100),
            paragraph("二", 200),
            huge,
            paragraph("四", 600),
            paragraph("五", 700)
          ].join("\n")
        )
      )
    );
    expect(text).toContain("截断");
    expect(text).toContain(huge.slice(0, 400));
    expect(text).not.toContain(huge);
    // 截断说明独立成一句，不塞进「偶数取偏短」那个括注；原字数只出现一次（2026-12-04 复核）。
    expect(text).toContain(`；本段原 ${huge.length} 字，已截断到 400 字展示`);
    expect(text).not.toContain("（原段");
    expect(text.split(String(huge.length)).length - 1).toBe(1);
  });

  it("样本段里有人名 ⇒ 文案必须说不要复用", () => {
    const withName = `陈砚把灯挪开一点，屋里的影子跟着晃了晃。`;
    const text = paragraphSampleSentence(
      assembled(
        chapter(
          [
            paragraph("一", 2),
            withName,
            paragraph("三", 12),
            paragraph("四", 18),
            paragraph("五", 24)
          ].join("\n")
        )
      )
    );
    expect(text).toContain(withName);
    expect(text).toContain("不要复用");
  });
});

describe("prompt-samples · 本书对白窗口", () => {
  const window = (tag: string, count: number) =>
    Array.from({ length: count }, (_, index) => `「${tag}${index}。」`).join("\n");

  it("取连续对白段的窗口中位那一组，不是最长那组", () => {
    const smaller = window("甲", 3);
    const larger = window("乙", 5);
    const text = dialogueExchangeSampleSentence(
      assembled(chapter(`${smaller}\n${paragraph("过场", 10)}\n${larger}`))
    );
    expect(text).toContain("甲0");
    expect(text).not.toContain("乙0");
  });

  it("正文没有对白 ⇒ 返回空串，不注入空段", () => {
    expect(
      dialogueExchangeSampleSentence(
        assembled(chapter([1, 2, 3, 4, 5].map((n) => paragraph("段", n)).join("\n")))
      )
    ).toBe("");
  });

  it("对白—动作—对白—对白：夹一段动作节拍仍成组（2026-12-04 复核）", () => {
    const exchange = [
      "「你迟到了。」他说。",
      "她把围巾往上拉了拉，指节抵住栏杆。",
      "「船晚点。」她答。",
      "「那就走吧。」"
    ].join("\n");
    const text = dialogueExchangeSampleSentence(assembled(chapter(exchange)));
    expect(text).toContain("本书对白窗口");
    expect(text).toContain("你迟到了");
    expect(text).toContain("指节抵住栏杆");
    expect(text).toContain("船晚点");
    expect(text).toContain("那就走吧");
  });

  it("仓库 demo-book 那种两轮对白＋留白叙述也成组（门槛偏向回归）", () => {
    const text = dialogueExchangeSampleSentence(
      assembled(
        chapter(
          [
            "码头的风带着盐味，把最后一班电车的铃声吹得很远。",
            "「你迟到了。」他说。",
            "「船晚点。」她答。",
            "他们没有再说话。远处，旧船的汽笛压过浪声，像一句被拖长的叹息。"
          ].join("\n")
        )
      )
    );
    expect(text).toContain("本书对白窗口");
    expect(text).toContain("你迟到了");
    expect(text).toContain("船晚点");
    expect(text).toContain("他们没有再说话");
  });
});

describe("prompt-samples · 展示额度", () => {
  it("整段 + 对白窗口合计 ≤700 字，超了先砍对白窗口", () => {
    const longParagraph = paragraph("巨", 600);
    const paragraphs = [
      paragraph("一", 2),
      paragraph("二", 4),
      paragraph("三", 6),
      paragraph("四", 8),
      longParagraph
    ].join("\n");
    const dialogues = Array.from(
      { length: 5 },
      (_, index) => `「${"话".repeat(120)}${index}。」`
    ).join("\n");
    const context = assembled(chapter(`${paragraphs}\n${dialogues}`));
    const { paragraph: whole, dialogue: exchange } = bookSampleSections(context);
    expect(whole.length + exchange.length).toBeLessThanOrEqual(700);
    expect(exchange).not.toContain("4。」");
  });
});

describe("prompt-samples · 作者范文库", () => {
  const sample = (
    id: string,
    kind: StyleSample["kind"],
    text: string,
    createdAt: string
  ): StyleSample => ({ id, kind, text, sourceRelPath: "chapters/01.md", createdAt });

  it("空库不加段", () => {
    expect(authoredSampleSection([])).toBe("");
  });

  it("对话与叙述各取最新一段，再按时间补满三段", () => {
    const text = authoredSampleSection([
      sample("a", "dialogue", "「旧的。」", "2026-12-01"),
      sample("b", "narration", "旧叙述。", "2026-12-02"),
      sample("c", "dialogue", "「新的。」", "2026-12-04"),
      sample("d", "narration", "新叙述。", "2026-12-03")
    ]);
    expect(text).toContain("作者亲手挑的范文");
    expect(text).toContain("「新的。」");
    expect(text).toContain("新叙述。");
    expect(text.split("\n").filter((line) => /^\d+\. /.test(line))).toHaveLength(3);
  });

  it("合计不超展示额度；超长段按句号截断并明说省略", () => {
    const long = `${"雨".repeat(200)}。${"风".repeat(400)}。`;
    const text = authoredSampleSection([sample("a", "narration", long, "2026-12-05")]);
    expect(text.length).toBeLessThanOrEqual(AUTHOR_SAMPLE_TOTAL_CHARS);
    expect(text).toContain("…");
  });
});

import { describe, expect, it } from "vitest";
import {
  pickChineseVoice,
  readAloudStatus,
  speechTextOf,
  splitSpeechSentences,
  SPEECH_SENTENCE_MAX_CHARS
} from "./read-aloud";

describe("听稿：把 markdown 洗成能念的稿子（2026-11-26）", () => {
  it("标题记号、引用、列表、强调、链接与图片都不念出来", () => {
    const text = speechTextOf(
      "# 第一章\n\n> 他说：“走吧。”\n\n- 第一件事\n1. 第二件事\n\n" +
        "这是**很重**的一句，[点这里](https://example.com)看图片 ![封面](./a.png)。\n" +
        "```\nconst x = 1;\n```"
    );
    expect(text).not.toContain("#");
    expect(text).not.toContain(">");
    expect(text).not.toContain("**");
    expect(text).not.toContain("https://");
    expect(text).not.toContain("a.png");
    expect(text).not.toContain("const x");
    expect(text).toContain("点这里");
    expect(text).toContain("很重");
  });

  it("按句末标点与换行切句；纯标点段丢掉", () => {
    expect(splitSpeechSentences("他走了。她没动！真的吗？\n\n……\n\n第三段没有标点")).toEqual([
      "他走了。",
      "她没动！",
      "真的吗？",
      "第三段没有标点"
    ]);
  });

  it("超长一句按逗号续切，每段都不超过上限", () => {
    const sentence = `${"前半句，".repeat(40)}收尾。`;
    const out = splitSpeechSentences(sentence);
    expect(out.length).toBeGreaterThan(1);
    for (const one of out)
      expect(Array.from(one).length).toBeLessThanOrEqual(SPEECH_SENTENCE_MAX_CHARS);
    expect(out.join("")).toContain("收尾。");
  });

  it("中文语音优先 zh-CN，其次任何 zh，最后才回 null", () => {
    expect(
      pickChineseVoice([
        { lang: "en-US", name: "A" },
        { lang: "zh-TW", name: "B" },
        { lang: "zh-CN", name: "C" }
      ])?.name
    ).toBe("C");
    expect(pickChineseVoice([{ lang: "zh-Hans", name: "D" }])?.name).toBe("D");
    expect(pickChineseVoice([{ lang: "en-US", name: "A" }])).toBeNull();
  });

  it("状态文案：不支持 / 空稿 / 播放 / 暂停 / 读完 / 待开始", () => {
    const base = { index: 2, total: 9, finished: false, message: "" };
    expect(readAloudStatus({ ...base, state: "unsupported", message: "没声音" })).toBe("没声音");
    expect(readAloudStatus({ ...base, state: "error", message: "坏了" })).toBe("坏了");
    expect(readAloudStatus({ ...base, state: "idle", total: 0 })).toBe("这篇还没有正文可读。");
    expect(readAloudStatus({ ...base, state: "playing" })).toBe("正在读第 3 / 9 句");
    expect(readAloudStatus({ ...base, state: "paused" })).toBe("已暂停");
    expect(readAloudStatus({ ...base, state: "idle", finished: true })).toBe("已读完");
    expect(readAloudStatus({ ...base, state: "idle" })).toBe("按播放开始朗读");
  });
});

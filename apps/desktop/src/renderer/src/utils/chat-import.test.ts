/// <reference types="node" />
import { describe, expect, it } from "vitest";
import {
  CHAT_FORMAT_LABELS,
  chatImportPreview,
  chatToMarkdown,
  parseChatLog,
  speakersOf
} from "./chat-import";

describe("聊天记录解析", () => {
  it("微信式：昵称 + 日期时间 头，后续行归同一条；连续说话人能分开", () => {
    const raw = [
      "小明 2024-01-01 12:00:00",
      "你到了吗",
      "小红 2024-01-01 12:01:05",
      "快了，堵车",
      "雨很大"
    ].join("\n");
    const parsed = parseChatLog(raw);
    expect(parsed.format).toBe("wechat");
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]).toEqual({
      speaker: "小明",
      time: "2024-01-01 12:00:00",
      text: "你到了吗"
    });
    expect(parsed.messages[1]?.text).toBe("快了，堵车\n雨很大");
    expect(parsed.speakers).toEqual(["小明", "小红"]);
  });

  it("QQ 式：时间在前，昵称（QQ 号）头；同一条多行保留", () => {
    const raw = [
      "2024/1/2 09:30:00 张三(123456)",
      "第一行",
      "第二行",
      "2024/1/2 09:31:00 李四(654321)",
      "收到"
    ].join("\n");
    const parsed = parseChatLog(raw);
    expect(parsed.format).toBe("qq");
    expect(parsed.speakers).toEqual(["张三", "李四"]);
    expect(parsed.messages[0]?.text).toBe("第一行\n第二行");
  });

  it("昵称：内容 与 Markdown 粗体都能认", () => {
    const inline = parseChatLog("小明：在吗\n小红：在");
    expect(inline.format).toBe("inline");
    expect(inline.messages.map((m) => m.speaker)).toEqual(["小明", "小红"]);
    const md = parseChatLog("**Alice**: hello\n**Bob**: hi");
    expect(md.format).toBe("markdown");
    expect(md.messages[1]).toMatchObject({ speaker: "Bob", text: "hi" });
  });

  it("时间方括号一行式", () => {
    const parsed = parseChatLog("[12:05] 小明：吃了吗");
    expect(parsed.messages[0]).toEqual({ speaker: "小明", time: "12:05", text: "吃了吗" });
  });

  it("JSON 数组与 ChatGPT 导出都能认", () => {
    const flat = parseChatLog(
      JSON.stringify([
        { sender: "小明", content: "你好", time: "12:00" },
        { sender: "小红", content: "嗨" }
      ])
    );
    expect(flat.format).toBe("json");
    expect(flat.messages).toHaveLength(2);
    const gpt = parseChatLog(
      JSON.stringify({
        messages: [
          { author: { role: "user" }, content: { parts: ["帮我写个开头"] } },
          { author: { role: "assistant" }, content: "好的，先写雨夜。" }
        ]
      })
    );
    expect(gpt.speakers).toEqual(["user", "assistant"]);
    expect(gpt.messages[0]?.text).toBe("帮我写个开头");
    expect(gpt.messages[1]?.text).toBe("好的，先写雨夜。");
  });

  it("认不出的纯文本归未署名，不丢行；空输入给空结果", () => {
    const plain = parseChatLog("没有任何格式的一行\n又一行");
    expect(plain.format).toBe("plain");
    expect(plain.messages).toHaveLength(1);
    expect(plain.messages[0]?.speaker).toBe("未署名");
    expect(plain.messages[0]?.text).toContain("又一行");
    expect(parseChatLog("   ").messages).toEqual([]);
    expect(parseChatLog("{bad json").format).toBe("plain");
  });

  it("说话的先后顺序去重保留；预览只给前几条", () => {
    const parsed = parseChatLog("小明：1\n小红：2\n小明：3\n小红：4\n小明：5");
    expect(speakersOf(parsed.messages)).toEqual(["小明", "小红"]);
    const preview = chatImportPreview(parsed, 2);
    expect(preview.messageCount).toBe(5);
    expect(preview.first).toHaveLength(2);
    expect(preview.speakers).toEqual(["小明", "小红"]);
  });
});

describe("导成素材 markdown", () => {
  it("带档案头、来源、条数、说话人与逐条正文", () => {
    const parsed = parseChatLog("小明：在吗\n小红：在");
    const md = chatToMarkdown("雨夜旧对话", parsed, "微信导出.txt");
    expect(md).toContain("title: 雨夜旧对话");
    expect(md).toContain("source: 微信导出.txt");
    expect(md).toContain("messageCount: 2");
    expect(md).toContain("## 对话");
    expect(md).toContain("**小明**：  \n在吗");
    expect(md).toContain("说话人：小明、小红");
    expect(md).toContain(CHAT_FORMAT_LABELS.inline);
  });

  it("标题为空用默认名，没有来源不写 source 行", () => {
    const md = chatToMarkdown("  ", parseChatLog("小明：在吗"));
    expect(md).toContain("title: 聊天记录");
    expect(md).not.toContain("source:");
  });
});

import { describe, expect, it } from "vitest";
import { markdownToSimpleHtml } from "../src/export-shared.js";

/**
 * 引用块（2026-12-02）。
 *
 * 此前 `> ` 行被段落规则包成 `<p>&gt; …</p>`，右栏预览与中栏消息里都原样露出一个
 * 大于号——中文引文读起来像代码。这里钉三件：
 * ① 行首 `>` 被剥掉并换成 `<blockquote>`；
 * ② 连续引用行合成一个块，而不是一行一个；
 * ③ 转义顺序不变，引用里的裸标签仍然进不来（XSS 回归线）。
 */
describe("markdownToSimpleHtml · 引用块", () => {
  it("行首 > 变成 blockquote，屏上不再露出大于号", () => {
    const html = markdownToSimpleHtml("> “船票呢？”");
    expect(html).toContain("<blockquote>“船票呢？”</blockquote>");
    expect(html).not.toContain("&gt;");
  });

  it("连续引用行合成同一个块", () => {
    const html = markdownToSimpleHtml("> 第一句\n> 第二句");
    expect(html.match(/<blockquote>/g)?.length).toBe(1);
    expect(html).toContain("第一句");
    expect(html).toContain("第二句");
  });

  it("引用里的裸标签先转义，不注入元素", () => {
    const html = markdownToSimpleHtml("> <img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });

  it("不吃普通段落：没有 > 的行仍是 <p>", () => {
    const html = markdownToSimpleHtml("林夜没有答。");
    expect(html).toContain("<p>林夜没有答。</p>");
    expect(html).not.toContain("<blockquote>");
  });
});

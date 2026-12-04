/// <reference types="node" />
/** 分卷目标的页脚接线（2026-12-01）：目标输入与差额算法复用本章那一套，只换统计口径。 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource } from "../utils/vue-source-reader";

const footerTpl = templateSource("components/EditorFooterMeta.vue");
const footerScript = scriptSource("components/EditorFooterMeta.vue");
const quotaTpl = templateSource("components/ChapterQuota.vue");
const quotaScript = scriptSource("components/ChapterQuota.vue");

describe("分卷目标的页脚接线", () => {
  it("卷文稿打开时多摆一格「本卷目标」，字数来自卷纲列出的章", () => {
    expect(footerTpl).toContain("activeDoc?.kind === 'volume' && volumeStats");
    expect(footerTpl).toContain('scope="volume"');
    expect(footerTpl).toContain(':chars="volumeStats.chars"');
    expect(footerScript).toContain("volumeQuotaStats(book.draft, book.docs)");
  });

  it("卷纲没列出任何章时不摆：永远 0 的目标框比不摆更误导", () => {
    expect(footerScript).toMatch(/stats\.chapterCount > 0 \? stats : null/);
  });

  it("同一枚 ChapterQuota 只换文案，目标与差额算法不分叉", () => {
    expect(quotaScript).toContain('scope?: "chapter" | "volume"');
    expect(quotaTpl).toContain('isVolume ? "本卷目标" : "目标"');
    expect(quotaScript).toContain("chapterQuota(props.chars, target.value)");
  });
});

/**
 * 全书关系体检接线（2026-11-26）。判据在 utils/relation-audit.test.ts 验过，
 * 这里钉面板真的把入口、右栏和「点人回详情」接上了。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, vueSource } from "../utils/vue-source-reader";

describe("StoryBiblePanel · 关系体检", () => {
  const script = scriptSource("components/StoryBiblePanel.vue");
  const template = templateSource("components/StoryBiblePanel.vue");

  it("头部有入口，冲突数挂在上头", () => {
    expect(template).toContain('class="bible-audit-entry"');
    expect(template).toContain('@click="toggleAudit"');
    expect(template).toContain('v-if="auditTally > 0"');
    expect(script).toContain("auditReport.value.issues.length + auditReport.value.isolated.length");
  });

  it("打开体检先放下手里的选中与新建；点任意人物卡就回详情", () => {
    expect(script).toContain("auditOpen.value = !auditOpen.value");
    expect(script).toContain("selectedId.value = null;");
    expect(script).toContain("showNewForm.value = false;");
    expect(script.match(/auditOpen\.value = false;/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("体检吃当前章节目录：阶段指向的章被删了才报得出来", () => {
    expect(script).toContain("relationAuditOf(bible.entries, recentBooks.docs)");
  });

  it("右栏把体检放在选中详情之前，吃同一份 report", () => {
    expect(template).toContain('<template v-if="auditOpen">');
    expect(template).toContain('<BibleRelationAudit :report="auditReport" @select="selectById" />');
    expect(template).toContain('<template v-else-if="selectedEntry">');
  });

  it("从工作项带卡进来时，开门请求直接落到那张人物卡，选完就清焦点", () => {
    expect(script).toContain("layout.bibleOpenRequests");
    expect(script).toContain(
      "else if (layout.bibleFocusEntryId) selectById(layout.bibleFocusEntryId)"
    );
    expect(script).toContain("layout.bibleFocusEntryId = null;");
  });

  it("体检组件只认 report，不自己再读一次全量", () => {
    const audit = vueSource("components/BibleRelationAudit.vue");
    expect(audit).toContain("defineProps<{ report: RelationAuditReport }>()");
    expect(audit).toContain("relationAuditGroupsOf(props.report)");
    expect(audit).toContain("emit('select', group.ownerId)");
    expect(audit).not.toContain("bible.entries");
  });
});

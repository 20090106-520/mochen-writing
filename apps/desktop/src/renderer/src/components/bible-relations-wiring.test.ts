/**
 * 人物关系接线（2026-11-26）。形状与判据在 utils/relations.test.ts 逐条验过，
 * 这里只钉「面板真的把三块挂上了、保存真的写了 relations」。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, vueSource } from "../utils/vue-source-reader";

describe("StoryBiblePanel · 人物关系入口", () => {
  const script = scriptSource("components/StoryBiblePanel.vue");
  const template = templateSource("components/StoryBiblePanel.vue");

  it("编辑态挂编辑器，展示态挂详情；两份都吃同一份 bible.entries", () => {
    expect(template).toContain("<BibleRelationsEditor");
    expect(template).toContain('v-model="editRelations"');
    expect(template).toContain(':owner-id="selectedEntry.id"');

    expect(template).toContain("<BibleRelationsView");
    expect(template).toContain(':entry="selectedEntry"');
    expect(template).toContain('@select="selectById"');
    expect(template).toContain('@edit="startEdit(selectedEntry)"');
  });

  it("关系落盘：保存时把草稿写进 relations，空表就删掉这一格", () => {
    expect(script).toContain("editRelations.value = (entry.relations ?? []).map");
    expect(script).toContain(
      "partial.relations = editRelations.value.length > 0 ? editRelations.value : undefined"
    );
  });

  it("没选条目时右栏也能看见全 Cast 关系图，点节点跳到人物卡", () => {
    expect(template).toContain(
      '<BibleRelationsGraph :entries="bible.entries" @select="selectById"'
    );
    expect(script).toContain("function selectById(id: string)");
  });
});

describe("BibleRelationsEditor · 一行的四格", () => {
  const markup = templateSource("components/BibleRelationsEditor.vue");

  it("对象只列其他人物卡；勾掉知情、写变化都即时上抛", () => {
    expect(markup).toContain('v-for="target in targets"');
    expect(markup).toContain('type="checkbox" :checked="relation.known"');
    expect(markup).toContain('placeholder="变化（可留空）"');
    expect(markup).toContain('@click="remove(index)"');
  });

  it("对象为空时加一条是禁用的，并说清为什么", () => {
    expect(markup).toContain(':disabled="targets.length === 0"');
    expect(markup).toContain("先建另一张人物卡，再回来写关系。");
  });
});

describe("BibleRelationsEditor · 按章变化", () => {
  const editorScript = scriptSource("components/BibleRelationsEditor.vue");
  const editorMarkup = templateSource("components/BibleRelationsEditor.vue");

  it("章节列表来自当前书稿，只收 chapter；加变化默认继承基础类型与知情", () => {
    expect(editorScript).toContain("useBookStore()");
    expect(editorScript).toContain('doc.kind === "chapter"');
    expect(editorScript).toContain("kind: relation.kind");
    expect(editorScript).toContain("known: relation.known");
  });

  it("每一段章变化都能选章节、改类型与知情、写备注、删掉", () => {
    expect(editorMarkup).toContain('aria-label="变化起始章节"');
    expect(editorMarkup).toContain('@click="addStage(index)"');
    expect(editorMarkup).toContain('@click="removeStage(index, stageIndex)"');
    expect(editorMarkup).toContain('aria-label="这一章起的变化"');
  });

  it("同一段关系里已经用过的章在下拉里置灰：同章两条在选的时候就拦住", () => {
    expect(editorScript).toContain(
      "function chapterTaken(index: number, at: number, relPath: string)"
    );
    expect(editorMarkup).toContain(':disabled="chapterTaken(index, stageIndex, chapter.relPath)"');
  });

  it("已删章节在下拉里留一个禁用项，不显示成空白", () => {
    expect(editorScript).toContain("function chapterExists(relPath: string)");
    expect(editorScript).toContain("function deletedChapterLabel(relPath: string)");
    expect(editorMarkup).toContain('v-if="!chapterExists(stage.chapter)"');
    expect(editorMarkup).toContain("{{ deletedChapterLabel(stage.chapter) }}");
    expect(editorMarkup).toContain(':disabled="!canAddStage(index)"');
  });

  it("加变化按「还有没有空章」判断，不拿阶段条数糊弄", () => {
    expect(editorScript).toContain("function canAddStage(index: number)");
    expect(editorScript).toContain(
      "return chapters.value.some((chapter) => !used.has(chapter.relPath))"
    );
    expect(editorMarkup).not.toContain("(relation.stages?.length ?? 0) >= chapters.length");
  });
});

describe("BibleRelationsView · 按章变化", () => {
  const view = vueSource("components/BibleRelationsView.vue");

  it("详情按章节顺序列变化，章节被删也如实说，不静默丢掉", () => {
    expect(view).toContain("stageRowsOf(row.relation)");
    expect(view).toContain('chapterLabel: at >= 0 ? chapters.value[at]!.title : "章节已删"');
    expect(view).toContain("bible-relation-stages");
  });

  it("同目标同类型两条关系也不会撞 key：清单 key 带行号", () => {
    expect(view).toContain('v-for="(row, rowIndex) in rows"');
    expect(view).toContain("${row.relation.targetId}-${row.relation.kind}-${rowIndex}");
  });
});

describe("BibleRelationsView / Graph", () => {
  const view = vueSource("components/BibleRelationsView.vue");

  it("详情里图、清单、提示三件都读同一份 utils", () => {
    expect(view).toContain("relationRowsOf(props.entry, props.entries, chapter.value?.at)");
    expect(view).toContain("relationIssuesOf(props.entry, props.entries)");
    expect(view).toContain('<BibleRelationsGraph :entries="entries" :focus-id="entry.id"');
  });

  it("清单读的是当前章状态，不再直接拿基础 known/change 冒充", () => {
    expect(view).toContain("relationLabelOf(row.state.kind)");
    expect(view).toContain("row.state.fromLabel");
    expect(view).toContain("row.state.note");
  });

  it("图自己取当前打开的章节，给了 relationGraphOf 的第三个参数", () => {
    const graph = vueSource("components/BibleRelationsGraph.vue");
    expect(graph).toContain(
      "activeRelationChapter(book.activeDocTab, book.docs, book.meta?.chapterOrder ?? [])"
    );
    expect(graph).toContain("relationGraphOf(props.entries, props.focusId, chapter.value?.at)");
    expect(graph).toContain("当前章「{{ chapter.title }}」");
  });

  it("不知情画虚线，图节点可点、可键盘进入", () => {
    const graph = vueSource("components/BibleRelationsGraph.vue");
    expect(graph).toContain("'is-secret': !edge.known");
    expect(graph).toContain('@click="choose(node.entryId)"');
    expect(graph).toContain('@keydown="keydown(node.entryId, $event)"');
    expect(graph).toContain("if (imeOwnsKey(event)) return;");
    expect(graph).toContain("event.preventDefault();");
    expect(graph).toContain(':tabindex="node.entryId !== null && !node.center ? 0 : undefined"');
  });
});

<!-- 导出对话框：选择格式、选项、触发保存 -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRaw, watch, toRef } from "vue";
import { storeToRefs } from "pinia";
import {
  estimateExportSize,
  formatByteSize,
  type ExportFormat,
  type ExportableDoc,
  type ExportResult
} from "@mochen/fs-store/export-shared";
import { useBookStore } from "../stores/useBookStore";
import { clearExportPreselect, exportPreselect } from "../stores/export-request";
import { useNotificationStore } from "../stores/useNotificationStore";
import { useModalFocus } from "../composables/useModalFocus";
import { decideCopy, shouldAssemble } from "../utils/export-clipboard";
import { buildExportLayout } from "../utils/export-layout";
import { loadVolumeSources } from "../utils/volume-sources";
import type { VolumeOutlineSource } from "../utils/writing-stats";
import ExportLayoutPreview from "./ExportLayoutPreview.vue";
import {
  PUBLISH_ISSUE_LABELS,
  parseBannedWords,
  passingChapterPaths,
  publishCheck,
  publishCheckSummary,
  type PublishChapter
} from "../utils/publish-check";
import { copyText } from "../utils/clipboard";
import { COPY_DONE_MS } from "../utils/message-actions";
import { useStoryBibleStore } from "../stores/useStoryBibleStore";
import { characterSummaryOf } from "../utils/prewrite-brief";
import { buildPitchPptx } from "../utils/pptx-export";
import type { DocRef } from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";

/** 有章节正文读不出来时的一句中文；空串 = 都读出来了。 */
const contentLoadError = ref("");

/**
 * 批量加载文档内容，构造 ExportableDoc 供导出使用。
 * 读不出来的那几篇**必须看得见**（`conventions/failures-must-be-visible.rule.md`）：
 * `Promise.allSettled` 只留 fulfilled 本身是对的（一篇坏了不该拖垮整次导出），
 * 但从前连「丢了几篇」都不提——用户拿到的那份文件里少了几篇、还以为书本来就这么短。
 */
async function loadDocsForExport(docs: DocRef[]): Promise<ExportableDoc[]> {
  const results = await Promise.allSettled(
    docs.map(async (doc) => {
      const loaded = await window.mochen.readDoc(doc.relPath);
      return {
        relPath: doc.relPath,
        kind: doc.kind,
        title: doc.title,
        content: loaded.content
      } satisfies ExportableDoc;
    })
  );
  // 先把上一轮的告警抹掉：本轮若没有读失败的，屏上不许还留着上一次那条。
  contentLoadError.value = "";
  const failedCount = results.filter((r) => r.status === "rejected").length;
  if (failedCount > 0) {
    contentLoadError.value = `有 ${failedCount} 篇章节正文没读出来，本次导出将不含它们。`;
  }
  return results
    .filter((r): r is PromiseFulfilledResult<ExportableDoc> => r.status === "fulfilled")
    .map((r) => r.value);
}

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: [] }>();

/**
 * 焦点与 Esc 的真身在 useModalFocus（批次 5-㊲）。
 * 这一层是整屏遮罩 + role="dialog"，功能上就是模态层；真机量测（p536g）实测六处一模一样：
 * 焦点从不在层内、Esc 一次也收不掉（连 OutlinePanel 那一处 @keydown.esc 也够不着——
 * 它挂在搜索框上，而焦点压根没进过面板）。
 * Esc 与焦点进出统一由那一处接管，本组件不再留第二份判定。
 */
const panelRoot = ref<HTMLElement>();
useModalFocus({
  root: panelRoot,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible)
});

const book = useBookStore();
const notif = useNotificationStore();
const bible = useStoryBibleStore();
const { docs, meta } = storeToRefs(book);

const format = ref<ExportFormat>("markdown");
const includeFrontmatter = ref(false);
const separatorBetweenChapters = ref(true);
const includeMeta = ref(true);
const includePageNumbers = ref(false);
/** AI 生成内容标识（2026-12-11）：默认开，法务要求；作者确认全篇亲手写的可以关掉。 */
const includeAiNotice = ref(true);
const selectedChapters = ref<Set<string>>(new Set());
const exporting = ref(false);
/** 「已复制」短暂回显：时长走 utils/message-actions 那一份口径，这里只负责计时。 */
const copyDone = ref(false);
let copyDoneTimer: number | null = null;

function markCopyDone(): void {
  copyDone.value = true;
  if (copyDoneTimer !== null) window.clearTimeout(copyDoneTimer);
  copyDoneTimer = window.setTimeout(() => {
    copyDone.value = false;
    copyDoneTimer = null;
  }, COPY_DONE_MS);
}

onBeforeUnmount(() => {
  if (copyDoneTimer !== null) window.clearTimeout(copyDoneTimer);
  copyDoneTimer = null;
});
/** 预览方式：排版预览是「成品纸张」，原文预览是组装出来的原始文本。 */
const previewTab = ref<"layout" | "text">("layout");

/**
 * 卷纲只用于「按卷分组」：读不出来时不会挡导出，但必须说一句——
 * 否则排版预览会把整本书悄悄摆成「未归卷」，用户以为书本来就没有分卷。
 */
const volumeSources = ref<VolumeOutlineSource[]>([]);
const volumeLoadError = ref("");

async function refreshVolumeSources(): Promise<void> {
  const loaded = await loadVolumeSources(docs.value);
  volumeLoadError.value =
    loaded.failedCount > 0
      ? `有 ${loaded.failedCount} 篇卷纲没读出来，预览里这些章会落在「未归卷」。`
      : "";
  volumeSources.value = loaded.sources;
}

/** 排版预览：按卷 / 章分组、按每页字数分页、生成目录（判定在 utils/export-layout）。 */
const layoutPreview = computed(() => {
  const currentMeta = meta.value;
  return buildExportLayout({
    docs: docsWithContent.value,
    outlines: volumeSources.value,
    meta: currentMeta
      ? {
          title: currentMeta.title,
          lines: [
            `当前阶段：${currentMeta.stages?.find((stage) => stage.id === currentMeta.activeStage)?.name ?? currentMeta.activeStage}`,
            `权限档：${currentMeta.permissionMode}`,
            `阶段数：${currentMeta.stages?.length ?? 0}`
          ]
        }
      : null,
    options: { includeMeta: includeMeta.value }
  });
});

/** 原文预览只摆前 20000 字：整本正文全塞进 DOM 会把对话框卡住。 */
const TEXT_PREVIEW_LIMIT = 20000;
const textPreview = computed(() => previewResult.value.content.slice(0, TEXT_PREVIEW_LIMIT));
const textPreviewTruncated = computed(
  () => previewResult.value.content.length > TEXT_PREVIEW_LIMIT
);

// 章节列表
const chapterDocs = computed(() => docs.value.filter((d) => d.kind === "chapter"));

const docsWithContent = ref<ExportableDoc[]>([]);
const loadingContent = ref(false);

/**
 * 组装结果**走 IPC 到主进程**（2026-10-05 批次 5-②）：EPUB 是 zip 包要 `node:zlib`，
 * 渲染层 import 那条链会把 Node 模块打进浏览器 bundle ⇒ 首屏白屏
 * （与 2026-10-05 批次 3 撞过的根因同类，`tools/check-package-boundary.mjs` 会报出来）。
 * 所以这里是异步的：任一选项一变就重拉一次，组件本地只留**最后一次**结果。
 */
const previewResult = ref<ExportResult>({
  content: "",
  bytes: null,
  format: "markdown",
  filename: "",
  byteSize: 0
});
/** 组装失败时的一句中文；空串 = 没失败。 */
const assembleError = ref("");

let assembleToken = 0;
async function refreshPreview(): Promise<void> {
  const token = (assembleToken += 1);
  /*
   * 空选**根本不去组装**（判定住在 `utils/export-clipboard` 的 `shouldAssemble`）。
   * 旧写法把「一枚都没勾」传成 `docRelPaths: []`，而服务层那一份口径是「[] = 全部章节」
   * （`contracts/export.ts` 里那句注释）——两处口径相反的直接后果：
   * 预览摆出全书内容，导出钮却禁着，用户看不出这两件事凭什么不一致。
   */
  if (!shouldAssemble(selectedChapters.value.size)) {
    previewResult.value = { ...previewResult.value, content: "", bytes: null, byteSize: 0 };
    assembleError.value = "";
    return;
  }
  const docRelPaths = [...selectedChapters.value];
  try {
    // **两个实参都必须先 toRaw**（2026-10-05 批次 5-② 真机撞出来的）：
    // `docsWithContent` 是 `ref([])`、`meta` 来自 storeToRefs，拿到的都是 Vue 的反应式代理；
    // Electron 在 IPC 的 send 端做结构化克隆，代理当场抛
    // 「An object could not be cloned.」⇒ 真机上选 EPUB 会直接组装失败。
    // 口径与 `useBookStore.saveMeta` 里那处一模一样，不是新发明。
    const result = await window.mochen.buildExport(
      toRaw(docsWithContent.value),
      meta.value === null ? null : toRaw(meta.value),
      {
        format: format.value,
        includeFrontmatter: includeFrontmatter.value,
        separatorBetweenChapters: separatorBetweenChapters.value,
        includeMeta: includeMeta.value,
        includePageNumbers: includePageNumbers.value,
        includeAiNotice: includeAiNotice.value,
        docRelPaths
      }
    );
    // 慢的那次不许盖掉后一次（连点选项时正是这样）
    if (token !== assembleToken) return;
    previewResult.value = result;
    assembleError.value = "";
  } catch (err) {
    if (token !== assembleToken) return;
    previewResult.value = { ...previewResult.value, content: "", bytes: null, byteSize: 0 };
    assembleError.value = `导出内容没组装出来：${err instanceof Error && err.message !== "" ? err.message : String(err)}`;
  }
}

watch(
  () => [
    docsWithContent.value,
    meta.value,
    format.value,
    includeFrontmatter.value,
    separatorBetweenChapters.value,
    includeMeta.value,
    includePageNumbers.value,
    includeAiNotice.value,
    selectedChapters.value
  ],
  () => void refreshPreview(),
  { immediate: true, deep: true }
);

const estimatedSize = computed(() =>
  docsWithContent.value.length === 0
    ? "计算中…"
    : formatByteSize(estimateExportSize(docsWithContent.value, format.value).approxBytes)
);

// 格式变化时：非 print 格式关闭页码
watch(format, (val) => {
  if (val !== "print") includePageNumbers.value = false;
});

// 打开对话框时：默认全选 + 加载内容
watch(
  () => props.visible,
  async (vis) => {
    if (!vis) return;
    // 卷纲是「按卷分组」的来源：每次打开现读一次，卷纲改了不用重开应用。
    void refreshVolumeSources();
    // 章节树右键「导出本章」会先递一份预设勾选；用掉就清空，别留给下一次普通导出。
    const preselect = exportPreselect.value;
    if (preselect !== null) {
      const allowed = new Set(chapterDocs.value.map((chapter) => chapter.relPath));
      selectedChapters.value = new Set(preselect.filter((relPath) => allowed.has(relPath)));
      clearExportPreselect();
      return;
    }
    // 默认全选
    if (selectedChapters.value.size === 0) {
      selectedChapters.value = new Set(chapterDocs.value.map((c) => c.relPath));
    }
    // 加载内容
    loadingContent.value = true;
    docsWithContent.value = await loadDocsForExport(
      docs.value.filter((d) => selectedChapters.value.has(d.relPath))
    );
    loadingContent.value = false;
  }
);

// 选择变更时重新加载内容
watch(
  selectedChapters,
  async (set) => {
    loadingContent.value = true;
    docsWithContent.value = await loadDocsForExport(docs.value.filter((d) => set.has(d.relPath)));
    loadingContent.value = false;
  },
  { deep: true }
);

function toggleChapter(relPath: string): void {
  const next = new Set(selectedChapters.value);
  if (next.has(relPath)) next.delete(relPath);
  else next.add(relPath);
  selectedChapters.value = next;
}

function selectAll(): void {
  selectedChapters.value = new Set(chapterDocs.value.map((c) => c.relPath));
}

function selectNone(): void {
  selectedChapters.value = new Set();
}

async function saveToFile(): Promise<void> {
  exporting.value = true;
  const result = previewResult.value;

  try {
    // 零章的书没有可导的正文（EPUB 只收章节）：先说清楚，别给一个空壳文件。
    if (result.bytes === null && result.format === "epub") {
      notif.notify({
        title: "导不出",
        message: "这本书还没有章节——EPUB 只包含章节正文。",
        level: "warning"
      });
      return;
    }
    // 走 Electron 主进程保存（通过 mochen.saveFile）；降级 Blob 下载
    if (window.mochen?.saveFile) {
      const saved = await window.mochen.saveFile(
        result.bytes ?? result.content,
        result.filename,
        "保存导出文件"
      );
      if (!saved) return; // 用户取消
    } else {
      // 浏览器降级
      const mime =
        result.format === "html" || result.format === "print"
          ? "text/html;charset=utf-8"
          : result.format === "docx"
            ? "application/msword;charset=utf-8"
            : result.format === "epub"
              ? "application/epub+zip"
              : "text/plain;charset=utf-8";
      // 二进制走 bytes，文本走 content —— 拿 content 去 new Blob 会把 zip 当 utf-8 解一遍
      const blob = new Blob([result.bytes ?? result.content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
    }

    notif.notify({
      title: "导出完成",
      message: `${result.filename}（${formatByteSize(result.byteSize)}）`,
      level: "success"
    });
    emit("close");
  } catch {
    notif.notify({
      title: "导出失败",
      message: "文件未能保存，请检查目录权限",
      level: "error"
    });
  } finally {
    exporting.value = false;
  }
}

async function copyToClipboard(): Promise<void> {
  /*
   * 判定住在 `utils/export-clipboard`（那里写着为什么）。
   * 旧写法只挡了 EPUB 一种，其余一律 `writeText(content)` 然后把按钮切成「已复制」——
   * 组装失败或空选时 `content` 本来就是空串，于是界面说「已复制」，剪贴板里什么也没有。
   */
  const decision = decideCopy({
    format: format.value,
    content: previewResult.value.content,
    assembleError: assembleError.value
  });
  if (decision.kind === "blocked") {
    notif.notify({
      title: decision.title,
      message: decision.message,
      level: decision.level
    });
    return;
  }
  // 写入走 `utils/clipboard`（§173）：**写剪贴板只有那一份**——
  // 对话链的消息操作条也用它，两边各写一遍 `navigator.clipboard.writeText`
  // 就会有两个失败处理（一个报「无法访问剪贴板」、一个什么都不说）。
  const written = await copyText(decision.text);
  if (!written) {
    notif.notify({
      title: "复制失败",
      message: "无法访问剪贴板",
      level: "warning"
    });
    return;
  }
  markCopyDone();
}

/* ── 改编提案（PPTX）─────────────────────────────────────────────────────
 * 跟正文导出是两件东西：提案取的是书名、立项六项、全书摘要、人物卡与卷纲，
 * 不依赖上面勾选了哪些章节，也不把正文原文搬进去。
 * ZIP 与 Open XML 全在 utils/pptx-export 里用纯字符串拼（零 node 依赖，守白屏回归线）。
 */
const pitchExporting = ref(false);

async function exportPitchPptx(): Promise<void> {
  if (pitchExporting.value) return;
  pitchExporting.value = true;
  try {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const project = meta.value?.project;
    const summary = meta.value?.digest?.summary ?? "";
    const result = buildPitchPptx({
      bookTitle: meta.value?.title ?? "未命名作品",
      ...(project === undefined
        ? {}
        : {
            project: {
              ...(project.genre === undefined ? {} : { genre: project.genre }),
              ...(project.platform === undefined ? {} : { platform: project.platform }),
              ...(project.length === undefined ? {} : { length: project.length }),
              ...(project.cadence === undefined ? {} : { cadence: project.cadence }),
              ...(project.taboos === undefined ? {} : { taboos: project.taboos }),
              ...(project.pitch === undefined ? {} : { pitch: project.pitch })
            }
          }),
      ...(summary === "" ? {} : { digestSummary: summary }),
      characters: bible.activeEntries
        .filter((entry) => entry.type === "character")
        .map((entry) => ({ title: entry.title, summary: characterSummaryOf(entry.content) })),
      volumes: volumeSources.value.map((volume) => ({
        title: volume.title,
        chapters: volume.chapterTitles
      })),
      chapterTitles: chapterDocs.value.map((doc) => doc.title),
      chapterCount: chapterDocs.value.length,
      charCount: chapterDocs.value.reduce((sum, doc) => sum + (doc.chars ?? 0), 0),
      date
    });
    if (window.mochen?.saveFile) {
      const saved = await window.mochen.saveFile(result.bytes, result.filename, "保存改编提案");
      if (!saved) return;
    } else {
      const blob = new Blob([result.bytes], {
        type: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
    }
    notif.notify({
      title: "改编提案已导出",
      message: `${result.filename}（共 ${result.slideCount} 页）`,
      level: "success"
    });
  } catch (err) {
    notif.notify({
      title: "改编提案没导出",
      message: `没能生成提案文件：${err instanceof Error && err.message !== "" ? err.message : String(err)}`,
      level: "error"
    });
  } finally {
    pitchExporting.value = false;
  }
}

/* ── 发布前检查（W-08）─────────────────────────────────────────────────────
 * 结构项只吃扫描结果（DocRef.chars / title），零额外读盘、覆盖全书；
 * 禁词要对正文查，而正文只有勾选中的那些章读过——覆盖率由判据如实回报，界面照抄。
 * 词表只活在这次打开里：不落盘、不进书、不联网，也不内置任何「敏感词库」。
 */
const bannedWordsInput = ref("");
const checkedChapters = computed<PublishChapter[]>(() => {
  const loaded = new Map(docsWithContent.value.map((doc) => [doc.relPath, doc.content]));
  return chapterDocs.value.map((doc) => {
    const content = loaded.get(doc.relPath);
    return {
      relPath: doc.relPath,
      title: doc.title,
      chars: doc.chars ?? 0,
      ...(content === undefined ? {} : { content })
    };
  });
});
const publishResult = computed(() =>
  publishCheck(checkedChapters.value, parseBannedWords(bannedWordsInput.value))
);
const publishSummary = computed(() => publishCheckSummary(publishResult.value));

/** 显式动作而非开关：点一下把勾选收敛到「没有被章级问题点名」的那些章，之后仍可手动改。 */
function selectPassingChapters(): void {
  selectedChapters.value = new Set(
    passingChapterPaths(checkedChapters.value, publishResult.value.issues)
  );
}

const formatOptions: { id: ExportFormat; label: string; desc: string }[] = [
  { id: "markdown", label: "Markdown (.md)", desc: "纯文本，保留章节标题与格式标记" },
  { id: "plaintext", label: "纯文本 (.txt)", desc: "无任何排版标记的纯文字" },
  { id: "html", label: "HTML 文档", desc: "浏览器打开，含内联样式与目录" },
  { id: "print", label: "打印友好", desc: "含 @media print 样式，支持页码" },
  { id: "docx", label: "Word (.doc)", desc: "Word 可直接打开，保留格式与目录" },
  {
    id: "epub",
    label: "电子书 (.epub)",
    desc: "导入 Kindle / iBooks / 微信读书等阅读器，自带目录"
  },
  { id: "json", label: "结构化 JSON", desc: "含元信息和各章节内容，适合备份" }
];
</script>

<template>
  <div v-if="visible" class="export-overlay" @click.self="emit('close')">
    <div
      ref="panelRoot"
      class="export-dialog"
      :class="{ 'is-wide': previewTab === 'layout' }"
      role="dialog"
      aria-modal="true"
      aria-label="导出作品"
      tabindex="-1"
    >
      <header class="export-header">
        <h3>导出作品</h3>
        <button
          class="icon-btn"
          type="button"
          aria-label="关闭导出"
          title="关闭导出"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </header>

      <!-- 格式选择 -->
      <section class="export-section">
        <label class="export-section-label">导出格式</label>
        <div class="export-format-grid">
          <button
            v-for="opt in formatOptions"
            :key="opt.id"
            :class="['export-format-btn', { 'is-active': format === opt.id }]"
            type="button"
            @click="format = opt.id"
          >
            <span class="format-name">{{ opt.label }}</span>
            <span class="format-desc">{{ opt.desc }}</span>
          </button>
        </div>
      </section>

      <!-- 章节选择 -->
      <section class="export-section">
        <div class="export-section-head">
          <label class="export-section-label">导出范围</label>
          <div class="export-range-actions">
            <button class="link-btn" type="button" @click="selectAll">全选</button>
            <button class="link-btn" type="button" @click="selectNone">全不选</button>
          </div>
        </div>
        <div class="export-chapter-list">
          <label v-for="ch in chapterDocs" :key="ch.relPath" class="export-chapter-item">
            <input
              type="checkbox"
              :checked="selectedChapters.has(ch.relPath)"
              @change="toggleChapter(ch.relPath)"
            />
            <span class="export-chapter-title">{{ ch.title }}</span>
          </label>
        </div>
      </section>

      <!-- 发布前检查（W-08）：只报不改。结构项查全书，禁词只查已读出正文的章，覆盖率如实写出来。 -->
      <section class="export-section publish-check">
        <div class="export-section-head">
          <label class="export-section-label">发布前检查</label>
          <span
            class="publish-check-summary"
            :class="{ 'is-clean': publishResult.issues.length === 0 }"
            >{{ publishSummary }}</span
          >
        </div>
        <p class="publish-check-note">
          只查本地文稿，不联网不改正文：结构项覆盖全书 {{ publishResult.checkedChapterCount }} 章；
          禁词只查已勾选且读出正文的 {{ publishResult.checkedContentCount }} 章，词表不保存到书里。
        </p>
        <input
          v-model="bannedWordsInput"
          class="publish-check-words"
          type="text"
          placeholder="自定义禁词，用逗号分隔；只用于本次检查"
        />
        <ul v-if="publishResult.issues.length > 0" class="publish-check-list">
          <li
            v-for="(issue, index) in publishResult.issues"
            :key="issue.kind + '-' + issue.relPath + '-' + index"
            class="publish-check-item"
          >
            <span class="publish-check-kind">{{ PUBLISH_ISSUE_LABELS[issue.kind] }}</span>
            <span class="publish-check-detail">{{ issue.title }} · {{ issue.detail }}</span>
          </li>
        </ul>
        <div class="publish-check-actions">
          <button class="link-btn" type="button" @click="selectPassingChapters">
            只勾检查通过的章
          </button>
        </div>
      </section>

      <!-- 选项 -->
      <section class="export-section">
        <label class="export-section-label">选项</label>
        <label class="export-option">
          <input v-model="includeMeta" type="checkbox" />
          <span>包含作品元信息（扉页信息）</span>
        </label>
        <label v-if="format === 'print'" class="export-option">
          <input v-model="includePageNumbers" type="checkbox" />
          <span>包含页码</span>
        </label>
        <label v-if="format !== 'json'" class="export-option">
          <input v-model="separatorBetweenChapters" type="checkbox" />
          <span>章节间加分隔符</span>
        </label>
        <label v-if="format !== 'json'" class="export-option">
          <input v-model="includeFrontmatter" type="checkbox" />
          <span>保留 frontmatter（如 title: …）</span>
        </label>
        <label class="export-option">
          <input v-model="includeAiNotice" type="checkbox" />
          <span>标注「含人工智能生成内容」（对外发布需要）</span>
        </label>
      </section>

      <!-- 预览：排版预览按卷 / 章摆成纸张分页；原文预览看组装出来的原始文本。
           EPUB 没有可读原文（它是 zip），这里如实说，不拿空串冒充预览。 -->
      <section class="export-section">
        <div class="export-section-head">
          <label class="export-section-label">预览</label>
          <div class="export-preview-tabs" role="tablist" aria-label="预览方式">
            <button
              :class="['export-preview-tab', { 'is-active': previewTab === 'layout' }]"
              type="button"
              role="tab"
              :aria-selected="previewTab === 'layout'"
              @click="previewTab = 'layout'"
            >
              排版预览
            </button>
            <button
              :class="['export-preview-tab', { 'is-active': previewTab === 'text' }]"
              type="button"
              role="tab"
              :aria-selected="previewTab === 'text'"
              @click="previewTab = 'text'"
            >
              原文预览
            </button>
          </div>
        </div>
        <ExportLayoutPreview
          v-if="previewTab === 'layout' && selectedChapters.size > 0"
          :layout="layoutPreview"
          :note="volumeLoadError"
        />
        <template v-else-if="previewTab === 'text'">
          <p v-if="format === 'epub'" class="export-text-note">
            EPUB 是打包出来的电子书文件，没有可读的原文预览；切到「排版预览」看章节结构。
          </p>
          <p v-else-if="previewResult.content === ''" class="export-text-note">
            还没有可预览的原文——勾选章节并等组装完成。
          </p>
          <template v-else>
            <pre class="export-text-preview">{{ textPreview }}</pre>
            <p v-if="textPreviewTruncated" class="export-text-note">
              只显示前 20000 字，完整内容在导出文件里。
            </p>
          </template>
        </template>
      </section>

      <!-- 预览信息 -->
      <div class="export-preview-info">
        <span>预计大小：{{ estimatedSize }}</span>
        <span>文件名：{{ previewResult.filename }}</span>
      </div>
      <!-- 组装失败要看得见：静默留一份空 preview，用户会以为「导出出来是空的」 -->
      <p v-if="assembleError" class="export-assemble-error">{{ assembleError }}</p>
      <!-- 有的章节正文没读出来也要看得见：静默丢几篇，用户会以为书本来就这么短 -->
      <p v-if="contentLoadError" class="export-load-error">{{ contentLoadError }}</p>
      <!-- 空选不摆全书预览（口径与下面那颗禁用钮一致了），所以要直说现在为什么是空的 -->
      <p v-if="selectedChapters.size === 0" class="export-no-selection">
        没勾选任何篇章——勾上要导出的章节才会有预览。
      </p>

      <!-- 改编提案（PPTX）：面向影视 / 平台提案，取书名、立项、摘要、人物与卷纲，不用勾选章节 -->
      <section class="export-section pitch-export">
        <div class="export-section-head">
          <label class="export-section-label">改编提案</label>
          <button
            class="link-btn pitch-export-btn"
            type="button"
            :disabled="pitchExporting"
            @click="void exportPitchPptx()"
          >
            {{ pitchExporting ? "生成中…" : "导出提案 PPTX" }}
          </button>
        </div>
        <p class="pitch-export-note">
          把书名、立项速记、故事梗概、主要人物与分卷脉络排成 16:9 幻灯片，供影视 /
          平台提案用；不含正文原文。
        </p>
      </section>

      <!-- 操作按钮 -->
      <footer class="export-actions">
        <button
          type="button"
          :disabled="previewResult.content === '' || assembleError !== ''"
          @click="copyToClipboard"
        >
          {{ copyDone ? "已复制" : "复制到剪贴板" }}
        </button>
        <button
          class="is-primary"
          type="button"
          :disabled="exporting || selectedChapters.size === 0"
          @click="saveToFile"
        >
          <AppIcon v-if="!exporting" name="download" :size="13" />
          {{ exporting ? "导出中…" : "保存文件" }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped src="../styles/export-dialog.css"></style>

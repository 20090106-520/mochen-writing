import type {
  ZhuqueReadResult,
  ZhuqueReport,
  ZhuqueSegment,
  ZhuqueVerdictLevel
} from "@mochen/contracts";

/**
 * 从内嵌的朱雀检测页里「读」出结论与逐段判定（2026-12-16）。
 *
 * 【用户要什么】「朱雀检测的我的软件能直接读取并找到问题」——不要只把腾讯那一页原样摆在
 * 面板里让人自己看：软件要自己去读那一页的判定（结论句、AI 生成占比、哪几段 AI 味重），
 * 把问题片段列出来。
 *
 * 【为什么在主进程执行而不是渲染层】检测页是另一棵 web 内容（`WebContentsView`，不给 preload、
 * 不暴露 `window.mochen`）。只有主进程手里的 `webContents.executeJavaScript` 能进那一页的
 * 主世界；渲染层递不进脚本，也读不到那一页。脚本是写死在这里的常量，通道无参。
 *
 * 【怎么读】朱雀那一页是 Vue 2 搭的，结果除了画在 canvas 上的饼图以外，还挂在组件实例上：
 * `AIDetectionResult` 的 props（`rate` / `labelsRatio`）、`Detail` 的 props（`segmentLabels` /
 * `aiGenerated` / `labelsRatio` / `processing`）、`Txt` 的 data（`aiGenTxtRemainingCount` /
 * `lastSubmitTxt` / `exampleData`）。脚本沿 `__vue__` → `$parent` 链按字段名认组件（不认
 * 组件名，压缩后名字可能变），DOM 只作兜底（`.rst .el-alert` 的结论句、`.txt-segment-box`
 * 的着色分段）。实测站位（2026-12-16）：
 *   - 片段 label：0 = 人工（`txt-segmentType-success`）、1 = AI 生成（`danger`）、2 = 疑似 AI（`warning`）；
 *   - `labelsRatio`：`{"0": 人工占比, "1": AI 生成占比, "2": 疑似占比}`，`rate` = (1+2)×100；
 *   - 结论：`.rst .el-alert--error` = AI 味重、`--warning` = 可疑、`--success` = 人工特征显著
 *     （另有 `--info` 的免责提示，跳过）。
 * 这一页是腾讯的前端，换了版式字段就可能读不到——所以读不到时回 `ok:false` / `ready:false`，
 * 不编一个 0% 出来；`sanitizeZhuqueReport` 把远程给的东西逐字段收窄，绝不原样透传。
 */

/** 逐段判定最多收这么多段（正常一篇检测文本远少于这个数）。 */
const MAX_SEGMENTS = 160;
/** 单段原文最多留这么多字（面板只展示问题片段，不需要整篇都搬过来）。 */
const MAX_SEGMENT_TEXT = 1600;
/** 结论句最多留这么多字。 */
const MAX_VERDICT_CHARS = 120;

/**
 * 在检测页里跑的那段脚本（纯读，不改页面状态）。
 * 返回 `{ ready:false }`（页面还没载入到有检测区）或一份原始读数，由 `sanitizeZhuqueReport` 收窄。
 */
export const ZHUQUE_PROBE_SCRIPT = `(() => {
  const safe = (fn, fallback) => { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } };
  const root = document.querySelector(".ai-detection-result") || document.querySelector(".txt-segment-box") || document.querySelector(".detect-box");
  if (!root) return { ready: false };
  const startEl = root;
  const startVm = safe(() => startEl.__vue__ || null, null);
  let resultVm = null, detailVm = null, txtVm = null;
  let cur = startVm;
  for (let i = 0; cur && i < 16; i++) {
    const p = cur.$props, d = cur.$data;
    if (!resultVm && p && typeof p === "object" && "rate" in p && "labelsRatio" in p) resultVm = cur;
    if (!detailVm && p && typeof p === "object" && "segmentLabels" in p) detailVm = cur;
    if (!txtVm && d && typeof d === "object" && ("aiGenTxtRemainingCount" in d || "lastSubmitTxt" in d)) txtVm = cur;
    cur = cur.$parent;
  }
  const rp = (resultVm && resultVm.$props) || {};
  const dp = (detailVm && detailVm.$props) || {};
  const td = (txtVm && txtVm.$data) || {};
  const rawData = td.data && typeof td.data === "object" ? td.data : null;
  const ratios = dp.labelsRatio || rp.labelsRatio || (rawData && rawData.labels_ratio) || null;
  const ratioOf = (key) => {
    if (!ratios || typeof ratios !== "object") return null;
    const v = ratios[key];
    return typeof v === "number" && isFinite(v) ? v : null;
  };
  const r0 = ratioOf("0"), r1 = ratioOf("1"), r2 = ratioOf("2");
  const pct = (v) => v === null ? null : Math.round(v * 1000) / 10;
  let aiRate = null;
  if (typeof rp.rate === "number" && isFinite(rp.rate)) aiRate = Math.round(rp.rate * 10) / 10;
  else if (r1 !== null && r2 !== null) aiRate = pct(r1 + r2);

  const levelOfLabel = (label) => label === 0 ? "human" : label === 1 ? "ai" : label === 2 ? "suspect" : "unknown";
  const segments = [];
  const rawSegs = dp.segmentLabels;
  if (rawSegs && typeof rawSegs.length === "number" && rawSegs.length > 0) {
    for (let s = 0; s < rawSegs.length && s < 400; s++) {
      const it = rawSegs[s];
      if (!it || typeof it !== "object") continue;
      const label = typeof it.label === "number" ? it.label : -1;
      segments.push({
        order: typeof it.order === "number" ? it.order : s + 1,
        label,
        level: levelOfLabel(label),
        confidence: typeof it.conf === "number" ? it.conf : 0,
        text: String(it.text == null ? "" : it.text)
      });
    }
  }
  if (segments.length === 0) {
    const spans = document.querySelectorAll(".txt-segment-box span");
    for (let k = 0; k < spans.length && k < 400; k++) {
      const sp = spans[k];
      const sc = String(sp.className || "");
      if (sc.indexOf("txt-segmentType-") < 0) continue;
      const lv = sc.indexOf("danger") >= 0 ? "ai" : sc.indexOf("warning") >= 0 ? "suspect" : sc.indexOf("success") >= 0 ? "human" : "unknown";
      segments.push({ order: k + 1, label: lv === "human" ? 0 : lv === "ai" ? 1 : lv === "suspect" ? 2 : -1, level: lv, confidence: 0, text: String(sp.textContent || "") });
    }
  }

  let verdict = "", level = "unknown";
  const cleanText = (node) => {
    if (!node) return "";
    const clone = node.cloneNode(true);
    const junk = clone.querySelectorAll(".download-link");
    for (let z = 0; z < junk.length; z++) junk[z].remove();
    return String(clone.textContent || "").replace(/\\s+/g, " ").trim();
  };
  const alerts = document.querySelectorAll(".rst .el-alert");
  for (let a = 0; a < alerts.length; a++) {
    const el = alerts[a];
    const cls = String(el.className || "");
    if (cls.indexOf("--info") >= 0) continue;
    const text = cleanText(el.querySelector(".el-alert__description")) || cleanText(el.querySelector(".el-alert__title"));
    if (!text) continue;
    verdict = text;
    level = cls.indexOf("--error") >= 0 ? "ai" : cls.indexOf("--warning") >= 0 ? "suspect" : cls.indexOf("--success") >= 0 ? "human" : "unknown";
    break;
  }

  const submitted = typeof dp.txt === "string" ? dp.txt : typeof td.lastSubmitTxt === "string" ? td.lastSubmitTxt : "";
  let chars = submitted.length;
  if (!chars) { for (let j = 0; j < segments.length; j++) chars += String(segments[j].text || "").length; }
  let isExample = false;
  const examples = td.exampleData;
  if (submitted && examples && typeof examples === "object") {
    outer: for (const key in examples) {
      const item = examples[key];
      if (typeof item === "string") { if (item === submitted) { isExample = true; break; } continue; }
      if (!item || typeof item !== "object") continue;
      for (const field in item) { if (typeof item[field] === "string" && item[field] === submitted) { isExample = true; break outer; } }
    }
  }
  const processing = !!(dp.processing || rp.processing || td.processing);
  const remaining = typeof td.aiGenTxtRemainingCount === "number" && isFinite(td.aiGenTxtRemainingCount) ? td.aiGenTxtRemainingCount : null;
  const status = rawData && typeof rawData.status === "string" ? rawData.status : "";
  const hasResult = segments.length > 0 || verdict !== "" || status === "success";
  return {
    ready: true,
    hasResult,
    processing,
    verdict,
    level,
    aiRate,
    humanRate: pct(r0),
    aiGeneratedRate: pct(r1),
    suspectRate: pct(r2),
    segments,
    remaining,
    chars,
    isExample
  };
})()`;

const LEVELS: readonly ZhuqueVerdictLevel[] = ["ai", "suspect", "human", "unknown"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function percent(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

function level(value: unknown): ZhuqueVerdictLevel {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value)
    ? (value as ZhuqueVerdictLevel)
    : "unknown";
}

function segment(raw: unknown, index: number): ZhuqueSegment | null {
  if (!isRecord(raw)) return null;
  const label =
    typeof raw.label === "number" && Number.isFinite(raw.label) ? Math.trunc(raw.label) : -1;
  const confidence =
    typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
      ? Math.min(1, Math.max(0, raw.confidence))
      : 0;
  const order =
    typeof raw.order === "number" && Number.isFinite(raw.order) && raw.order > 0
      ? Math.trunc(raw.order)
      : index + 1;
  const body = text(raw.text, MAX_SEGMENT_TEXT);
  if (body.trim() === "" && label < 0) return null;
  return { order, label, level: level(raw.level), confidence, text: body };
}

/**
 * 把检测页回来的原始对象收窄成一份 `ZhuqueReport`。
 *
 * 远程页面给的东西一律按不可信处理：字段类型不对就落回安全默认值（0 / null / 空串），
 * 列表超长就截断，不是对象就回 `null`（调用方据此回「还没载入好」，而不是编一份读数）。
 */
export function sanitizeZhuqueReport(raw: unknown): ZhuqueReport | null {
  if (!isRecord(raw)) return null;
  const ready = raw.ready === true;
  const segments: ZhuqueSegment[] = [];
  if (Array.isArray(raw.segments)) {
    for (let i = 0; i < raw.segments.length && segments.length < MAX_SEGMENTS; i += 1) {
      const item = segment(raw.segments[i], i);
      if (item !== null) segments.push(item);
    }
  }
  const charsRaw = typeof raw.chars === "number" && Number.isFinite(raw.chars) ? raw.chars : 0;
  const remainingRaw =
    typeof raw.remaining === "number" && Number.isFinite(raw.remaining) ? raw.remaining : null;
  return {
    ready,
    hasResult: raw.hasResult === true,
    processing: raw.processing === true,
    verdict: text(raw.verdict, MAX_VERDICT_CHARS).trim(),
    level: level(raw.level),
    aiRate: percent(raw.aiRate),
    humanRate: percent(raw.humanRate),
    aiGeneratedRate: percent(raw.aiGeneratedRate),
    suspectRate: percent(raw.suspectRate),
    segments,
    remaining: remainingRaw === null ? null : Math.max(0, Math.trunc(remainingRaw)),
    chars: Math.max(0, Math.trunc(charsRaw)),
    isExample: raw.isExample === true
  };
}

/** 把一次探测的结果拼成回执（纯函数，单测直接喂原始对象）。 */
export function zhuqueReadResultOf(raw: unknown): ZhuqueReadResult {
  const report = sanitizeZhuqueReport(raw);
  if (report === null) {
    return { ok: false, message: "检测页还没载入好：稍等一下再读一次。", report: null };
  }
  return { ok: true, message: "", report };
}

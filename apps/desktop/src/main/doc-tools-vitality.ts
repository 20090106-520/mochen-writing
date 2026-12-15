import { assertSafeRelPath, readDocFile } from "@mochen/fs-store";
import {
  analyzeAiFlavor,
  densityOf,
  dialogueVoiceOf,
  styleDriftOf,
  textureOf,
  vitalityOf,
  type DensityReading,
  type DialogueVoiceReading,
  type DocRef,
  type StyleProfile,
  type TextureReading,
  type VitalityReading
} from "@mochen/contracts";
import type { ToolContext, ToolOutcome } from "@mochen/agent-runtime";

/**
 * `check_vitality` 的真身（2026-12-05）：写完自查用的**只读**读数。
 *
 * 【为什么单独一个文件】宿主 `doc-tools-host.ts` 贴着 800 行的行数预算（tools/check-source-line-budget.mjs），
 * 与 `doc-tools-search.ts` 同一种拆法：宿主只转交来源与参数，判据与措辞都住在这里。
 *
 * 【纪律：读数只作相对比较】活性三枚的真身是 contracts 的 `vitalityOf`（字串熵 / 句长突发度 / 字多样性），
 * 质感三枚的真身是 `textureOf`（段落长度突发度 / 模糊限定词密度 / 身体与数字锚点密度，2026-12-05 补），
 * 密度两枚的真身是 `densityOf`（解释性起手密度 / 交代性连接词密度，2026-12-05 补），
 * 声音两枚的真身是 `dialogueVoiceOf`（对白与叙述的句长差 / 对白里的书面连接词密度，2026-12-05 补）。
 * 本文件**不设任何及格线、不加权聚合成总分、不进退稿闸**——那三样都是编数。
 * 已知偏差照抄真身的说明：熵与多样性随文本变长而偏高，突发度与长度无关；
 * 模糊词与锚点密度随题材浮动大；密度两枚的分母是**引号外的叙述**（对白里的「所以／然后」是活人说话的样子），
 * 声音两枚的分母是**引号内的对白**（叙述里的书面连接词不算）。
 * 所以「与本书已完稿的对比」只给区间，并在回执里把偏差说给模型听。
 *
 * 【「最像机器的三处」不是新判据】它取自 `analyzeAiFlavor`（体检与退稿闸的同一份词表与起报线），
 * 按命中次数取前三，给出首次出现的那一行——模型要的是「哪一句」，不是一个数。
 */
export interface VitalityCheckDeps {
  root(): string | null;
  docs(): DocRef[];
  context(): ToolContext;
  /** 这本书自己的腔调常态（宿主已缓存；null = 还没有可比样本）。 */
  bookProfile(): Promise<StyleProfile | null>;
}

/** 每处命中给多少字：模型要认得出是哪一句，不是把整段摊开。 */
const SPOT_CHARS = 40;

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value : "";
}

function clip(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length <= SPOT_CHARS ? one : `${one.slice(0, SPOT_CHARS)}…`;
}

function number(value: number | null): string {
  return value === null ? "算不出（样本太短）" : String(value);
}

/** 一组读数里的区间；这一枚读数一份样本都没有时回 null（不在边界上编数）。 */
function range(values: readonly (number | null)[]): { low: number; high: number } | null {
  const real = values.filter((value): value is number => value !== null);
  if (real.length === 0) return null;
  return { low: Math.min(...real), high: Math.max(...real) };
}

function rangeText(label: string, values: readonly (number | null)[]): string | null {
  const span = range(values);
  if (span === null) return null;
  return span.low === span.high ? `${label} ${span.low}` : `${label} ${span.low}–${span.high}`;
}

function readingLines(
  reading: VitalityReading,
  texture: TextureReading,
  density: DensityReading,
  voice: DialogueVoiceReading
): string {
  return [
    `- 字串熵 ${number(reading.ngramEntropy)}（越大越不可预测）`,
    `- 句长突发度 ${number(reading.burstiness)}（越大越错落，-1 = 句句等长）`,
    `- 字多样性 ${number(reading.diversity)}`,
    `- 段落长度突发度 ${number(texture.paragraphBurstiness)}（越大越错落，-1 = 段段等长）`,
    `- 模糊限定词密度 ${number(texture.vaguePerThousand)}（每千字，越高越抽象）`,
    `- 身体与数字锚点密度 ${number(texture.anchorPerThousand)}（每千字，越高越具体）`,
    `- 解释性起手密度 ${number(density.explanatoryPerThousand)}（每千字叙述，越高越像在替读者把话说白）`,
    `- 交代性连接词密度 ${number(density.connectivePerThousand)}（每千字叙述，越高越像把每一步关系都铺出来）`,
    `- 对白与叙述句长差 ${number(voice.sentenceLengthGap)}（字，对白减叙述；越接近 0 越像同一个人在写）`,
    `- 对白书面连接词密度 ${number(voice.quotedWrittenPerThousand)}（每千字对白，越高越像叙述腔漏进人物嘴里）`
  ].join("\n");
}

/**
 * 量一段文字。不带 `text` 也不带 `doc` 就量当前章——写完自查最常见的就是「刚写的这一章」。
 * 路径一律过 `assertSafeRelPath`：这一枚虽然只读，仍不该让模型把书目录之外的文件名递进来。
 */
export async function runCheckVitality(
  deps: VitalityCheckDeps,
  args: Record<string, unknown>
): Promise<ToolOutcome> {
  const deny = (text: string): ToolOutcome => ({ ok: false, text, proposals: [] });

  const root = deps.root();
  if (root === null) return deny("尚未打开作品目录，没有可量的稿子。");

  const givenText = str(args, "text").trim();
  const rawDoc = str(args, "doc").trim();
  let label: string;
  let target: string;
  if (givenText !== "") {
    label = "你给的这段文字";
    target = givenText;
  } else {
    const wanted = rawDoc === "" ? (deps.context().docRelPath ?? "") : rawDoc;
    if (wanted === "") return deny("没有可量的稿子：给一段 text，或给一份 doc，或先选定当前章。");
    let doc: string;
    try {
      doc = assertSafeRelPath(wanted);
    } catch {
      return deny(`非法路径：${wanted}。必须用书内相对路径（如 chapters/01.md）。`);
    }
    const file = await readDocFile(root, doc).catch(() => null);
    if (file === null) return deny(`读不到 ${doc}，没有量。书名稿见 list_docs。`);
    label = doc;
    target = file.content;
  }

  if (target.trim() === "") return deny(`${label} 是空的，没有量。`);

  const reading = vitalityOf(target);
  const texture = textureOf(target);
  const density = densityOf(target);
  const voice = dialogueVoiceOf(target);
  const lines = [
    `【活性自查：${label}（${reading.charCount} 字）】`,
    "读数（只作相对比较，不是及格线）："
  ];
  lines.push(readingLines(reading, texture, density, voice));

  // 与本书已完稿正文同口径比一比：逐章各量一遍，给区间——不给「本书平均分」那种聚合数。
  const chapters = deps.docs().filter((doc) => doc.kind === "chapter" && doc.relPath !== label);
  const readings: VitalityReading[] = [];
  const textures: TextureReading[] = [];
  const densities: DensityReading[] = [];
  const voices: DialogueVoiceReading[] = [];
  for (const doc of chapters) {
    const file = await readDocFile(root, doc.relPath).catch(() => null);
    if (file !== null && file.content.trim() !== "") {
      readings.push(vitalityOf(file.content));
      textures.push(textureOf(file.content));
      densities.push(densityOf(file.content));
      voices.push(dialogueVoiceOf(file.content));
    }
  }
  if (readings.length > 0) {
    const rows = [
      rangeText(
        "字串熵",
        readings.map((one) => one.ngramEntropy)
      ),
      rangeText(
        "句长突发度",
        readings.map((one) => one.burstiness)
      ),
      rangeText(
        "字多样性",
        readings.map((one) => one.diversity)
      ),
      rangeText(
        "段落长度突发度",
        textures.map((one) => one.paragraphBurstiness)
      ),
      rangeText(
        "模糊限定词密度",
        textures.map((one) => one.vaguePerThousand)
      ),
      rangeText(
        "身体与数字锚点密度",
        textures.map((one) => one.anchorPerThousand)
      ),
      rangeText(
        "解释性起手密度",
        densities.map((one) => one.explanatoryPerThousand)
      ),
      rangeText(
        "交代性连接词密度",
        densities.map((one) => one.connectivePerThousand)
      ),
      rangeText(
        "对白与叙述句长差",
        voices.map((one) => one.sentenceLengthGap)
      ),
      rangeText(
        "对白书面连接词密度",
        voices.map((one) => one.quotedWrittenPerThousand)
      )
    ].filter((row): row is string => row !== null);
    lines.push(`本书已完稿正文（${readings.length} 章）同口径的区间：${rows.join("；")}。`);
    lines.push("（熵与多样性随文本变长而偏高，两边字数差得多时别硬比；突发度与长度无关。）");
    lines.push("（模糊词与锚点密度随题材浮动大，只和这本书自己的稿子比，别当及格线。）");
    lines.push(
      "（密度两枚只量引号外的叙述：对白里的「所以／然后」是活人说话的样子，量进去读数就跟着对白占比走。）"
    );
    lines.push(
      "（声音两枚只量引号内：句长差接近 0 说明对白和叙述是一个腔；书面连接词进了人物嘴里就是叙述腔漏进对白。）"
    );
  } else {
    lines.push("本书还没有别的完稿章节可对比，这一稿只有自己的读数。");
  }

  // 最像机器的三处：体检同一份词表与起报线，按命中次数取前三，给首次出现的那一行。
  const report = analyzeAiFlavor([target]);
  const spots = report.entries.slice(0, 3);
  if (spots.length === 0) {
    lines.push("最像机器的三处：这一稿没有命中任何起报线。");
  } else {
    lines.push("最像机器的三处（按命中次数）：");
    spots.forEach((entry, index) => {
      const where = entry.first.text === "" ? "" : `——首次出现在「${clip(entry.first.text)}」`;
      lines.push(`${index + 1}. ${entry.term} ×${entry.count}${where}`);
    });
  }

  // 不像你自己写的：这本书自己的腔调常态（与退稿信同一份 styleDriftOf）。没有可比样本就直说。
  const drift = styleDriftOf(await deps.bookProfile(), target);
  if (drift.checked && drift.items.length > 0) {
    const rows = drift.items
      .slice(0, 2)
      .map((item) => `${item.label} ${item.draft}（本书 ${item.base}）`);
    lines.push(`不像你自己写的：${rows.join("；")}。`);
  } else if (!drift.checked) {
    lines.push(`腔调对比：${drift.note}`);
  }

  lines.push("这些读数只用来比较两版稿子，改不改、改哪儿由你判断。");
  return { ok: true, text: lines.join("\n"), proposals: [] };
}

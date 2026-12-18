/**
 * 章末前情摘要（2026-11-17 spec 阶段 C.2）。
 *
 * 【为什么要它】前情提要怎么长期都靠「截上一章最后 400 字」：一章越写越长时，那 400 字往往只是
 * 一个场景的末梢，模型看不到这一章到底发生了什么，于是重复交代、忘掉钩子。摘要是一次短调用，
 * 把「谁做了什么、结果如何、留了什么钩子」压成事实句，随书写进 book.json。
 *
 * 【为什么失败回 null 不抛】摘要是锦上添花，不是主线：没有配置、超时、上游报错都只该让这一章
 * 继续走「截尾部原文」的老路，绝不能反过来挡住作者写作。
 */
import type { BookDigest, BookDigestArc, ProviderConfig } from "@mochen/contracts";
import { DIGEST_ARC_CHAPTERS, parseBookDigest, RECAP_MAX_CHARS } from "@mochen/contracts";
import { chatMessage, estimateTokens, streamChat, type ProviderFetch } from "@mochen/agent-runtime";
import type { ProviderSettings } from "./provider-settings.js";

/** 摘要调用最多等多久：它是后台旁路，不许吊着一整轮不放。 */
const RECAP_TIMEOUT_MS = 60_000;

/** 留给模型输出摘要的 token（300 字摘要 + 一点余量）。 */
const RECAP_RESERVED_TOKENS = 2048;

/** 系统指令固定：只写事实，不评价、不修饰。句子住这一处，测试也读它。 */
export const RECAP_SYSTEM_PROMPT =
  "你是长篇小说的资料助手。读一章正文，写一段不超过 300 字的事实摘要：" +
  "谁做了什么、结果如何、留下了什么钩子。只写事实，不评价、不修饰、不猜后续。" +
  "直接输出摘要正文，不要标题，不要客套。";

/**
 * 全书状态卡的系统指令（2026-11-20）。与摘要分开一次调用：
 * 摘要回答「这一章发生了什么」，状态卡回答「故事到哪儿了、谁现在什么处境」。
 * 输入只有上一份状态 + 本章摘要，不重读正文——这一步是压缩，不是再读一遍。
 */
export const DIGEST_SYSTEM_PROMPT =
  "你是长篇小说的资料助手。根据「上一份全书状态」和「刚写完这一章的摘要」，更新全书状态。" +
  "严格按下面要求的段落输出，不要别的内容：\n" +
  "【全书摘要】一句话说清故事推进到哪里（不超过 120 字）。\n" +
  "【人物状态】一行一人，格式「- 人名：身份/处境/目标/关系变化」；" +
  "只写主要人物，每人不超过 40 字，没有就留空。";

/**
 * 段摘要那一段指令（2026-11-26 分层记忆）。
 *
 * 【为什么要中间这一层】全书摘要只有一句话，装不下十章的推进；人物状态是「谁现在怎样」，
 * 不是「这一段发生了什么」。长书里模型最容易丢的正是中景：刚过去那几章的因果。
 * 只在调用方给了段范围时追加，老书/单章书不出现这第三段。
 */
export const DIGEST_ARC_INSTRUCTION =
  "在【人物状态】之后，再写一段【本段摘要】：压缩这一段（约十章的推进，谁完成了什么、局面怎么变），" +
  "不超过 240 字；不要在段摘要里重复段范围，不要重复人物状态，也不要猜后续。";

export interface ChapterRecapDeps {
  /** 与 agent-service 同一个实例：取启用中那条连接的地址、模型与密钥。 */
  settings: ProviderSettings;
  /** 同一个出网实现（生产里就是主进程那只 fetch）。 */
  fetchImpl: ProviderFetch;
}

export interface ChapterRecap {
  /** 一次短调用：给一章正文，回 ≤300 字的事实摘要；失败回 null（不抛）。 */
  summarize(input: { title: string; content: string }): Promise<string | null>;
  /**
   * 把「上一份全书状态 + 本章摘要」压成新状态卡（2026-11-20）。
   * 与摘要同一条后台通路：失败 / 无配置 / 解析不出都回 null，绝不抛。
   */
  digestize(input: {
    title: string;
    recap: string;
    previous: BookDigest | null;
    /**
     * 当前这一段（每十章一段）的归属（2026-11-26）。
     * 不给 = 不生成段摘要（老书、单章试写、章不在 chapterOrder 里时）。
     * `previous` 只在本段与上一份摘要同属一段时才有值；跨段时它是 null，模型从空白写起。
     */
    arc?: { range: string; previous: BookDigestArc | null };
  }): Promise<BookDigest | null>;
}

/**
 * 摘要队列要用的书操作（`BookService` 结构上天然满足，这里不反向依赖它的实现）。
 * 只声明用到的那三件：读当前书、读正文、只并回这一章的摘要。
 */
/**
 * 段范围文案（2026-11-26）：章序下标 →「第 1–10 章」。边界只由下标算，不看卷名。
 * 导出给测试用，确保「第 11 章起换段」这类边界能单测，不必起整条队列。
 */
export function arcRangeOf(index: number): string {
  const start = Math.floor(index / DIGEST_ARC_CHAPTERS) * DIGEST_ARC_CHAPTERS + 1;
  return `第 ${start}–${start + DIGEST_ARC_CHAPTERS - 1} 章`;
}

export interface RecapBook {
  current(): {
    docs: readonly { relPath: string; title: string; kind: string }[];
    meta: {
      digest?: BookDigest | undefined;
      /** 章序（2026-11-26 段摘要）：段边界由它算，不按卷名猜。 */
      chapterOrder?: readonly string[];
    };
  } | null;
  readDoc(relPath: string): Promise<{ content: string }>;
  /**
   * 只把这一章并进 `book.json`（2026-11-20 审计 R-4）。
   * 摘要生成要几十秒，期间用户可能改了书名/阶段：整份回写会把那次改动回滚。
   * 现取最新 meta 再补一格这件事住在 `BookService` 那一处（与用户保存共用写队列）。
   * 回执是落盘那一刻那本书的 id（跨书丢弃时 null）；队列不读它，推送装配（book-recap-wire）读。
   */
  mergeRecaps(relPath: string, text: string): Promise<string | null | void>;
  /** 只并回全书状态这一格（同一套「现取最新 meta 再补一格」的写队列）。 */
  mergeDigest(digest: BookDigest): Promise<void>;
}

export interface RecapQueue {
  /** 给刚写成的篇排队；同一篇在跑就跳过。永不抛、永不阻塞调用方。 */
  queue(relPaths: readonly string[]): void;
}

/**
 * 摘要的后台队列（agent-service 只调 `queue([relPath])`）：
 * 生成期间作者可能换书——只写回**此刻**那本书，且只并这一章，绝不覆盖别人刚改的摘要。
 */
export function createRecapQueue(deps: { book: RecapBook; recap: ChapterRecap }): RecapQueue {
  const running = new Set<string>();
  /**
   * 状态卡必须串行：两章几乎同时写完时，各自都拿「此刻」的 digest 当上一份，
   * 后写回的那份会把先写回的那份覆盖掉。串起来之后，第二次一定读到第一次的结果。
   */
  let digestChain: Promise<void> = Promise.resolve();

  function enqueueDigest(relPath: string, title: string, recap: string): void {
    digestChain = digestChain.then(async () => {
      try {
        const current = deps.book.current();
        const previous = current?.meta.digest ?? null;
        // 手动接管（2026-12-04）：用户在设置里存过这段记忆，后台就别再生成——
        // 既省一次模型调用，也不给「生成完再覆盖」留时间窗；交回自动更新会摘掉这个标记。
        if (previous?.manual === true) return;
        // 段归属现算：摘要生成要几十秒，期间改了章序/换了书都很正常。
        // 章不在章序里（被删/改名）就不编段范围——宁可没有这一段，也不要一段对不上号的摘要。
        const order = current?.meta.chapterOrder ?? [];
        const index = order.indexOf(relPath);
        const arc =
          index < 0
            ? undefined
            : {
                range: arcRangeOf(index),
                previous:
                  previous?.arc?.range === arcRangeOf(index) ? (previous?.arc ?? null) : null
              };
        const next = await deps.recap.digestize({
          title,
          recap,
          previous,
          ...(arc === undefined ? {} : { arc })
        });
        if (next !== null) await deps.book.mergeDigest(next);
      } catch (error) {
        // 状态卡同样是锦上添花：失败只留日志，不阻断下一章。
        console.warn(
          `[全书状态] ${title} 这次没做成：${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  }

  return {
    queue(relPaths: readonly string[]): void {
      for (const relPath of new Set(relPaths)) {
        if (running.has(relPath)) continue;
        running.add(relPath);
        void (async () => {
          try {
            const before = deps.book.current();
            if (before === null) return;
            const doc = before.docs.find((one) => one.relPath === relPath);
            // 章末摘要只给**章节正文**做（2026-12-18）：人物卡 / 大纲 / 设定 / 素材保存同样走
            // writeDoc，不筛掉的话每存一次设定就白花一次后台模型调用，还会往 book.json 的
            // recaps 里塞一条不是章的「前情」，在设置 → 记忆的「各章前情摘要」里露出来。
            // 文稿已不在清单里（刚被删/改名）同样不做——摘要没有可挂的章。
            if (doc === undefined || doc.kind !== "chapter") return;
            const title = doc.title;
            const read = await deps.book.readDoc(relPath);
            const text = await deps.recap.summarize({ title, content: read.content });
            if (text === null) return;
            // 只并这一格（审计 R-4）：此前是「取快照 → 整份回写」，摘要生成的那几十秒里
            // 用户改的书名/阶段/技能开关会被静默回滚。跨书判定也在 BookService 那一处。
            await deps.book.mergeRecaps(relPath, text);
            // 摘要落盘之后才更新状态卡：摘要失败时状态卡没有可信输入。
            enqueueDigest(relPath, title, text);
          } catch (error) {
            // 锦上添花：这一次没做成只留一行日志，下一章写盘时会再试。
            console.warn(
              `[章末摘要] ${relPath} 这次没做成：${error instanceof Error ? error.message : String(error)}`
            );
          } finally {
            running.delete(relPath);
          }
        })();
      }
    }
  };
}

/**
 * 正文超过窗口预算时先截尾部：留最近的进展，比留开头更接近「这一章结束时局面是什么样」。
 *
 * 口径与历史切片同源（token 估算都走 `estimateTokens`）：中文一字约一 token，其余四字符约一 token，
 * 所以「保留可用 token 数那么多个字符」是保守上限，不会算多。
 */
function fitChapterContent(content: string, config: ProviderConfig): string {
  const windowTokens = config.contextWindow ?? 64_000;
  const available = Math.max(
    0,
    windowTokens - estimateTokens(RECAP_SYSTEM_PROMPT) - RECAP_RESERVED_TOKENS
  );
  return available > 0 ? content.slice(-available) : "";
}

export function createChapterRecap(deps: ChapterRecapDeps): ChapterRecap {
  type Resolved = { config: ProviderConfig; apiKey: string };

  /**
   * 取一次配置：摘要与状态卡共用「后台杂活」这条通路（2026-11-20）。
   * 用户没指定杂活模型、或指定的那条坏了，`configFor` 自己会回退到主档案；
   * 这里只处理「真的全都没有」。
   */
  async function resolve(): Promise<Resolved | null> {
    return await deps.settings.configFor("utility");
  }

  /** 一次不带工具、不联网、不思考的短调用；上游失败回 null（不抛）。 */
  async function run(resolved: Resolved, system: string, user: string): Promise<string | null> {
    const signal = AbortSignal.timeout(RECAP_TIMEOUT_MS);
    let text = "";
    try {
      for await (const event of streamChat({
        fetchImpl: deps.fetchImpl,
        baseURL: resolved.config.baseURL,
        apiKey: resolved.apiKey,
        authHeader: resolved.config.authHeader,
        thinkingWire: resolved.config.thinkingWire,
        model: resolved.config.model,
        messages: [chatMessage("system", system), chatMessage("user", user)],
        tools: [],
        signal,
        // 摘要/状态卡是事实压缩，不要思考档，也不要联网——多一样都只是多一次不确定。
        thinkingLevel: "off",
        webSearchEnabled: false
      })) {
        if (event.kind === "text-delta") text += event.text;
        if (event.kind === "finish") break;
      }
    } catch {
      return null;
    }
    const trimmed = text.trim();
    return trimmed === "" ? null : trimmed;
  }

  return {
    async summarize({ title, content }): Promise<string | null> {
      if (content.trim() === "") return null;
      const resolved = await resolve();
      if (resolved === null) return null;
      const body = fitChapterContent(content, resolved.config);
      if (body.trim() === "") return null;
      const text = await run(
        resolved,
        RECAP_SYSTEM_PROMPT,
        `章节标题：${title}\n\n正文：\n${body}`
      );
      return text === null ? null : text.slice(0, RECAP_MAX_CHARS);
    },

    async digestize({ title, recap, previous, arc }): Promise<BookDigest | null> {
      if (recap.trim() === "") return null;
      const resolved = await resolve();
      if (resolved === null) return null;
      const previousText =
        previous === null
          ? "（还没有上一份，这是第一次生成。）"
          : `摘要：${previous.summary}\n人物：\n${previous.cast === "" ? "（空）" : previous.cast}`;
      // 段摘要（2026-11-26）：只在调用方给出段归属时追加第三段与段上下文；
      // 老书/单章书仍走原来的两段 prompt，一个字都不变。
      const arcText =
        arc === undefined
          ? ""
          : `\n本段：${arc.range}（本章是这一段里的最新一章）\n` +
            `本段已有的摘要：${arc.previous?.summary ?? "（这一段还没有摘要，从头写。）"}`;
      const text = await run(
        resolved,
        arc === undefined
          ? DIGEST_SYSTEM_PROMPT
          : `${DIGEST_SYSTEM_PROMPT}\n${DIGEST_ARC_INSTRUCTION}`,
        `上一份全书状态：\n${previousText}${arcText}\n\n本章标题：${title}\n本章摘要：\n${recap}`
      );
      if (text === null) return null;
      // 解析判据只住 contracts 的 parseBookDigest：截断也在那边，这里不另写一份。
      const next = parseBookDigest(text, arc?.range);
      // 模型偶尔会漏掉第三段：同段已有摘要就沿用旧的，别把这一段的中景清零。
      // 跨段（arc.previous 为 null）不沿用——那是上一段的内容，带过来就是错。
      if (next !== null && arc !== undefined && next.arc === undefined && arc.previous !== null)
        return { ...next, arc: arc.previous };
      return next;
    }
  };
}

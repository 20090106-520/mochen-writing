/**
 * 听稿（2026-11-26）：把正文切成语义句子，交给系统语音念。
 *
 * 【为什么按句切、不靠 boundary 事件】Chromium 的 `speechSynthesis` 在 Windows 上
 * 不保证按时吐 `boundary`（真机上常常只有 onstart/onend）。靠 boundary 驱动高亮，
 * 表现就是「文字不动、声音在走」。切句后由我们自己逐句 speak、拿到 onend 再进下一句，
 * 高亮与声音就永远同拍；代价是句子之间会有一瞬停顿，恰好是朗读该有的气口。
 *
 * 【为什么先洗一遍 markdown】`#`、`**`、链接括号都会被当成字符念出来；
 * 这是给耳朵听的稿子，不是给眼睛看的源码。
 */

/** 一句最多多少字：再长就按逗号续切，避免一口气念不完、也避免高亮跳得太粗。 */
export const SPEECH_SENTENCE_MAX_CHARS = 120;

/** 语速档：与常见有声书播放器一致，不做无级滑杆（那需要每次重启当前句）。 */
export const READ_RATES = [0.8, 1, 1.2, 1.5] as const;

export type ReadAloudState = "idle" | "playing" | "paused" | "unsupported" | "error";

export interface SpeechHandlers {
  onEnd(): void;
  onError(reason: string): void;
}

/**
 * 朗读引擎的最小接口。真身是系统 `speechSynthesis`；测试里换一枚记录调用的替身，
 * 于是「暂停、跳句、读完收尾」这些状态机行为可以脱离浏览器验。
 */
export interface SpeechVoice {
  speak(text: string, rate: number, handlers: SpeechHandlers): void;
  cancel(): void;
  pause(): void;
  resume(): void;
}

/** 中文优先：Windows 上常同时装了英文与中文语音，挑错就会用英文腔念汉字。 */
export function pickChineseVoice<T extends { lang: string }>(voices: readonly T[]): T | null {
  let fallback: T | null = null;
  for (const voice of voices) {
    const lang = voice.lang.toLowerCase().replace("_", "-");
    if (lang === "zh-cn" || lang === "zh-hans-cn") return voice;
    if (lang.startsWith("zh")) fallback ??= voice;
  }
  return fallback;
}

/**
 * 把 markdown 洗成「耳朵能听懂」的连续文本：代码块整段跳过（那不是小说正文），
 * 图片与链接只留可读的那一半，标题/引用/列表记号剥掉，强调符号不念。
 */
export function speechTextOf(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/```[\s\S]*?```/g, "\n")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "\n")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*(?:[-+*]|\d+[.)、])\s+/gm, "")
    .replace(/[*_~]/g, "")
    .trim();
}

/** 超长的一句按逗号续切；连逗号都没有就硬切，保证每段不超过上限。 */
function chunkLongSentence(sentence: string): string[] {
  if (Array.from(sentence).length <= SPEECH_SENTENCE_MAX_CHARS) return [sentence];
  const pieces = sentence.split(/(?<=[，、,：:])\s*/u);
  const out: string[] = [];
  let rest = "";
  for (const piece of pieces) {
    const next = rest + piece;
    if (Array.from(next).length <= SPEECH_SENTENCE_MAX_CHARS) {
      rest = next;
      continue;
    }
    if (rest !== "") out.push(rest.trim());
    rest = piece;
  }
  if (rest !== "") out.push(rest.trim());
  return out.flatMap((piece) => {
    if (Array.from(piece).length <= SPEECH_SENTENCE_MAX_CHARS) return [piece];
    const chars = Array.from(piece);
    const chunks: string[] = [];
    for (let at = 0; at < chars.length; at += SPEECH_SENTENCE_MAX_CHARS)
      chunks.push(chars.slice(at, at + SPEECH_SENTENCE_MAX_CHARS).join(""));
    return chunks;
  });
}

/**
 * 切句判据：句末标点、换行都算边界；纯标点/空白段丢掉（念不出来，只会让高亮空跳）。
 * 返回的是已 trim 的句子，顺序即朗读顺序。
 */
export function splitSpeechSentences(markdown: string): string[] {
  const text = speechTextOf(markdown);
  if (text === "") return [];
  return text
    .split(/(?<=[。！？!?；;…])\s*|\n+/u)
    .map((one) => one.trim())
    .filter((one) => /[\p{L}\p{N}]/u.test(one))
    .flatMap(chunkLongSentence)
    .filter((one) => one !== "");
}

/** 面板顶部那句状态：所有中文文案只住这一处，组件不再抄第二份。 */
export function readAloudStatus(input: {
  state: ReadAloudState;
  index: number;
  total: number;
  finished: boolean;
  message: string;
}): string {
  if (input.state === "unsupported" || input.state === "error") return input.message;
  if (input.total === 0) return "这篇还没有正文可读。";
  if (input.state === "paused") return "已暂停";
  if (input.state === "playing")
    return `正在读第 ${Math.max(input.index + 1, 1)} / ${input.total} 句`;
  if (input.finished) return "已读完";
  return "按播放开始朗读";
}

/**
 * 真机引擎。`speak` 只负责把一段文本交出去；逐句推进由 useReadAloud 管，
 * 于是 cancel 之后旧句的 onend 晚到也不会把新句顶掉（调用方用世代号挡住）。
 */
export function browserSpeechVoice(): SpeechVoice | null {
  const synth = globalThis.speechSynthesis as SpeechSynthesis | undefined;
  if (synth === undefined || typeof SpeechSynthesisUtterance === "undefined") return null;
  return {
    speak(text, rate, handlers) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "zh-CN";
      utterance.rate = rate;
      const voice = pickChineseVoice(synth.getVoices());
      if (voice !== null) utterance.voice = voice;
      utterance.onend = () => handlers.onEnd();
      utterance.onerror = (event) => {
        // 我们自己 cancel 时也会走到这里；那不是故障，不报错（世代号已让这一句作废）。
        if (event.error === "interrupted" || event.error === "canceled") return;
        handlers.onError(`朗读没成功：${event.error}`);
      };
      synth.speak(utterance);
    },
    cancel: () => synth.cancel(),
    pause: () => synth.pause(),
    resume: () => synth.resume()
  };
}

import { computed, ref } from "vue";
import {
  browserSpeechVoice,
  READ_RATES,
  readAloudStatus,
  splitSpeechSentences,
  type ReadAloudState,
  type SpeechVoice
} from "../utils/read-aloud";

const UNSUPPORTED = "这台机器没有可用的朗读声音：系统里没有装中文语音，或当前环境不支持语音合成。";
const EMPTY = "这篇还没有正文可读。";

/**
 * 听稿状态机（2026-11-26）。**逐句自己推进**，不依赖 `boundary`：
 * speak 当前句 → onend → speak 下一句；暂停/继续交给系统引擎，跳句则 cancel 后从目标句重来。
 *
 * 【世代号 turn 为什么必须有】`cancel()` 之后旧句的 onend/onerror 仍可能晚到一拍。
 * 没有世代号，那一拍会把「已经跳到的第三句」当成「第一句读完了」再推一句，声音就跳着走。
 * 每次 speak / stop 都 +1；回调里先比对，不是自己这一代就整段丢弃。
 */
function clampRate(next: number): number {
  return Math.min(Math.max(next, 0.5), 2);
}

export function useReadAloud(options: {
  text: () => string;
  /** 上次用的语速：面板一打开就停在那一档，不必再点一次。 */
  initialRate?: number;
  /** 测试注入用；不传 = 真机 speechSynthesis（不可用时状态直接是 unsupported）。 */
  voice?: SpeechVoice | null;
}) {
  const engine = options.voice === undefined ? browserSpeechVoice() : options.voice;
  const supported = engine !== null;
  const sentences = ref<string[]>([]);
  const index = ref(-1);
  const state = ref<ReadAloudState>(supported ? "idle" : "unsupported");
  const rate = ref<number>(clampRate(options.initialRate ?? 1));
  const message = ref(supported ? "" : UNSUPPORTED);
  const finished = ref(false);
  let loadedText = "";
  let turn = 0;

  const current = computed(() => sentences.value[index.value] ?? "");
  const total = computed(() => sentences.value.length);
  const status = computed(() =>
    readAloudStatus({
      state: state.value,
      index: index.value,
      total: total.value,
      finished: finished.value,
      message: message.value
    })
  );

  /**
   * 只装句子、不出声：面板一打开就能看见稿子，按播放才开口。
   * `startAt` 给「上次读到的那句」用：高亮停在它上面，播放也从它开始，但绝不自动出声。
   */
  function load(startAt = -1): void {
    const text = options.text();
    loadedText = text;
    sentences.value = splitSpeechSentences(text);
    const resumable = supported && startAt >= 0 && startAt < sentences.value.length;
    index.value = resumable ? startAt : -1;
    finished.value = false;
    if (!supported) {
      state.value = "unsupported";
      message.value = UNSUPPORTED;
      return;
    }
    state.value = "idle";
    message.value = sentences.value.length === 0 ? EMPTY : "";
  }

  function speakAt(at: number): void {
    if (!supported) return;
    const sentence = sentences.value[at];
    if (sentence === undefined) return;
    index.value = at;
    finished.value = false;
    state.value = "playing";
    message.value = "";
    const my = ++turn;
    // cancel 之后立刻 speak 在 Chromium 上偶发被吞掉；让出一拍再交，稳定得多。
    globalThis.setTimeout(() => {
      if (my !== turn) return;
      try {
        engine.speak(sentence, rate.value, {
          onEnd: () => {
            if (my !== turn) return;
            if (at + 1 < sentences.value.length) {
              speakAt(at + 1);
            } else {
              state.value = "idle";
              finished.value = true;
            }
          },
          onError: (reason) => {
            if (my !== turn) return;
            state.value = "error";
            message.value = reason;
          }
        });
      } catch (error) {
        state.value = "error";
        message.value = `朗读没成功：${error instanceof Error ? error.message : String(error)}`;
      }
    }, 0);
  }

  function ensureLoaded(): void {
    if (sentences.value.length === 0 || loadedText !== options.text()) load();
  }

  /** 播放 / 暂停 / 继续，一颗按钮三态（面板只绑这一条）。 */
  function toggle(): void {
    if (!supported) {
      state.value = "unsupported";
      message.value = UNSUPPORTED;
      return;
    }
    if (state.value === "playing") {
      engine.pause();
      state.value = "paused";
      return;
    }
    if (state.value === "paused") {
      engine.resume();
      state.value = "playing";
      return;
    }
    ensureLoaded();
    if (sentences.value.length === 0) return;
    speakAt(finished.value || index.value < 0 ? 0 : index.value);
  }

  /** 点列表里的任一句：从这句重读（暂停中也一样，等同「跳到这里继续」）。 */
  function jump(at: number): void {
    if (!supported) return;
    ensureLoaded();
    if (sentences.value.length === 0) return;
    const clamped = Math.min(Math.max(at, 0), sentences.value.length - 1);
    speakAt(clamped);
  }

  function next(): void {
    jump(index.value + 1);
  }

  function prev(): void {
    jump(index.value - 1);
  }

  /** 语速：正在读时从当前句重来（系统引擎不支持中途改速，只能重启这一句）。 */
  function setRate(next: number): void {
    const safe = clampRate(next);
    rate.value = safe;
    if (state.value === "playing" && index.value >= 0) speakAt(index.value);
  }

  function stop(): void {
    turn += 1;
    engine?.cancel();
    state.value = supported ? "idle" : "unsupported";
    index.value = -1;
    finished.value = false;
    message.value = supported ? "" : UNSUPPORTED;
  }

  /** 卸载 / 关面板时调：不 cancel 的话，声音会继续念一个已经看不见的浮层。 */
  function dispose(): void {
    stop();
  }

  return {
    supported,
    sentences,
    index,
    state,
    rate,
    message,
    finished,
    current,
    total,
    status,
    rates: READ_RATES,
    load,
    toggle,
    jump,
    next,
    prev,
    setRate,
    stop,
    dispose
  };
}

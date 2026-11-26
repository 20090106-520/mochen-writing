import { afterEach, describe, expect, it, vi } from "vitest";
import { useReadAloud } from "./useReadAloud";
import type { SpeechHandlers, SpeechVoice } from "../utils/read-aloud";

interface Spoken {
  text: string;
  rate: number;
  handlers: SpeechHandlers;
}

interface Fake {
  voice: SpeechVoice;
  spoken: Spoken[];
  pauses: number;
  resumes: number;
}

function fakeVoice(): Fake {
  const spoken: Spoken[] = [];
  const counters = { pauses: 0, resumes: 0 };
  const voice: SpeechVoice = {
    speak(text, rate, handlers) {
      spoken.push({ text, rate, handlers });
    },
    cancel: () => {},
    pause: () => {
      counters.pauses += 1;
    },
    resume: () => {
      counters.resumes += 1;
    }
  };
  return {
    voice,
    spoken,
    get pauses() {
      return counters.pauses;
    },
    get resumes() {
      return counters.resumes;
    }
  };
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

describe("useReadAloud：逐句推进的状态机（2026-11-26）", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("load 只装句子不出声；播放从第一句开始，读完自动收尾", async () => {
    vi.useFakeTimers();
    const fake = fakeVoice();
    const read = useReadAloud({ text: () => "第一句。第二句。", voice: fake.voice });
    read.load();
    expect(read.sentences.value).toEqual(["第一句。", "第二句。"]);
    expect(fake.spoken).toHaveLength(0);

    read.toggle();
    await flush();
    expect(fake.spoken[0]?.text).toBe("第一句。");
    expect(read.state.value).toBe("playing");

    fake.spoken[0]!.handlers.onEnd();
    await flush();
    expect(fake.spoken[1]?.text).toBe("第二句。");

    fake.spoken[1]!.handlers.onEnd();
    expect(read.state.value).toBe("idle");
    expect(read.finished.value).toBe(true);
    expect(read.status.value).toBe("已读完");

    // 读完后再按播放：从头再来，而不是停在最后一句。
    read.toggle();
    await flush();
    expect(fake.spoken[2]?.text).toBe("第一句。");
  });

  it("播放中再按是暂停，暂停中再按是继续；都不重启当前句", async () => {
    vi.useFakeTimers();
    const fake = fakeVoice();
    const read = useReadAloud({ text: () => "一句。", voice: fake.voice });
    read.load();
    read.toggle();
    await flush();
    read.toggle();
    expect(fake.pauses).toBe(1);
    expect(read.state.value).toBe("paused");
    read.toggle();
    expect(fake.resumes).toBe(1);
    expect(read.state.value).toBe("playing");
    expect(fake.spoken).toHaveLength(1);
  });

  it("跳句先 cancel 再念目标句；旧句晚到的 onEnd 被世代号丢弃", async () => {
    vi.useFakeTimers();
    const fake = fakeVoice();
    const read = useReadAloud({ text: () => "一。二。三。", voice: fake.voice });
    read.load();
    read.toggle();
    await flush();
    const old = fake.spoken[0]!;

    read.jump(2);
    await flush();
    expect(fake.spoken[1]?.text).toBe("三。");
    expect(read.index.value).toBe(2);

    old.handlers.onEnd();
    await flush();
    // 旧句的回调若没被挡住，这里会再冒出一条「二。」把「三。」顶掉。
    expect(fake.spoken).toHaveLength(2);
    expect(read.index.value).toBe(2);
  });

  it("语速胶囊任意切换：下一次开口用它；正在读时从当前句按新语速重来", async () => {
    vi.useFakeTimers();
    const fake = fakeVoice();
    const read = useReadAloud({ text: () => "一。二。", voice: fake.voice });
    read.load();
    read.setRate(1.5);
    read.toggle();
    await flush();
    expect(fake.spoken[0]?.rate).toBe(1.5);
    read.setRate(0.8);
    await flush();
    expect(fake.spoken[1]?.text).toBe("一。");
    expect(fake.spoken[1]?.rate).toBe(0.8);
  });

  it("load 可以停在记住的那一句：只高亮不出声，按播放从那句开始", async () => {
    vi.useFakeTimers();
    const fake = fakeVoice();
    const read = useReadAloud({ text: () => "一。二。三。", voice: fake.voice });
    read.load(2);
    expect(read.index.value).toBe(2);
    expect(fake.spoken).toHaveLength(0);
    read.toggle();
    await flush();
    expect(fake.spoken[0]?.text).toBe("三。");
  });

  it("越界的记住位置不冒充：退回从第一句开始；初始语速照记忆来", async () => {
    vi.useFakeTimers();
    const fake = fakeVoice();
    const read = useReadAloud({ text: () => "一。二。", voice: fake.voice, initialRate: 1.5 });
    read.load(99);
    expect(read.index.value).toBe(-1);
    read.toggle();
    await flush();
    expect(fake.spoken[0]?.text).toBe("一。");
    expect(fake.spoken[0]?.rate).toBe(1.5);
  });

  it("没有朗读声音：状态直接是不支持，按播放也不发请求", () => {
    const read = useReadAloud({ text: () => "一句。", voice: null });
    read.load();
    expect(read.state.value).toBe("unsupported");
    expect(read.status.value).toContain("没有可用的朗读声音");
    read.toggle();
    expect(read.state.value).toBe("unsupported");
  });

  it("空稿：句子为空，状态说清没正文可读", () => {
    const read = useReadAloud({ text: () => "  \n ", voice: fakeVoice().voice });
    read.load();
    expect(read.sentences.value).toEqual([]);
    expect(read.status.value).toBe("这篇还没有正文可读。");
    read.toggle();
    expect(read.state.value).toBe("idle");
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  BOOT_CURTAIN_MS,
  BOOT_PLAYED_DAY_KEY,
  BOOT_PLAYED_KEY,
  BOOT_POLICY_KEY,
  BOOT_REVEAL_MS,
  BOOT_SOUND_KEY,
  BOOT_STEPS,
  BOOT_WASH_MS,
  bootDayStamp,
  bootPolicy,
  bootShouldPlay,
  bootSoundEnabled,
  formatClock,
  markBootPlayed,
  pad2,
  progressAt,
  saveBootPolicy,
  setBootSoundEnabled,
  stepStartMs,
  totalBootMs
} from "./boot-splash";

function memoryStorage(seed: Record<string, string> = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    dump: () => Object.fromEntries(map)
  };
}

describe("墨宸开机序列 · 文案与时序", () => {
  it("六步都在，标题与英文副标题都不重复、都不为空", () => {
    expect(BOOT_STEPS).toHaveLength(6);
    for (const [i, step] of BOOT_STEPS.entries()) {
      expect(step.title.trim(), `第 ${i + 1} 步没标题`).not.toBe("");
      expect(step.latin.trim(), `第 ${i + 1} 步没英文副标题`).not.toBe("");
      expect(step.status.trim(), `第 ${i + 1} 步没状态行`).not.toBe("");
      expect(step.holdMs, `第 ${i + 1} 步停留时长不是正数`).toBeGreaterThan(0);
    }
    expect(new Set(BOOT_STEPS.map((step) => step.title)).size).toBe(BOOT_STEPS.length);
    expect(new Set(BOOT_STEPS.map((step) => step.latin)).size).toBe(BOOT_STEPS.length);
  });

  it("最后一步是欢迎语，且收在「创作」这个身份上", () => {
    const last = BOOT_STEPS.at(-1);
    expect(last?.title).toContain("欢迎");
    expect(last?.latin).toBe("WELCOME, CREATOR");
  });

  it("时间线严格递增：第 0 步在黑幕与洗白之后，总时长把揭幕也算进去", () => {
    expect(stepStartMs(0)).toBe(BOOT_CURTAIN_MS + BOOT_WASH_MS);
    for (let i = 1; i < BOOT_STEPS.length; i += 1) {
      expect(stepStartMs(i), `第 ${i} 步没有排在第 ${i - 1} 步之后`).toBeGreaterThan(
        stepStartMs(i - 1)
      );
    }
    expect(totalBootMs()).toBe(stepStartMs(BOOT_STEPS.length) + BOOT_REVEAL_MS);
    // 一段开机动画压到十秒以上就没人愿意看；这里把上限钉住，改时长会先撞这条。
    expect(totalBootMs()).toBeLessThanOrEqual(8000);
  });

  it("进度与两位补零：首步不是 0，末步正好满格", () => {
    expect(progressAt(0)).toBeCloseTo(1 / 6);
    expect(progressAt(BOOT_STEPS.length - 1)).toBe(1);
    expect(progressAt(-3)).toBe(0);
    expect(progressAt(99)).toBe(1);
    expect(pad2(1)).toBe("01");
    expect(pad2(12)).toBe("12");
  });

  it("左上角时钟按本地时间补零", () => {
    expect(formatClock(new Date(2026, 11, 14, 9, 5, 3))).toBe("09:05:03");
  });
});

describe("墨宸开机序列 · 播不播", () => {
  it("没播过就播；这次会话播过就不播", () => {
    const storage = memoryStorage();
    expect(bootShouldPlay(storage, false)).toBe(true);
    markBootPlayed(storage);
    expect(storage.dump()[BOOT_PLAYED_KEY]).toBe("1");
    expect(bootShouldPlay(storage, false)).toBe(false);
  });

  it("系统开了减少动态效果：一次都不播（它不是内容，是装饰）", () => {
    expect(bootShouldPlay(memoryStorage(), true)).toBe(false);
  });

  it("存储不可用：按没播过处理，且记账失败不抛", () => {
    expect(bootShouldPlay(null, false)).toBe(true);
    expect(() => markBootPlayed(null)).not.toThrow();
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      }
    };
    expect(bootShouldPlay(broken, false)).toBe(true);
    expect(() => markBootPlayed(broken)).not.toThrow();
  });

  it("读存储只问那一个键，不读别的东西", () => {
    const getItem = vi.fn(() => null);
    expect(bootShouldPlay({ getItem }, false)).toBe(true);
    expect(getItem).toHaveBeenCalledWith(BOOT_PLAYED_KEY);
  });
});

describe("墨宸开机序列 · 播放策略", () => {
  /* 2026-12-14：八秒片头第一遍是仪式感，第三十遍就是门槛。此前唯一退路是打开
     「减少动效」——那会把全仓动效一起关掉，代价不对等。 */
  it("默认是「每次启动」；认不出的值也回默认，不会变成「不播」", () => {
    expect(bootPolicy(memoryStorage())).toBe("session");
    expect(bootPolicy(memoryStorage({ [BOOT_POLICY_KEY]: "weekly" }))).toBe("session");
    expect(bootPolicy(null)).toBe("session");
  });

  it("关闭：没播过也不播，且记在长期偏好里", () => {
    const pref = memoryStorage();
    saveBootPolicy(pref, "off");
    expect(bootPolicy(pref)).toBe("off");
    expect(bootShouldPlay(memoryStorage(), false, "off", pref)).toBe(false);
  });

  it("每天第一次：当天播过就不播，换一天照播", () => {
    const pref = memoryStorage({ [BOOT_POLICY_KEY]: "daily" });
    const morning = new Date(2026, 11, 14, 9, 30);
    const evening = new Date(2026, 11, 14, 23, 50);
    const tomorrow = new Date(2026, 11, 15, 0, 5);

    expect(bootShouldPlay(memoryStorage(), false, "daily", pref, morning)).toBe(true);
    markBootPlayed(memoryStorage(), pref, morning);
    // 日账存的是当天日期戳，不是布尔：跨天判据只能靠它，存 "1" 就永远不再播了。
    expect(pref.dump()[BOOT_PLAYED_DAY_KEY]).toBe("2026-12-14");
    // 同一天再开（哪怕过了十四小时、换了新的会话账）都不重播
    expect(bootShouldPlay(memoryStorage(), false, "daily", pref, evening)).toBe(false);
    // 跨天照播：日账只比日期，不比时刻
    expect(bootShouldPlay(memoryStorage(), false, "daily", pref, tomorrow)).toBe(true);
  });

  it("系统「减少动态效果」优先级最高：三档里任何一档都不播", () => {
    for (const policy of ["session", "daily", "off"] as const) {
      expect(bootShouldPlay(memoryStorage(), true, policy, memoryStorage())).toBe(false);
    }
  });

  it("存储不可用或抛错：策略回默认，判据按「没播过」，记账不抛", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      }
    };
    expect(bootPolicy(broken)).toBe("session");
    expect(() => saveBootPolicy(broken, "daily")).not.toThrow();
    expect(bootShouldPlay(broken, false, "daily", broken)).toBe(true);
    expect(() => markBootPlayed(broken, broken)).not.toThrow();
  });

  it("日期戳按本地时间补零：1 月 2 日不是 2026-1-2", () => {
    expect(bootDayStamp(new Date(2026, 0, 2, 8, 0))).toBe("2026-01-02");
  });
});

describe("墨宸开机序列 · 音效偏好", () => {
  /* 原先这枚开关只是组件里的一个 ref：关掉只在这一次生效，下次开机照响。
     用户按了 OFF 却还被响一遍，等于开关是假的 —— 所以它必须落进长期存储，
     而且不能和「这次会话播过了」共用一个 storage（那是会话账，重载就该重来）。 */
  it("默认是响；按过 OFF 之后一直是静音", () => {
    const pref = memoryStorage();
    expect(bootSoundEnabled(pref)).toBe(true);
    setBootSoundEnabled(pref, false);
    expect(pref.dump()[BOOT_SOUND_KEY]).toBe("0");
    expect(bootSoundEnabled(pref)).toBe(false);
    setBootSoundEnabled(pref, true);
    expect(bootSoundEnabled(pref)).toBe(true);
  });

  it("与「播过没有」不共键：清了会话账不会把音效偏好带回默认", () => {
    const pref = memoryStorage({ [BOOT_SOUND_KEY]: "0" });
    expect(bootShouldPlay(pref, false)).toBe(true);
    markBootPlayed(pref);
    expect(bootSoundEnabled(pref)).toBe(false);
  });

  it("存储不可用或抛错：按默认响处理，写失败也不抛", () => {
    expect(bootSoundEnabled(null)).toBe(true);
    expect(() => setBootSoundEnabled(null, false)).not.toThrow();
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      }
    };
    expect(bootSoundEnabled(broken)).toBe(true);
    expect(() => setBootSoundEnabled(broken, false)).not.toThrow();
  });
});

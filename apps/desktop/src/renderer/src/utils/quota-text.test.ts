import { describe, expect, it } from "vitest";
import type { QuotaResult } from "@mochen/contracts";
import { quotaViewOf } from "./quota-text";

const CHECKED_AT = "2026-12-05T00:00:00.000Z";

function ok(over: Partial<Extract<QuotaResult, { state: "ok" }>> = {}): QuotaResult {
  return {
    state: "ok",
    remaining: 12.34,
    total: 20,
    used: 7.66,
    currency: "USD",
    source: "user/balance",
    checkedAt: CHECKED_AT,
    ...over
  };
}

describe("quotaViewOf · 额度摆成一行字", () => {
  it("没查过与正在查是两种说法，不摆数字", () => {
    expect(quotaViewOf(null, false)).toMatchObject({ text: "未获取", muted: true });
    expect(quotaViewOf(null, true)).toMatchObject({ text: "查询中…", muted: true });
  });

  it("没接口与没拉通分别摆各自的理由，不压成同一个字", () => {
    const unsupported = quotaViewOf(
      { state: "unsupported", reason: "这家没有额度接口。", checkedAt: CHECKED_AT },
      false
    );
    expect(unsupported).toMatchObject({ text: "无接口", muted: true });
    expect(unsupported.hint).toBe("这家没有额度接口。");

    const unreachable = quotaViewOf(
      { state: "unreachable", reason: "密钥不对。", checkedAt: CHECKED_AT },
      false
    );
    expect(unreachable).toMatchObject({ text: "未获取", muted: true });
    expect(unreachable.hint).toBe("密钥不对。");
  });

  it("拿到数字就摆剩余/共/已用，并带货币符号", () => {
    const view = quotaViewOf(ok(), false);
    expect(view.text).toBe("剩余 $12.34 · 共 $20 · 已用 $7.66");
    expect(view.muted).toBe(false);
    expect(view.hint).toContain("user/balance");
  });

  /** 本功能最不能犯的错：把「读不到」显示成 0，用户会以为钱花光了。 */
  it("remaining 为 null 时摆「未知」而不是 0", () => {
    const view = quotaViewOf(ok({ remaining: null }), false);
    expect(view.text).toContain("剩余 未知");
    // 只看「剩余」那一段：它不能出现任何数字（总额/已用里的 0 是合法的）。
    expect(view.text.split(" · ")[0]).toBe("剩余 未知");
    expect(view.muted).toBe(true);
  });

  it("人民币按 ¥ 摆，未知币种不硬套符号", () => {
    expect(quotaViewOf(ok({ currency: "CNY", remaining: 5 }), false).text).toContain("¥5");
    expect(quotaViewOf(ok({ currency: "EUR", remaining: 5 }), false).text).toContain("EUR 5");
  });

  it("整数金额不带小数位，非整数保留两位", () => {
    expect(quotaViewOf(ok({ remaining: 8 }), false).text).toContain("剩余 $8 ");
    expect(quotaViewOf(ok({ remaining: 8.5 }), false).text).toContain("剩余 $8.50");
  });
});

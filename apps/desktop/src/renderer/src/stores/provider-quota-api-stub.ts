import type { RendererApi } from "@mochen/contracts";

/**
 * 「拉模型额度」通道的「不许被调到」桩（2026-12-05）。
 *
 * 各 store 用例的假 `window.mochen` 必须逐条实现 RendererApi；这一条与它们要测的路径无关，
 * 所以抽一份共享桩（与 unusedApiStub 同一款）：谁真在用例里拉额度，就当场喊出来，
 * 而不是静默回一个假数字——假额度会让「额度显示对不对」这件事在用例里永远测不出来。
 */
export const providerQuotaApiStub = {
  providerQuota: async () => {
    throw new Error("这条用例不该拉模型额度");
  }
} satisfies Pick<RendererApi, "providerQuota">;

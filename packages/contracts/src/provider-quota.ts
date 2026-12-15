/**
 * 模型额度（剩余额度）回执（2026-12-05）。
 *
 * 【为什么单开一份而不是塞进 provider.ts】provider.ts 已经贴到 800 行预算，
 * 而额度是「只读、只出网、形状与 VerifyResult 完全不同」的一族，拆出来才不挤压既有契约。
 *
 * 【为什么不压成布尔】额度拉取有三种完全不同的失败，各自对应用户不同的动作：
 * - `unsupported`：这家压根没有额度接口（实测 teleai 全 404）——用户该去控制台看，不是我们坏了；
 * - `unreachable`：地址/密钥/网络这一环没通——与模型列表拉取同一族原因；
 * - `ok`：真拿到数字了。**没有就如实说没有**，绝不拿 0 当「额度为零」报上去。
 *
 * 【为什么带 source】同一份额度数字来自哪个端点是用户判断可信度的唯一依据：
 * 「控制台口径」与「接口口径」对不上时，界面要能说出这个数是从哪条路来的。
 */
export type QuotaResult =
  | {
      state: "ok";
      /** 剩余额度。单位见 currency；拿不到精确剩余时回退成 null（不猜）。 */
      remaining: number | null;
      /** 总额度（上限）；这家不提供上限时为 null。 */
      total: number | null;
      /** 已用；这家不提供已用时为 null。 */
      used: number | null;
      currency: string;
      /** 这个数字来自哪个端点（用户核对用）。 */
      source: string;
      checkedAt: string;
    }
  | { state: "unsupported"; reason: string; checkedAt: string }
  | { state: "unreachable"; reason: string; checkedAt: string };

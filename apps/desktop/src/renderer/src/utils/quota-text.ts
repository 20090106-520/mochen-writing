import type { QuotaResult } from "@mochen/contracts";

/**
 * 额度怎么摆成一行字（2026-12-05）。
 *
 * 【为什么单独一个文件】额度数字的**单位与精度**是用户判断「还够不够用」的唯一依据，
 * 写成一句 `remaining` 就完事会让界面到处各写一份格式（美元/人民币符号、小数位、
 * 拿不到时摆什么）。判定只住这一处，组件只摆结果。
 *
 * 【为什么不摆 0】`remaining: null` 是「这家没给剩余量」，不是「余额为 0」。
 * 把读不到显示成 0 会让人以为钱花光了——那是本功能最不能犯的错。
 */
export interface QuotaView {
  /** 主文案；拿不到数字时是「未知」，不摆 0。 */
  text: string;
  /** 悬停提示：把「这个数从哪来 / 为什么没有」说清楚。 */
  hint: string;
  /** true = 这行只是说明状态，不是数字（界面据此决定要不要用弱化色）。 */
  muted: boolean;
}

const CURRENCY_SYMBOLS: Record<string, string> = { CNY: "¥", USD: "$" };

/** 金额：保留两位小数（额度是钱，12.3 和 12.34 不是一回事）；整数就别带小数位。 */
function money(value: number, currency: string): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? (currency === "" ? "" : `${currency} `);
  const digits = Number.isInteger(value) ? 0 : 2;
  return `${symbol}${value.toFixed(digits)}`;
}

/**
 * 把一份额度回执摆成一行字。
 *
 * 三种 state 三种摆法，与 `QuotaResult` 的三档一一对应：
 * - ok：有数字摆数字，没数字摆「未知」并说明原因；
 * - unsupported：这家没有额度接口——摆「无接口」，并指路去控制台；
 * - unreachable：这一环没通（地址/密钥/网络）——摆「未获取」，理由照抄主进程那句人话。
 */
export function quotaViewOf(quota: QuotaResult | null, loading: boolean): QuotaView {
  if (quota === null) {
    return loading
      ? { text: "查询中…", hint: "正在向服务商查询剩余额度。", muted: true }
      : { text: "未获取", hint: "还没有查询过额度。", muted: true };
  }
  if (quota.state === "unsupported") {
    return { text: "无接口", hint: quota.reason, muted: true };
  }
  if (quota.state === "unreachable") {
    return { text: "未获取", hint: quota.reason, muted: true };
  }

  const parts: string[] = [];
  if (quota.remaining !== null) parts.push(`剩余 ${money(quota.remaining, quota.currency)}`);
  else parts.push("剩余 未知");
  if (quota.total !== null) parts.push(`共 ${money(quota.total, quota.currency)}`);
  if (quota.used !== null) parts.push(`已用 ${money(quota.used, quota.currency)}`);

  const hint =
    `数据来自服务商的 ${quota.source} 接口，${new Date(quota.checkedAt).toLocaleString()} 查询。` +
    (quota.remaining === null ? "这家没有给出剩余量，只有总额与已用。" : "");

  return { text: parts.join(" · "), hint, muted: quota.remaining === null };
}

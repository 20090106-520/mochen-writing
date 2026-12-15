/**
 * 网络类失败（`fetch` 抛的那一类）→ 归类 → 人话。**唯一真身**（铁律 6）。
 *
 * ## 为什么住在 contracts
 *
 * 同一份判据有**两个消费者**，各自看不见对方的包：
 *
 * 1. **主进程的拉名单 / 额度**（`apps/desktop/src/main/provider-models.ts`、`provider-quota.ts`）：
 *    出网失败要分清「地址写错」还是「网络不通」，两句话给的动作完全不同。
 * 2. **对话轮**（`packages/agent-runtime/src/provider-client.ts`）：连接期抛上来的
 *    `TypeError: fetch failed` 底下压着一个 `cause.code`，不挖出来就只能把英文原样端上桌
 *    （用户原话：「无法连接模型服务端：fetch failed」）。
 *
 * 两边都要用，而 `agent-runtime` 不能 import `apps/desktop`，所以真身落在 contracts：
 * agent-runtime 依赖它，主进程也依赖它。主进程那一侧（`provider-models.ts`）只做转出，
 * 不再留第二份实现。
 *
 * ## 为什么要分类
 *
 * **2026-10-06 真机实测**：`fetch failed` 底下的 `cause.code` 是 `ERR_TLS_CERT_ALTNAME_INVALID`——
 * 地址与密钥全对，是服务端证书只签了 IP。不分类就只能一律说「连不上，可能地址填错了」，
 * 把用户送去改一个没写错的地址。每一类的动作不同，所以每一类一句话。
 */

export type NetworkFailure = "timeout" | "tls-cert" | "dns" | "refused" | "unreachable" | "generic";

/** Node/undici 的 TLS 错误码：证书对不上域名、自签、链不全、过期……对用户的动作是同一件（找服务方）。 */
const TLS_CODES = new Set([
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_GET_ISSUER_CERT",
  "ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED",
  "ERR_SSL_WRONG_VERSION_NUMBER"
]);

/** 域名问不出 IP：地址里的主机名可能写错了，也可能本机 DNS 有问题——这一类才值得让用户去看地址。 */
const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN"]);

/** 连上了但没人听：端口写错、或服务没起。 */
const REFUSED_CODES = new Set(["ECONNREFUSED"]);

/** 连到一半断了、或根本路由不到：网络层的问题，与地址拼写无关。 */
const UNREACHABLE_CODES = new Set([
  "ECONNRESET",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EHOSTDOWN",
  "UND_ERR_SOCKET",
  "UND_ERR_CLOSED"
]);

/** 逐层往下摸 code：`fetch` 把真因塞在 `cause` 上，测试桩与某些运行时只有顶层 `code`。 */
function codeChain(error: unknown): string[] {
  const codes: string[] = [];
  let cur: unknown = error;
  for (let depth = 0; depth < 4 && cur !== null && cur !== undefined; depth++) {
    const code = (cur as { code?: unknown }).code;
    if (typeof code === "string") codes.push(code);
    cur = (cur as { cause?: unknown }).cause;
  }
  return codes;
}

export function networkFailureOf(error: unknown): NetworkFailure {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  const codes = codeChain(error);
  // 证书这一支要盖住 `ERR_TLS_*` 家族里还没列进来的形状：OpenSSL 偶尔会加新码，
  // 漏一个就退化成泛泛的「连不上」，正是这一版要消灭的那种误导。
  if (codes.some((code) => TLS_CODES.has(code) || code.startsWith("ERR_TLS_"))) return "tls-cert";
  if (codes.some((code) => DNS_CODES.has(code))) return "dns";
  if (codes.some((code) => REFUSED_CODES.has(code))) return "refused";
  if (codes.some((code) => UNREACHABLE_CODES.has(code))) return "unreachable";
  return "generic";
}

/** 网络错误不许把上游原文带过去：那句话里可能有 URL、代理配置，甚至用户贴错的密钥。 */
export function networkReason(error: unknown): string {
  switch (networkFailureOf(error)) {
    case "timeout":
      return "等这个 API 地址回话超时了。可能是网络不通，也可能是服务没起——稍后重试，或核对地址。";
    case "tls-cert":
      // 刻意**不提**「关掉证书校验」这类旁路：证书对不上就是不该连上，
      // 提示用户去关校验等于把一个安全后门交到手上。要修的是那台机器的证书部署。
      return (
        "这台机器的 HTTPS 证书对不上你填的域名（证书失效、自签，或只签了 IP 没签域名）。" +
        "这不是地址写错了，也不用改地址——是服务方的证书部署有问题，请让他们换一张能对上域名的证书。"
      );
    case "dns":
      return "这个域名解析不出 IP。检查地址里的主机名是否拼错，或本机 DNS 是否有问题。";
    case "refused":
      return "连上了那台机器但没人监听这个端口。确认服务已经启动、端口号没填错。";
    case "unreachable":
      return "连到一半断了，或这台机器在网络上不可达。检查本机网络、代理与防火墙，或者过一会儿再试一次。";
    case "generic":
      return "连不上这个 API 地址。可能是服务没起、地址填错了，或者网络到不了那台机器。";
  }
}

/**
 * 本机网关的端点常量（2026-12-13 从 `provider.ts` 拆出）。
 *
 * 【为什么拆】`provider.ts` 已经贴到 800 行预算（`tools/check-source-line-budget.mjs`）：
 * Our Free Model 这一组（端点 + 按钮文案 + 密钥说明）搬出来之后，那张预设表能继续按「一家一条」
 * 往里加，不用每回都先挪注释。与 `provider-quota.ts` 同一条拆法。
 *
 * 【导出路径不变】`index.ts` 仍然 `export *`，渲染层从 `@mochen/contracts` 拿到的名字一个都没动。
 */

/**
 * Our Free Model 本地网关。
 *
 * 插件本体按 Cordis 写、只认 DeepSeek Harness，装不进本仓的 provider 表；但它对外的形状就是
 * 一个 OpenAI 兼容端点（`/models`、`/chat/completions`）。所以应用这一侧不认插件、只认端点：
 * **主进程里跑着真的 DSH 内核**（`@mochen/dsh-host`），网关就起在这个地址上，
 * 模型来自挂进内核的插件。与本机 Ollama 同一种接法，同样不占预设位。
 *
 * 【端口是两处共用的一个数】这里是界面填进 baseURL 的那个；真监听在主进程
 * （`apps/desktop/src/main/dsh-host-boot.ts` 的 `DSH_GATEWAY_PORT`）。改一处必须同时改另一处。
 */
export const OFM_BASE_URL = "http://127.0.0.1:18900/v1";

/** 一键填 Our Free Model 网关时给用户看的那句（含按钮文案，组件只渲染它）。 */
export const OFM_FILL_LABEL = `用 Our Free Model 网关（${OFM_BASE_URL}）`;

/**
 * 这个网关**不要**密钥（与 Ollama 的「留空即可」同一档，理由不同）：
 * 它随应用起在本机回环地址上，由主进程自己发起请求，密钥在那里没有任何可校验的对象。
 * 说清这一句，免得用户被前面几家「必须填密钥」的习惯带着去翻一个不存在的管理页。
 */
export const OFM_KEY_NOTE =
  "这个网关随应用一起起在本机，不需要密钥（留空即可）；它没起来时这里拉不到模型。";

/**
 * 这个地址是不是本机回环（127.0.0.1 / localhost / [::1]）。
 *
 * 【为什么要这一格】本机端点（Ollama、Our Free Model 网关）不需要密钥——provider-client
 * 那一侧空密钥连 Authorization 头都不发。但配置解析原先看到「没密钥」就判这条档案不可用，
 * 于是「密钥留空即可」的本机端点一条都用不上。放行只限回环：公网地址缺密钥仍然当作没配，
 * 免得拿一条没密钥的云端连接每轮白撞一次 401。
 */
export function isLoopbackBaseURL(baseURL: string): boolean {
  try {
    const host = new URL(baseURL).hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
  } catch {
    return false;
  }
}

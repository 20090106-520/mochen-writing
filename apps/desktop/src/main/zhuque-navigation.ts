/**
 * 朱雀检测窗的「能停在哪些页面」判据（2026-12-13）。
 *
 * 【为什么单独一份、不写在 zhuque-detector.ts 里】那个文件 import 了 electron，
 * 在 vitest 里载不进来（本仓没有 electron 桩）；判据要能被用例逐条钉住，就得住在纯函数文件里。
 * 与 `web-source-link.ts` 的分法同一条理由：判定与副作用分开，测试只碰判定。
 */

/** 朱雀 AI 文本检测的地址（腾讯朱雀实验室）。写死在这里，渲染层递不进 URL。 */
export const ZHUQUE_DETECTOR_URL = "https://matrix.tencent.com/ai-detect/";

/**
 * 允许在这扇窗里停留的域名后缀。
 *
 * 检测页本体在 matrix.tencent.com；扫码登录与静态资源会走 qq.com 一系。
 * 站外链接不留在窗里——窗口的职责只有「测这一页」，不是第二个浏览器。
 */
const ALLOWED_HOST_SUFFIXES = [".tencent.com", ".qq.com"] as const;

/**
 * 同域判定：三条与 open-web-source 同档——
 * ① 能解析成 URL；② 协议只认 http/https；③ 不带 `user:pass@`（钓鱼假域名）。
 * 另外只放行 tencent.com / qq.com 一系的**子域**（裸域也算），其余一律交给系统浏览器。
 */
export function isZhuqueNavigationAllowed(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_HOST_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
}

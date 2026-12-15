import { describe, expect, it } from "vitest";
import { isZhuqueNavigationAllowed, ZHUQUE_DETECTOR_URL } from "./zhuque-navigation.js";

/**
 * 朱雀检测窗的白名单（2026-12-13）：这扇窗不带 preload，但也不该变成「随便什么站都能开」——
 * 判据挡的是「远程页面把窗口导航去别处」，用例只钉这一件事。
 */
describe("朱雀检测窗的导航白名单", () => {
  it("检测页本体的地址是放行的", () => {
    expect(isZhuqueNavigationAllowed(ZHUQUE_DETECTOR_URL)).toBe(true);
  });

  it("tencent.com / qq.com 一系的子域放行（登录与静态资源要走这些）", () => {
    expect(isZhuqueNavigationAllowed("https://matrix.tencent.com/ai-detect/")).toBe(true);
    expect(isZhuqueNavigationAllowed("https://open.weixin.qq.com/connect/qrconnect")).toBe(true);
    expect(isZhuqueNavigationAllowed("https://qq.com/")).toBe(true);
  });

  it("站外地址一律不放行", () => {
    expect(isZhuqueNavigationAllowed("https://example.com/")).toBe(false);
    // 后缀相同但域名不同的仿冒站：`evittencent.com` 不该因为「以 tencent.com 结尾」被放进来。
    expect(isZhuqueNavigationAllowed("https://eviltencent.com/")).toBe(false);
    expect(isZhuqueNavigationAllowed("https://tencent.com.evil.cn/")).toBe(false);
  });

  it("非 http/https 与带凭据的地址不放行", () => {
    expect(isZhuqueNavigationAllowed("file:///C:/x.txt")).toBe(false);
    expect(isZhuqueNavigationAllowed("javascript:alert(1)")).toBe(false);
    expect(isZhuqueNavigationAllowed("data:text/html,<p>x</p>")).toBe(false);
    expect(isZhuqueNavigationAllowed("https://user:pw@matrix.tencent.com/")).toBe(false);
  });

  it("解析不了的串不放行", () => {
    expect(isZhuqueNavigationAllowed("")).toBe(false);
    expect(isZhuqueNavigationAllowed("//matrix.tencent.com/")).toBe(false);
    expect(isZhuqueNavigationAllowed("not a url")).toBe(false);
  });
});

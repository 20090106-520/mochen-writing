/**
 * 模型工作台（magpie）引擎界面的本地协议（2026-12-16）。
 *
 * 【为什么需要它】插件原版页面把工作台放在一个 iframe 里，地址是插件后端的
 * `/api/our-free-model/engine/ui/...`（同源会话 cookie 才认）。墨宸渲染层的 CSP
 * `frame-src` 不放行任何 http(s) 地址，也不该为它开一个远程源；但同时这个工作台本身就是
 * 一份独立的 Web 应用（自带一堆脚本、样式与 API 子路径），塞不进墨宸的 DOM。
 *
 * 折中方案：主进程注册一个只服务工作台的本机协议 `mochen-ofm:`，路径一一映射到
 * 插件后端的 `/api/our-free-model/engine/ui/`，由主进程带着会话 cookie 去取；渲染层
 * 只把 iframe 的 `src` 从相对路径换成 `mochen-ofm://engine/...`（见 ofm-host.ts），
 * CSP 的 `frame-src` 只多放这一个自定义协议（不含任何 http/https 源，也不改脚本策略）。
 *
 * 协议处理器只认 `/api/our-free-model/engine/ui` 前缀——不是通用反向代理。
 */
import { protocol } from "electron";
import type { DshHost } from "@mochen/dsh-host";
import { fetchOfmEngine } from "./free-model-api.js";

/** 自定义协议名；CSP 的 `frame-src` 与渲染层的 iframe 改写共用这一枚。 */
export const OFM_ENGINE_SCHEME = "mochen-ofm";
/** 工作台页面的来源串（iframe 里的 `location.origin` 与父页校验共用）。 */
export const OFM_ENGINE_ORIGIN = `${OFM_ENGINE_SCHEME}://engine`;

/** 必须在 app ready 之前调用：把自定义协议登记成标准、安全、可被 iframe 与 fetch 使用。 */
export function registerOfmEngineScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: OFM_ENGINE_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ]);
}

/** app ready 之后装配处理器：所有 `mochen-ofm://engine/...` 请求交给工作台代理。 */
export function installOfmEngineProtocol(host: DshHost | null): void {
  protocol.handle(OFM_ENGINE_SCHEME, (request) => fetchOfmEngine(host, request));
}

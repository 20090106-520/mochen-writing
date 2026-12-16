import vue from "@vitejs/plugin-vue";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "electron-vite";
// CSP 的策略与插入位置都在这一份里（P1-8）：开发态与打包态各一条，装配点只负责挂上。
import { rendererCspPlugin } from "./src/main/renderer-csp.js";

// 版本号的单一真源是 apps/desktop/package.json：这里读进来 define 进 import.meta.env，
// 渲染层「关于」页展示它——不许在页面里再写死一份版本字符串。
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8")
) as { version: string };

/**
 * 免费模型原生页（2026-12-16）：把插件 `dsh-our-free-model@2.8.5` 的原版 `client.js` 原样搬进
 * 渲染层，经一个虚拟模块导出 `installOurFreeModel(load)`，由宿主用 React 挂进面板。
 *
 * 【为什么不把 664 KB 原文放进 src】那文件不是本仓手写的：进 ESLint 会满屏 unknown globals，
 * 进 prettier 会被整篇重排，进 800 行预算也必红。放在 `vendor/our-free-model/*.bundle.txt` 里
 * 仅作构建期素材，构建时只做一处机械包装（把 `window.__ModuleLoader__.load({` 换成入参），
 * 打包态不产生 eval，CSP 不动（理由见 vendor 里的 NOTICE.md）。
 */
function ourFreeModelClientPlugin() {
  const resolved = "\0virtual:ofm-client";
  const bundle = fileURLToPath(
    new URL("./src/renderer/src/vendor/our-free-model/client-2.8.5.bundle.txt", import.meta.url)
  );
  return {
    name: "mochen-ofm-client",
    resolveId(source: string) {
      return source === "virtual:ofm-client" ? resolved : null;
    },
    load(source: string) {
      if (source !== resolved) return null;
      const raw = readFileSync(bundle, "utf8");
      const marker = "window.__ModuleLoader__.load({";
      if (raw.split(marker).length !== 2) {
        throw new Error("vendor/our-free-model 的前端脚本形状变了：找不到唯一的 ModuleLoader 入口");
      }
      this.addWatchFile(bundle);
      let code = raw.replace(marker, "__ofmLoad({");
      // 模型工作台 iframe 在墨宸里走 `mochen-ofm://engine` 协议（见 main/ofm-engine-protocol.ts）：
      // ① 父页给 iframe 发主题/动作消息时，目标来源不能再锁死自身的 origin；
      // ② iframe 回消息的 origin 是 `mochen-ofm://engine`，父页校验要同时认这一枚。
      const engineOrigin = "mochen-ofm://engine";
      const targetBefore = code.split("}, window.location.origin)").length - 1;
      if (targetBefore !== 2) {
        throw new Error(
          "vendor/our-free-model 的工作台消息目标形状变了：找不到两处 postMessage 目标"
        );
      }
      code = code.replaceAll("}, window.location.origin)", "}, '*')");
      const guardBefore = code.split("event.origin !== window.location.origin ||").length - 1;
      if (guardBefore !== 1) {
        throw new Error("vendor/our-free-model 的工作台消息来源校验形状变了");
      }
      code = code.replaceAll(
        "event.origin !== window.location.origin ||",
        `(event.origin !== window.location.origin && event.origin !== '${engineOrigin}') ||`
      );
      return `export function installOurFreeModel(__ofmLoad) {\n${code}\n}\n`;
    }
  };
}

export default defineConfig({
  // workspace 包发布的是 TS 源码，必须打进主进程产物，不能让 Electron 直接 import .ts
  main: {
    build: {
      lib: { entry: "src/main/index.ts" },
      externalizeDeps: {
        // plugin-kernel 必须在 exclude 里：它是**代码常量**的一部分（适配层要从全局取它），
        // 留在磁盘上被 externalize 的话，插件的 import 找不到任何一个能解析的文件。
        exclude: [
          "@mochen/contracts",
          "@mochen/fs-store",
          "@mochen/agent-runtime",
          "@mochen/plugin-kernel"
        ]
      }
    }
  },
  preload: {
    build: {
      lib: { entry: "src/preload/index.ts" },
      externalizeDeps: { exclude: ["@mochen/contracts"] },
      rollupOptions: {
        // electron 必须留在外面（2026-10-14 真机教训）：内联进 bundle 会把 electron 包的
        // 安装器脚本（require fs/child_process）也打进去。
        external: ["electron"],
        /*
         * 预加载必须是 **CJS 的 `.cjs`**（2026-11-26 真机教训，比 10-14 那条更贵）：
         * `sandbox: true` 的渲染进程里，Electron **不加载 ESM 预加载**——产物还叫 index.mjs 时，
         * 主进程照常创建窗口、界面照常画出来，但 `window.mochen` 是 undefined，
         * 挂载钩子连环报 `onAgentEvent undefined` / `onQuitFlushRequest undefined`。
         * 症状是「窗口在、功能全哑」，比白屏难查得多：白屏至少一眼就知道没起来。
         * 沙箱里的预加载跑在 Electron 自己的 CJS 包装里，所以这里钉死 format + 扩展名，
         * 保证磁盘上那一份就是沙箱能执行的那一份。
         */
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs"
        }
      }
    }
  },
  renderer: {
    // 顺序要紧：`rendererCspPlugin` 在 `configResolved` 里按 command 选策略，
    // 打包产物与开发服务端各自拿到自己那一条（两态共用一条会同时导致「白屏」与「白装」）。
    plugins: [vue(), rendererCspPlugin(), ourFreeModelClientPlugin()],
    /*
     * 2026-11-28 性能刀：渲染层产物此前是**未压缩**的（注释和缩进原样留在盘上）。
     * 压缩后 JS 4,236KB→1,795KB、CSS 748KB→359KB（-58%/-52%），安装包与磁盘占用直接受益。
     * 实测启动**没有变快**：minified 与未压缩两版在同一台机器上 DCL 429ms vs 427ms、
     * load 486ms vs 485ms（差异在噪声里）——瓶颈不在读与解析这 5MB，所以别把这条当启动优化，
     * 它的收益只在体积。真机启动与界面像素都验过（minified 版 `window.mochen` 正常、
     * 10 个 nav-row、样式表 1 份），CSP 不涉及 eval，压缩不会引入内联脚本。
     * 代价是打包态栈里的函数名不可读；开发态（`electron-vite dev`）不压缩，调 bug 走开发态。
     */
    build: {
      minify: "esbuild",
      cssMinify: true
    },
    define: {
      "import.meta.env.APP_VERSION": JSON.stringify(pkg.version)
    }
  }
});

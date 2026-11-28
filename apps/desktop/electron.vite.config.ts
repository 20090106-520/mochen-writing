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
    plugins: [vue(), rendererCspPlugin()],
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



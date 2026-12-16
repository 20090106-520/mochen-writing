# Vendored: Our Free Model browser half

- 来源：`dsh-our-free-model@2.8.5`（profile 里装的官方仓库版本，当前 DSH 内核实际运行的那一份）
- 文件：`client-2.8.5.bundle.txt` 是 `client.js` 的原样副本（未改一字），许可证见同目录 `LICENSE`（MIT）。
- 用途：免费模型面板的原生页面直接跑插件自己的前端代码，保证标签页、图标、图片与交互和原版一致。
- 装载方式：`electron.vite.config.ts` 里的 `ourFreeModelClientPlugin` 在构建期把这份文本包装成虚拟模块
  `virtual:ofm-client`（不是运行期 eval，打包态 CSP 仍然禁 `unsafe-eval`）。
- 升级：插件升级后把新的 `client.js` 覆盖到 `client-2.8.5.bundle.txt`，并同步文件名与 `NOTICE`。

Licensed under the MIT License; Copyright (c) 2026 Ebony-Vinyl.

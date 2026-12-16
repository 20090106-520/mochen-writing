// electron.vite.config.ts 的 renderer.define 注入的应用版本
// （单一真源：apps/desktop/package.json；展示处：components/AboutPanel.vue）。
interface ImportMetaEnv {
  readonly APP_VERSION: string;
}

// electron.vite.config.ts 的 ourFreeModelClientPlugin 提供的虚拟模块：
// 入参是插件 ModuleLoader 的 load 回调，调用后拿到 factory 注册（见 components/free-model/ofm-host.ts）。
declare module "virtual:ofm-client" {
  export function installOurFreeModel(
    load: (definition: {
      id?: string;
      factory?: (require: (name: string) => unknown) => unknown;
    }) => void
  ): void;
}

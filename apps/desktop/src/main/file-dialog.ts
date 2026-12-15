import { dialog, type BrowserWindow } from "electron";

/**
 * 选文件 / 选目录框的适配（2026-12-14，第三处需要它时才抽出来）。
 *
 * 【为什么会有这一份】装配层里这段适配原来抄了两遍，形状一字不差：
 * `materials:upload-*` 两条与 `appearance:wallpaper-*` 三条都只收「标题 + 筛选器 + 打开方式」，
 * 而 Electron 的 `showOpenDialog` 收的是一整个 `OpenDialogOptions`（还带 `defaultPath` 等十几格），
 * 再加 `properties` 那串联合类型必须显式转一次——于是每接一个"在主进程弹框"的入口就要重抄一遍。
 * 抄第三遍的时候该抽了：它是同一件判定（"把我们的窄选项翻成 Electron 的宽选项"），
 * 两处各写一份，迟早一处带上 `filters: undefined`（TS 的 exactOptionalPropertyTypes 会红，
 * 但只在那一处红）而另一处不带。
 *
 * 【它与 `dialog.showOpenDialog(win, …)` 的关系】`win` 由调用方绑在这里，
 * 所以 service 那一层拿到的窄接口没有任何 Electron 类型——那两份 service 因此能在 node 里单测。
 */
export interface PickDialogOptions {
  title: string;
  filters?: { name: string; extensions: string[] }[];
  properties: string[];
}

export interface PickDialogLike {
  showOpenDialog(options: PickDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export function fileDialogFor(win: BrowserWindow): PickDialogLike {
  return {
    showOpenDialog: (options) =>
      dialog.showOpenDialog(win, {
        title: options.title,
        // exactOptionalPropertyTypes 下不能把 undefined 塞给 filters：要么带这一格，要么整格不写。
        ...(options.filters === undefined ? {} : { filters: options.filters }),
        properties: options.properties as ("openFile" | "openDirectory" | "multiSelections")[]
      })
  };
}

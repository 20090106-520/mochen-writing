/**
 * 沉浸模式的状态机（2026-12-01 从 layoutStore 拆出：那一份已贴 800 行预算）。
 *
 * 入口有四个（正文栏按钮 / 命令面板 / 左栏 / 将来的快捷键），但「进入时记下两侧原状、
 * 退出时原样还回去」只能有一份实现——各持一个布尔就会出现「左栏说开着、正文栏说关着」。
 *
 * 这里只操作传进来的 ref 与 `showWorkspace`，不碰任何持久化：沉浸是临时视图，不是偏好。
 */
import type { Ref } from "vue";

export interface ImmersiveModeDeps {
  immersive: Ref<boolean>;
  leftCollapsed: Ref<boolean>;
  rightCollapsed: Ref<boolean>;
  rightPaneManuallyToggled: Ref<boolean>;
  showWorkspace(): void;
}

export function createImmersiveMode(deps: ImmersiveModeDeps): {
  toggleImmersive(): void;
  exitImmersive(): void;
} {
  let snapshot: {
    leftCollapsed: boolean;
    rightCollapsed: boolean;
    rightPaneManuallyToggled: boolean;
  } | null = null;

  /** 退出：把进入前那三格原样还回去，不落盘。记的是用户当时的布局。 */
  function exitImmersive(): void {
    if (!deps.immersive.value) return;
    deps.immersive.value = false;
    const restored = snapshot;
    snapshot = null;
    if (restored === null) return;
    deps.leftCollapsed.value = restored.leftCollapsed;
    deps.rightCollapsed.value = restored.rightCollapsed;
    deps.rightPaneManuallyToggled.value = restored.rightPaneManuallyToggled;
  }

  function toggleImmersive(): void {
    if (deps.immersive.value) {
      exitImmersive();
      return;
    }
    snapshot = {
      leftCollapsed: deps.leftCollapsed.value,
      rightCollapsed: deps.rightCollapsed.value,
      rightPaneManuallyToggled: deps.rightPaneManuallyToggled.value
    };
    deps.immersive.value = true;
    // 沉浸只对写作台有意义：技能库 / 皮肤广场 / 设置页没有正文那一栏，先回工作台。
    deps.showWorkspace();
    // 左栏收起（卸载），右栏必须留着——正文就在右栏里。手动闸门暂时置上，
    // 免得窄窗自动折叠在沉浸期间把正文也收走；退出时由快照还原。
    deps.leftCollapsed.value = true;
    deps.rightCollapsed.value = false;
    deps.rightPaneManuallyToggled.value = true;
  }

  return { toggleImmersive, exitImmersive };
}

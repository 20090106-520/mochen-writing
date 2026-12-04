<!--
  设置备份页（2026-12-03）：把「偏好」整包装出来 / 装回去。
  导出走既有 saveFile（主进程弹保存框），导入用浏览器 file input —— 不新开 IPC，
  读文件这一步本来就不需要主进程能力。真身判定全在 utils/settings-transfer.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { useAppearanceStore } from "../stores/useAppearanceStore";
import { useChangeRetentionStore } from "../stores/useChangeRetentionStore";
import {
  applyReducedMotion,
  loadReducedMotion,
  motionPreferenceStorage
} from "../utils/motion-preference";
import {
  applyLocalSettings,
  buildSettingsTransferBundle,
  collectLocalSettings,
  parseSettingsTransfer,
  settingsTransferFileName,
  settingsTransferStorage,
  type SettingsTransferBundle
} from "../utils/settings-transfer";
import { notifyHotkeyBindingsChanged } from "../utils/hotkey-bindings";

const appearance = useAppearanceStore();
const retention = useChangeRetentionStore();

const busy = ref(false);
const status = ref("");
const pending = ref<SettingsTransferBundle | null>(null);
const pendingFileName = ref("");
const fileInput = ref<HTMLInputElement>();

/** 待确认那一条的摘要：让用户在覆盖之前看清「这一包带了什么」。 */
const pendingSummary = computed(() => {
  const bundle = pending.value;
  if (bundle === null) return "";
  const parts = [
    bundle.appearance === null ? "外观：不带" : "外观：会覆盖",
    bundle.changeRetention === null ? "改稿上限：不带" : "改稿上限：会覆盖",
    bundle.webdav === null ? "WebDAV：不带" : "WebDAV：覆盖地址与用户名（密码保留本机）"
  ];
  if (bundle.provider !== null) {
    const connections = bundle.provider.store?.connections.length ?? 0;
    parts.push(
      `模型配置：覆盖 ${String(connections)} 条连接、${String(
        Object.keys(bundle.provider.keys).length
      )} 条密钥（仅本机可解）`
    );
  }
  parts.push(`本机偏好：${String(Object.keys(bundle.local).length)} 项`);
  return parts.join(" · ");
});

async function exportSettings(): Promise<void> {
  if (busy.value) return;
  const storage = settingsTransferStorage();
  if (storage === null) {
    status.value = "这台机器上读不到本机存储，导不出设置。";
    return;
  }
  busy.value = true;
  status.value = "";
  try {
    // 三份设置各走既有读取通道；任何一份读失败都整体不导出——半个包比没有包更误导。
    const appearanceSnap = await window.mochen.appearanceGet();
    const retentionSnap = await window.mochen.changesRetentionGet();
    const webdavSnap = await window.mochen.webdavConfigGet();
    const now = new Date();
    const bundle = buildSettingsTransferBundle(
      {
        appearance: appearanceSnap.settings,
        changeRetention: retentionSnap.retention,
        webdav:
          webdavSnap.url.trim() === "" || webdavSnap.username.trim() === ""
            ? null
            : { url: webdavSnap.url, username: webdavSnap.username }
      },
      collectLocalSettings(storage),
      now
    );
    const result = await window.mochen.settingsBackupExport(
      JSON.stringify(bundle),
      settingsTransferFileName(now)
    );
    if (!result.saved) {
      status.value = "已取消导出。";
      return;
    }
    const providerText =
      result.connections === 0
        ? "本机没有模型连接"
        : `模型连接 ${String(result.connections)} 条、密钥 ${String(result.keys)} 条（密文）`;
    status.value = result.encrypted
      ? `设置已导出：${providerText}。WebDAV 密码与书稿不在包里。`
      : `设置已导出：${providerText}。本机加密不可用，这次没有带走密钥，需在目标机器重填。`;
  } catch {
    status.value = "导出失败：有一份设置没读到（或保存框不可用），这次没有写出文件。";
  } finally {
    busy.value = false;
  }
}

function askImport(): void {
  if (busy.value) return;
  status.value = "";
  fileInput.value?.click();
}

/** 读文件失败回 null：调用方负责给一句话，避免把异常吞成空字符串。 */
async function readPickedText(file: File): Promise<string | null> {
  try {
    return await file.text();
  } catch {
    return null;
  }
}

/** 选完文件只解析、不落盘：把摘要摆出来，等用户按确认才覆盖。 */
async function onFilePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 清空 value，同一个文件再选一次也能触发 change。
  input.value = "";
  if (file === undefined) return;
  pending.value = null;
  pendingFileName.value = "";
  const text = await readPickedText(file);
  if (text === null) {
    status.value = "这个文件读不出来，可能已被移动或没有读权限。";
    return;
  }
  const parsed = parseSettingsTransfer(text);
  if (!parsed.ok) {
    status.value = parsed.message;
    return;
  }
  pending.value = parsed.bundle;
  pendingFileName.value = file.name;
  status.value =
    parsed.droppedKeys > 0
      ? `这个包里 ${String(parsed.droppedKeys)} 项偏好的值不是文本，导入时会忽略它们。`
      : "";
}

/**
 * 覆盖本机偏好这一半抽成一步：写失败回 null，由调用方整段中止——
 * 「先清后写」中途失败等于把偏好清空，这种半成品不能继续往下写别的设置。
 */
function writeLocalPreferences(
  storage: NonNullable<ReturnType<typeof settingsTransferStorage>>,
  local: Record<string, string>
): { applied: number; cleared: number } | null {
  try {
    const counts = applyLocalSettings(storage, local);
    // 键位偏好走的是 localStorage 直写，绕过了 saveHotkeyBindings；这里补一次广播，
    // 保存按钮的 tooltip / aria-keyshortcuts 才不会等下次重挂才换。
    notifyHotkeyBindingsChanged();
    // 减少动效落在文档根上：导入完立刻生效，不用等重启。
    applyReducedMotion(
      typeof document === "undefined" ? null : document.documentElement,
      loadReducedMotion(motionPreferenceStorage())
    );
    return counts;
  } catch {
    return null;
  }
}

/** 覆盖动作：本机偏好先清后写，再逐项写回外观 / 改稿上限 / WebDAV（密码不动）。 */
async function confirmImport(): Promise<void> {
  const bundle = pending.value;
  if (bundle === null || busy.value) return;
  const storage = settingsTransferStorage();
  if (storage === null) {
    status.value = "这台机器上读不到本机存储，导入不了设置。";
    return;
  }
  busy.value = true;
  const failures: string[] = [];
  const counts = writeLocalPreferences(storage, bundle.local);
  if (counts === null) {
    status.value = "写本机偏好时失败了（存储可能已满）。这次没有改动任何设置。";
    busy.value = false;
    return;
  }
  if (bundle.appearance !== null) {
    const ok = await appearance.update(bundle.appearance);
    if (!ok) failures.push("外观");
  }
  if (bundle.changeRetention !== null) {
    const ok = await retention.save(bundle.changeRetention);
    if (!ok) failures.push("改稿历史上限");
  }
  if (bundle.webdav !== null && bundle.webdav.url !== "" && bundle.webdav.username !== "") {
    try {
      await window.mochen.webdavConfigSave({
        url: bundle.webdav.url,
        username: bundle.webdav.username
      });
    } catch {
      failures.push("WebDAV");
    }
  }
  let providerNote = "";
  if (bundle.provider !== null) {
    try {
      const result = await window.mochen.settingsBackupImportProvider(
        JSON.stringify(bundle.provider)
      );
      if (!result.ok) {
        failures.push("模型配置");
        providerNote = result.message === undefined ? "" : ` ${result.message}`;
      } else if (result.keysFailed > 0) {
        providerNote = ` ${String(result.keysFailed)} 条密钥在本机解不开（多见于换机器），连接已恢复，请重填这些密钥。`;
      }
    } catch {
      failures.push("模型配置");
    }
  }
  pending.value = null;
  busy.value = false;
  const providerText =
    bundle.provider === null
      ? ""
      : `模型配置：恢复 ${String(bundle.provider.store?.connections.length ?? 0)} 条连接、${String(
          Object.keys(bundle.provider.keys).length
        )} 条密钥（模型设置已重新读取）。`;
  status.value =
    failures.length === 0
      ? `已导入 ${String(counts.applied)} 项本机偏好（另清掉 ${String(counts.cleared)} 项旧值）。外观、改稿上限与 WebDAV 已写回；${providerText}分栏布局与排版档下次启动 / 打开编辑器时生效。${providerNote}`
      : `导入完成，但这几项没写进去：${failures.join("、")}。其余已生效。${providerNote}`;
}
</script>

<template>
  <section class="settings-group">
    <h2 class="settings-group-title">设置备份</h2>
    <div class="settings-card">
      <div class="settings-item">
        <span class="settings-item-text">
          <strong>导出设置</strong>
          <small
            >外观、排版档、发送键、联网与思考默认档、新书默认权限、分栏布局与右栏宽度、改稿上限、WebDAV
            地址与用户名，外加模型连接与加密后的 API Key，整包装成一个 JSON。WebDAV
            密码与书稿不在包里；密钥只有本机用户能解开。</small
          >
        </span>
        <button
          class="settings-action-button"
          type="button"
          :disabled="busy"
          @click="exportSettings"
        >
          导出设置
        </button>
      </div>
      <div class="settings-item">
        <span class="settings-item-text">
          <strong>导入设置</strong>
          <small
            >选一个设置包，会覆盖当前的偏好与模型配置（包里没带的项回默认）。WebDAV 密码不进包；API
            Key 只有同一台机器的同一系统用户能解开——换机器时连接与模型照常恢复，密钥要重填。</small
          >
        </span>
        <button class="settings-action-button" type="button" :disabled="busy" @click="askImport">
          选择文件
        </button>
        <input
          ref="fileInput"
          class="settings-file-input"
          type="file"
          accept=".json,application/json"
          aria-label="选择设置文件"
          @change="onFilePicked"
        />
      </div>
      <div v-if="pending !== null" class="settings-item settings-confirm-row" role="alert">
        <span class="settings-item-text">
          <strong>覆盖当前设置？</strong>
          <small>{{ pendingFileName }} · {{ pendingSummary }}</small>
        </span>
        <div class="settings-confirm-actions">
          <button class="dialog-secondary-button" type="button" @click="pending = null">
            取消
          </button>
          <button
            class="settings-action-button"
            type="button"
            :disabled="busy"
            @click="confirmImport"
          >
            确认导入
          </button>
        </div>
      </div>
    </div>
    <p class="settings-group-note">
      导入后的生效时机：外观与动效立刻生效；排版档、发送键这类在下次打开对应界面时读取。
      整书备份（WebDAV 那页）只带书稿，带不走这一包设置——换机器时用它。
    </p>
    <p v-if="status !== ''" class="settings-group-note" role="status">{{ status }}</p>
  </section>
</template>

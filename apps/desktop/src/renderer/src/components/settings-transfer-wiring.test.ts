/**
 * 设置备份页接线（2026-12-03）。
 *
 * 【病灶】设置散在 appData 与 localStorage 两层，重装即丢；WebDAV 整书备份只带书稿。
 * 【判据】
 * ① 导出真的走既有 saveFile，内容由 buildSettingsTransferBundle 组装（不在面板里手搓 JSON 形状）；
 * ② 导入是「先解析摆摘要，确认后才覆盖」——选完文件那一刻不许写任何设置；
 * ③ 覆盖段只在确认后逐项写回：本机偏好 → 外观 store → 改稿上限 store → WebDAV（密码保留）；
 * ④ 设置页接得进这一页（分类、分支、布局页签与搜索索引四处齐）。
 *
 * .vue 在本仓零类型检查，所以接线只能读源码钉。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scriptSource, styleSource, templateSource, vueSource } from "../utils/vue-source-reader";

const PANEL = "components/SettingsTransferPanel.vue";
const script = scriptSource(PANEL);
const template = templateSource(PANEL);
const page = vueSource("components/SettingsPage.vue");
const layout = readFileSync(new URL("../stores/layoutStore.ts", import.meta.url), "utf8");

describe("SettingsTransferPanel · 导出", () => {
  it("走 settingsBackupExport + 统一打包函数；文件名来自 settingsTransferFileName", () => {
    expect(script).toContain("buildSettingsTransferBundle");
    expect(script).toContain("collectLocalSettings(storage)");
    expect(script).toMatch(/settingsBackupExport\([\s\S]{0,120}settingsTransferFileName\(now\)/);
    expect(script).toContain("JSON.stringify(bundle)");
  });

  it("导出前先读三份既有设置；任何一份失败都整份不写文件", () => {
    expect(script).toContain("window.mochen.appearanceGet()");
    expect(script).toContain("window.mochen.changesRetentionGet()");
    expect(script).toContain("window.mochen.webdavConfigGet()");
    expect(script).toMatch(/catch[\s\S]{0,200}这次没有写出文件/);
  });

  it("反向：面板不直接读 providerView、不走 providerSave——明文密钥没有经过渲染层的通路", () => {
    expect(script).not.toContain("providerView");
    expect(script).not.toContain("providerSave");
    expect(script).not.toContain("apiKey");
  });
});

describe("SettingsTransferPanel · 导入（选文件 → 确认 → 覆盖）", () => {
  it("用浏览器 file input 读文本，不新开 IPC；选完只解析并摆摘要", () => {
    expect(template).toContain('type="file"');
    expect(script).toContain("file.text()");
    expect(script).toContain("parseSettingsTransfer(text)");
    expect(script).toContain("pending.value = parsed.bundle");
  });

  it("反向：选文件那一刻不许写任何设置（覆盖只发生在确认之后）", () => {
    const picked = /async function onFilePicked[\s\S]*?\n\}/.exec(script)?.[0] ?? "";
    expect(picked).not.toBe("");
    expect(picked).not.toContain("applyLocalSettings");
    expect(picked).not.toContain("appearance.update");
    expect(picked).not.toContain("webdavConfigSave");
  });

  it("确认后才逐项写回：偏好 → 外观 → 上限 → WebDAV（不带密码，保留本机那份）", () => {
    // 「先清后写」抽在 writeLocalPreferences 里：写失败回 null，整段中止。
    expect(script).toMatch(
      /function writeLocalPreferences[\s\S]{0,400}applyLocalSettings\(storage/
    );
    expect(script).toMatch(/function writeLocalPreferences[\s\S]{0,700}applyReducedMotion\(/);
    // 键位偏好是直写 localStorage，绕过了 saveHotkeyBindings：这里必须补广播，
    // 否则保存按钮的 tooltip / aria-keyshortcuts 要等重挂才换。
    expect(script).toMatch(
      /function writeLocalPreferences[\s\S]{0,500}notifyHotkeyBindingsChanged\(\)/
    );
    expect(script).toMatch(
      /confirmImport[\s\S]{0,300}writeLocalPreferences\(storage, bundle\.local\)/
    );
    expect(script).toMatch(/confirmImport[\s\S]{0,900}appearance\.update\(bundle\.appearance\)/);
    expect(script).toMatch(/confirmImport[\s\S]{0,1200}retention\.save\(bundle\.changeRetention\)/);
    expect(script).toMatch(/confirmImport[\s\S]{0,1600}webdavConfigSave\(\{/);
    // 模型配置段只递密文给主进程，解密与写 credential-store 都不在渲染层。
    expect(script).toMatch(
      /confirmImport[\s\S]{0,2000}settingsBackupImportProvider\([\s\S]{0,80}bundle\.provider/
    );
    expect(script).toContain("JSON.stringify(bundle.provider)");
    // 密码三态里这里只递 url/username ⇒ 主进程按「保留现有密码」处理。
    expect(script).not.toMatch(/webdavConfigSave\(\{[\s\S]{0,80}password/);
    expect(template).toContain("settings-confirm-row");
    expect(template).toContain("确认导入");
  });

  it("动效导完立刻落到文档根，不用等重启", () => {
    expect(script).toContain("applyReducedMotion(");
    expect(script).toContain("document.documentElement");
  });
});

describe("SettingsPage · 「设置备份」接进去了", () => {
  it("分类、分支、页签与搜索索引四处齐", () => {
    expect(page).toContain('id: "backup"');
    expect(page).toContain('label: "设置备份"');
    expect(page).toContain('import SettingsTransferPanel from "./SettingsTransferPanel.vue"');
    expect(page).toContain("<SettingsTransferPanel v-else-if=\"settingsTab === 'backup'\" />");
    expect(layout).toContain('"backup"');
  });

  it("选文件框有样式、不占布局（按钮才是用户看得见的那一枚）", () => {
    expect(styleSource("settings-page.css")).toContain(".settings-file-input {");
    expect(template).toContain('class="settings-file-input"');
  });
});

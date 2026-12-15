/**
 * 技能 / 插件那一片 preload 方法面（2026-12-13 从 `renderer-api.test.ts` 按领域切出来）。
 *
 * 【为什么切】原先 89 条通道挤在一个 `it` 里，整份贴着 800 行预算（`tools/check-source-line-budget.mjs`）。
 * 分割线选在**扩展面**：技能库 / 在线技能源 / 技能包与留档 / 技能市场 / 插件这 24 条通道，
 * 与另外 65 条（书稿、模型、改稿历史、更新、WebDAV 那些）不共用夹具，也从不互相影响。
 *
 * 【这里钉的东西一个字都没改】调用顺序、通道字面量、实参三段逐字搬来，口径与原先一致：
 * 期望值一律写**字面量**，不从 `IPC_CHANNELS` 派生——拿被测常量证明被测常量本身，把通道改错照样绿。
 * 两份文件合起来仍是 89 条通道。
 *
 * 【`Object.keys(api)` 那段点名册没有劈成两半】它钉的是**整份**方法面，`toEqual` 比的是一整列名字：
 * 只截一半就退化成「筛出来的子集」，反而弱化。它留在 `renderer-api.test.ts` 原处，仍覆盖这里的方法。
 */
import { describe, expect, it } from "vitest";
import type { RendererApi } from "@mochen/contracts";
import { createRendererApi } from "./renderer-api.js";

function harness() {
  const calls: { channel: string; args: unknown[] }[] = [];
  const listeners = new Set<(payload: unknown) => void>();
  const api: RendererApi = createRendererApi(
    (channel, ...args) => {
      calls.push({ channel, args });
      // Invoke 的返回类型是 Promise<never>（工厂要它赋给任何 RendererApi 方法）；
      // 夹具桩返回真实对象，在此边界显式收口，不改任何断言。
      return Promise.resolve({ ok: true, turnId: "t1" }) as Promise<never>;
    },
    (channel, listener) => {
      listeners.add(listener);
      calls.push({ channel, args: ["subscribe"] });
      return () => listeners.delete(listener);
    }
  );
  return { api, calls, listeners };
}

describe("createRendererApi（技能 / 插件那一片）", () => {
  it("技能与插件 24 条通道各调一次：通道与参数逐条钉死（期望值全是字面量）", async () => {
    const { api, calls } = harness();
    await api.listSkills();
    await api.readSkill("book", "伏笔/SKILL.md");
    // 技能市场三枚（2026-10-07）：装/卸**只递 dirName**——多递一个路径参数，下面的实参点名当场红。
    await api.listMarket();
    await api.installMarketSkill("chapter-intent");
    await api.uninstallMarketSkill("chapter-intent");
    // 在线技能源五条（2026-11-10）：三条递地址文本、一条递草稿对象、一条递目录名；一律不递路径。
    await api.listRemoteSkills("anthropics/skills");
    await api.previewRemoteSkill("https://github.com/anthropics/skills/tree/main/skills/docx");
    await api.installRemoteSkill("https://github.com/anthropics/skills/tree/main/skills/docx");
    await api.saveAuthoredSkill({
      dirName: "scene-smell",
      displayName: "场景里的气味",
      description: "",
      stages: [],
      appliesTo: [],
      body: "正文",
      overwrite: false
    });
    await api.removeSkill("scene-smell");
    // 网页转技能（2026-11-10）：只递**一条网页 URL**——抓什么、转成什么名、写到哪全在主进程。
    await api.convertWebpageSkill("https://example.com/writing-guide");
    // 插件四枚（2026-10-07 批次 5-㉚）：与技能市场同一条铁律——只递**安装名**，多递一个参数就该红。
    await api.listPlugins();
    await api.togglePlugin("rhythm", false);
    await api.uninstallPlugin("rhythm");
    await api.readPluginSource("rhythm");
    // 允许运行（2026-11-26）：只递安装名——指纹必须由主进程现算，哈希不能由渲染层递。
    await api.approvePluginConsent("rhythm");
    // 看改动（2026-11-26）：仍然只递安装名——旧快照与逐行对比全在主进程那一侧。
    await api.pluginConsentDiff("rhythm");
    // 导入技能包两条（2026-12-12）：**一个实参都不递**。选文件框 / 选目录框由主进程弹。
    await api.importSkillPackZip();
    await api.importSkillPackFolder();
    // 覆盖重导 / 留档四条（2026-12-13）：前三条不递实参；按版本恢复只递两个名字。
    await api.importSkillPackOverwrite();
    await api.openSkillBackupDir();
    await api.restoreSkillBackup();
    await api.listSkillBackups();
    await api.restoreSkillBackupAt({ dirName: "a", backupName: "a-2026-12-13T01-10-16-000Z" });

    // 两份文件合起来 89 条：这一份 24（技能 / 在线技能源 / 技能包与留档 / 技能市场 / 插件），
    // `renderer-api.test.ts` 那边 65。
    expect(calls.length).toBe(24);
    expect(calls.map((call) => call.channel)).toEqual([
      "skills:list",
      "skills:read",
      // 技能市场三枚（2026-10-07）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "market:list",
      "market:install",
      "market:uninstall",
      // 在线技能源五条（2026-11-10）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "skills:remote-list",
      "skills:remote-preview",
      "skills:remote-install",
      "skills:author-save",
      "skills:remove",
      // 网页转技能（2026-11-10）：同样只递一段 URL 文本，落盘位置由主进程解析。
      "skills:webpage-convert",
      // 插件四枚（2026-10-07 批次 5-㉚）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "plugins:list",
      "plugins:toggle",
      "plugins:uninstall",
      "plugins:source",
      // 允许运行（2026-11-26）：插件第五条，仍然只递安装名。
      "plugins:consent",
      // 看改动（2026-11-26）：插件第六条，仍只递安装名。
      "plugins:consent-diff",
      // 导入技能包两条（2026-12-12）。同样不许从 IPC_CHANNELS 派生，理由同上。
      "skills:import-pack",
      "skills:import-folder",
      // 覆盖重导 / 留档（2026-12-13）：覆盖谁、打开哪儿、恢复哪一版，以及列哪一份，全在主进程。
      "skills:import-overwrite",
      "skills:open-backup",
      "skills:restore-backup",
      "skills:list-backups",
      "skills:restore-backup-at"
    ]);
    expect(calls.map((call) => call.args)).toEqual([
      [],
      ["book", "伏笔/SKILL.md"],
      // 市场三枚的实参：listMarket 不收东西；装/卸各只收一个目录名字符串。
      [],
      ["chapter-intent"],
      ["chapter-intent"],
      // 在线技能源五条的实参（2026-11-10）：三条各只收一段地址文本，存收整个草稿对象，
      // 删收目录名。**一个落盘路径都不许出现**——位置由主进程按解析出的目录名自己拼。
      ["anthropics/skills"],
      ["https://github.com/anthropics/skills/tree/main/skills/docx"],
      ["https://github.com/anthropics/skills/tree/main/skills/docx"],
      [
        {
          dirName: "scene-smell",
          displayName: "场景里的气味",
          description: "",
          stages: [],
          appliesTo: [],
          body: "正文",
          overwrite: false
        }
      ],
      ["scene-smell"],
      // 网页转技能：只收一条 URL，**一个路径都不许出现**。
      ["https://example.com/writing-guide"],
      // 插件六条通道的实参：listPlugins 不收；toggle 收「目录名 + 一个布尔」；
      // uninstall / 读源码 / 允许运行 / 看改动各只收目录名。**一个路径都不许出现**——
      // 这一列就是那道闸的形状证明，多一个字符串（比如 "/root/plugins/x"）就说明闸漏了。
      [],
      ["rhythm", false],
      ["rhythm"],
      ["rhythm"],
      ["rhythm"],
      ["rhythm"],
      // 导入技能包两条（2026-12-12）：无参——多递一个路径参数，这道点名当场红。
      [],
      [],
      // 覆盖重导 / 留档（2026-12-13）：无参那三条递空；按版本恢复只透传两个名字（不是路径、不是对象）。
      [],
      [],
      [],
      [],
      ["a", "a-2026-12-13T01-10-16-000Z"]
    ]);
  });
});

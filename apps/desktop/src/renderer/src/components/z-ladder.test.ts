/// <reference types="node" />
/**
 * 层级表与面板外框的「单一真相」契约（2026-11-11）。
 *
 * 病灶：z-index 的 23 档数值（整屏面板归一后 21 档）散在 styles/*.css、Vue 组件的 <style> 块里，
 * 另有六份守卫把数字直接写进断言。谁压谁全靠读代码脑子里拼；任何一处改数字，
 * 别的守卫只会因为字符串对不上而红，不会告诉你该改成几。
 * 这一轮把**数值原样**收进 styles.css 的一张 --z-* 表（层叠行为一个没改），
 * 由本守卫把表、消费点、关键选择器的档位三者对齐。
 *
 * 同理，panel-kit.css 统一了九个整屏/锚定浮层的外框，却自己和另外三份 CSS
 * 都写着字面量圆角/投影（16px / 10px / 14px42px / 方向阴影），
 * 靠 @import 先后裁决。收成 --radius-panel / --shadow-panel 两枚 token。
 *
 * 【顺带修掉的真实 bug】整屏面板原是 1500 / 1600 / 2000 三档，九枚开关互不关照，
 * 于是先开的搜索(2000) 永远压住后开的笔记(1500)，焦点栈却以后开者为栈顶——
 * 焦点落进看不见的层。现在九枚归一到 --z-drawer，由 App.vue 的互斥装配保证
 * 同时只开一枚（纯函数 utils/fullscreen-panel-exclusivity.ts）。本守卫钉死
 * 「不许再给某一枚单独抬层」，防止这个 bug 长回来。
 * 数字字面量不从生产代码 import（与 skill-catalog.test.ts 的出处前缀同一条规矩）。
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const STYLES_DIR = path.join(SRC, "styles");
const COMPONENTS_DIR = path.join(SRC, "components");

interface Sheet {
  name: string;
  css: string;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function readSheet(name: string, file: string): Sheet {
  return { name, css: stripComments(readFileSync(file, "utf8")) };
}

/** 全站 CSS 源：styles/*.css、components/*.css、各 .vue 的 <style> 块、根 styles.css。 */
function sheets(): Sheet[] {
  const out: Sheet[] = [];
  for (const f of readdirSync(STYLES_DIR)) {
    if (f.endsWith(".css")) out.push(readSheet(`styles/${f}`, path.join(STYLES_DIR, f)));
  }
  for (const f of readdirSync(COMPONENTS_DIR)) {
    const file = path.join(COMPONENTS_DIR, f);
    if (f.endsWith(".css")) out.push(readSheet(`components/${f}`, file));
    if (!f.endsWith(".vue")) continue;
    const src = readFileSync(file, "utf8");
    let i = 0;
    for (const m of src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      out.push({ name: `components/${f}#style${++i}`, css: stripComments(m[1] ?? "") });
    }
  }
  out.push(readSheet("styles.css", path.join(SRC, "styles.css")));
  return out;
}

const ALL_SHEETS = sheets();
const rootCss = ALL_SHEETS.find((sheet) => sheet.name === "styles.css")?.css ?? "";
const panelKit = ALL_SHEETS.find((sheet) => sheet.name === "styles/panel-kit.css")?.css ?? "";

/** 表里只认 :root 的 `--z-*: <整数>;`，注释已剥掉。 */
function zTable(): Record<string, number> {
  const table: Record<string, number> = {};
  for (const m of rootCss.matchAll(/^[ \t]*(--z-[a-z0-9-]+):[ \t]*(-?\d+);/gm)) {
    const key = m[1] ?? "";
    table[key] = Number(m[2]);
  }
  return table;
}

/** 一条 z-index 声明的值（剥注释后，认分号结尾的完整声明）。 */
function zDeclarations(): Array<{ sheet: string; value: string }> {
  const out: Array<{ sheet: string; value: string }> = [];
  for (const sheet of ALL_SHEETS) {
    for (const m of sheet.css.matchAll(/z-index[ \t]*:[ \t]*([^;]+);/g)) {
      out.push({ sheet: sheet.name, value: (m[1] ?? "").trim() });
    }
  }
  return out;
}

function ruleBlock(sheetName: string, selector: string): string {
  const css = ALL_SHEETS.find((sheet) => sheet.name === sheetName)?.css ?? "";
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
}

const PANEL_CLASSES = [
  "ci-panel",
  "outline-panel",
  "bible-panel",
  "notes-panel",
  "tpl-panel",
  "search-panel",
  "export-dialog",
  "tool-roster",
  "material-panel"
];

describe("层级表：21 档数值照抄历史（整屏面板归一后少两档）", () => {
  it("表逐字钉住（任何一档被悄悄改动立刻红）", () => {
    expect(zTable()).toEqual({
      "--z-under": -1,
      "--z-flat": 0,
      "--z-raise-1": 1,
      "--z-raise-2": 2,
      "--z-raise-3": 3,
      "--z-raise-5": 5,
      "--z-raise-6": 6,
      "--z-inline-floor": 10,
      "--z-inline-low": 20,
      "--z-inline-low-2": 21,
      "--z-inline-mid": 30,
      "--z-inline-high": 40,
      "--z-inline-top": 50,
      "--z-popover": 60,
      "--z-popover-2": 61,
      "--z-popover-3": 62,
      "--z-guide": 90,
      "--z-dialog": 100,
      "--z-menu": 1000,
      "--z-drawer": 1500,
      "--z-toast": 9999,
      /* 2026-12-14：墨宸自己的开机启动层。它要在启动那几秒盖住一切（含通知），
         播完自己卸载；不是「第十枚整屏面板」，所以单开一档而不是借 --z-drawer。 */
      "--z-boot": 10000
    });
  });

  it("表的声明顺序就是层级顺序：严格递增，不能有人插队", () => {
    const values = Object.values(zTable());
    expect(values.length).toBeGreaterThan(0);
    for (let i = 1; i < values.length; i++) {
      expect(values[i], `第 ${i} 档 ${values[i]} 没比上一档 ${values[i - 1]} 高`).toBeGreaterThan(
        values[i - 1] as number
      );
    }
  });

  it("跨栏的全局档：浮层 < 对话框 < 菜单 < 整屏面板 < Toast < 开机启动层", () => {
    const t = zTable();
    expect(t["--z-popover"]).toBeLessThan(t["--z-dialog"] as number);
    expect(t["--z-dialog"]).toBeLessThan(t["--z-menu"] as number);
    expect(t["--z-menu"]).toBeLessThan(t["--z-drawer"] as number);
    expect(t["--z-drawer"]).toBeLessThan(t["--z-toast"] as number);
    expect(t["--z-toast"]).toBeLessThan(t["--z-boot"] as number);
    expect(t["--z-guide"]).toBeLessThan(t["--z-dialog"] as number);
  });
});

describe("消费点：CSS 与 Vue scoped 一律读 token，不许再写魔数", () => {
  it("没有裸数字 z-index，也没有表里查不到的 token", () => {
    const table = zTable();
    const declarations = zDeclarations();
    expect(declarations.length, "一条 z-index 都没扫到，说明读取口径坏了").toBeGreaterThan(40);
    for (const decl of declarations) {
      const hit = /^var\((--z-[a-z0-9-]+)\)$/.exec(decl.value);
      expect(hit, `${decl.sheet} 写了裸 z-index：${decl.value}`).not.toBeNull();
      expect(table, `${decl.sheet} 用了表里没有的 ${decl.value}`).toHaveProperty(hit?.[1] ?? "");
    }
  });

  it("表与消费双向对齐：没有僵尸 token，也没有漏登记的档位", () => {
    const used = new Set<string>();
    for (const decl of zDeclarations()) {
      const hit = /^var\((--z-[a-z0-9-]+)\)$/.exec(decl.value);
      if (hit?.[1]) used.add(hit[1]);
    }
    expect([...used].sort()).toEqual(Object.keys(zTable()).sort());
  });

  it("关键选择器各就各位（防止把对话框挪成浮层档）", () => {
    const cases: Array<[string, string, string]> = [
      ["styles/dialog.css", ".dialog-backdrop", "z-index: var(--z-dialog)"],
      ["styles/toast.css", ".toast-stack", "z-index: var(--z-toast)"],
      ["styles/material-panel.css", ".material-panel", "z-index: var(--z-popover)"],
      ["styles/agent-pane.css", ".composer-context-menu", "z-index: var(--z-menu)"],
      ["components/story-bible-panel.css", ".bible-overlay", "z-index: var(--z-drawer)"]
    ];
    for (const [sheet, selector, needle] of cases) {
      const block = ruleBlock(sheet, selector);
      expect(block, `${sheet} 里找不到 ${selector}`).not.toBe("");
      expect(block, `${sheet} 的 ${selector} 层级不对`).toContain(needle);
    }
  });

  it("十枚整屏面板归一到同一档，不许再给某一枚单独抬层", () => {
    const expected = [
      "ChapterInventoryPanel.vue",
      // 命令面板（2026-12-01）与整屏面板同一档：它盖住三栏，且要压住对话框。
      "CommandPalette.vue",
      // 导出对话框的样式 2026-12-01 搬到独立样式表（原文件已贴 800 行预算）。
      "export-dialog.css",
      // 回收站（2026-12-01）与其它整屏面板同一档遮罩。
      "trash-panel.css",
      // 场景卡抽屉（2026-12-11）：样式从组件搬到独立表，2026-12-11 一并登记进互斥表。
      "scene-card-panel.css",
      // 灵感卡面板（2026-12-15）：样式外挂成独立表，与其余整屏面板同档 --z-drawer。
      "inspiration-card-panel.css",
      // 开写前取齐 / 九阶段流程 / 审校考据（2026-12-15）：三张新面板同档 --z-drawer。
      "prewrite-panel.css",
      "workflow-panel.css",
      "critique-panel.css",
      // 设定记忆复核（2026-12-15）：同一档遮罩，同进互斥表。
      "setting-memory-panel.css",
      // 免费模型（2026-12-16）：同档 --z-drawer，同进互斥表。
      "free-model-panel.css",
      // 朱雀 AI 文本检测（2026-12-16 从独立窗改成内嵌面板）：同档 --z-drawer，同进互斥表。
      "zhuque-panel.css",
      "NotesPanel.vue",
      "OutlinePanel.vue",
      "PromptTemplatePanel.vue",
      "SearchPanel.vue",
      "WordCountPanel.vue",
      "WritingGoalPanel.vue",
      "story-bible-panel.css"
    ].sort();
    const consumers = zDeclarations()
      .filter((decl) => decl.value === "var(--z-drawer)")
      .map((decl) => (decl.sheet.split("#")[0] ?? "").split("/").at(-1) ?? "");
    expect(consumers.sort()).toEqual(expected);
    for (const sheet of ALL_SHEETS) {
      expect(sheet.css, `${sheet.name} 又引入了整屏面板专属档`).not.toMatch(
        /--z-drawer-(export|search)/
      );
    }
  });
});

describe("面板外框：九张面板只读两枚 token", () => {
  it("token 有定义，panel-kit 自己也在读", () => {
    // 【2026-11-20 · 批次②】--radius-panel 的源头从写死 16px 改成皮肤的 lg 那一档
    // （`var(--skin-radius-lg, 16px)`）——面板族与对话框写死圆角的话，换「直角」皮肤时
    // 工作区不动，只改了皮肤广场的预览。兜底值逐字不变，默认皮肤下界面一字不变。
    expect(rootCss).toContain("--radius-panel: var(--skin-radius-lg, 16px)");
    expect(rootCss).toContain("--shadow-panel: 0 18px 48px var(--shadow-color)");
    expect(panelKit).toContain("border-radius: var(--radius-panel)");
    expect(panelKit).toContain("box-shadow: var(--shadow-panel)");
  });

  it("panel-kit 之外不许再给这九个类写圆角/投影字面量", () => {
    const offenders: string[] = [];
    for (const sheet of ALL_SHEETS) {
      if (sheet.name === "styles/panel-kit.css") continue;
      for (const cls of PANEL_CLASSES) {
        const block = ruleBlock(sheet.name, `.${cls}`);
        for (const decl of block.split(";")) {
          if (!/^[ \t]*(border-radius|box-shadow)[ \t]*:/.test(decl)) continue;
          if (!/:[ \t]*var\(--/.test(decl))
            offenders.push(`${sheet.name} · .${cls} · ${decl.trim()}`);
        }
      }
    }
    expect(offenders, "外框口径又分叉了").toEqual([]);
  });
});

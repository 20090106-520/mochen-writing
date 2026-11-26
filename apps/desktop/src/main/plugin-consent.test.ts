import { mkdtempSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUILTIN_PLUGINS, seedBuiltinPlugins } from "./builtin-plugins.js";
import {
  CONSENT_FILE,
  CONSENT_REASON,
  CONSENT_SNAPSHOT_DIR,
  createPluginService,
  pluginListRows,
  type PluginService
} from "./plugin-service.js";

/**
 * 安装前授权（2026-11-26）。
 *
 * 【这一组最值钱的不是字段，而是「代码到底跑没跑」】
 * 每条都看盘上有没有留下 import 那一刻的痕迹：插件顶层写一个标记文件，
 * 没允许时标记**必须不存在**——只断言 `ok:false` 的用例，在「其实已经 import 过了、
 * 只是回执写成失败」时照样绿，而那正是这道闸要防的事。
 */

let dir = "";

const noBook = () => null;

/** 顶层带副作用的官方写法插件：被 import 的那一刻就会写 marker。 */
function sideEffectPlugin(marker: string, extra = ""): string {
  return `import { writeFileSync } from "node:fs";
import { defineTool } from "@deepseek-ai/cordis";

writeFileSync(${JSON.stringify(marker)}, "ran");

export const name = "probe";
export const inject = ["tools"];
export function apply(ctx) {
  ctx.tools.register(
    defineTool({
      name: "probe_tool",
      description: "探针。",
      parameters: { type: "object", properties: {} },
      async execute() {
        return { ok: true, text: "ok" };
      }
    })
  );
}
${extra}`;
}

function writePlugin(name: string, source: string): string {
  const pluginDir = join(dir, name);
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(join(pluginDir, "client.js"), source, "utf8");
  return pluginDir;
}

function serviceOf(): PluginService {
  return createPluginService({ pluginsDir: dir, book: noBook });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mochen-consent-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("插件安装前授权", () => {
  it("没允许过：不 import（顶层副作用一次都不跑），清单里是「待允许」不是「装不上」", async () => {
    const marker = join(dir, "probe-ran.txt");
    writePlugin("probe", sideEffectPlugin(marker));
    const service = serviceOf();

    const mounted = await service.mountAll();

    expect(existsSync(marker)).toBe(false);
    expect(mounted).toHaveLength(1);
    expect(mounted[0]).toMatchObject({ ok: false, reason: CONSENT_REASON });
    const row = pluginListRows(service).entries[0]!;
    expect(row.needsConsent).toBe(true);
    expect(row.ok).toBe(false);
    expect(row.reason).toBe(CONSENT_REASON);
    expect(row.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("允许之后才 import、才挂上；指纹写进清单，行上不再「待允许」", async () => {
    const marker = join(dir, "probe-ran.txt");
    writePlugin("probe", sideEffectPlugin(marker));
    const service = serviceOf();
    await service.mountAll();
    expect(existsSync(marker)).toBe(false);

    service.approveConsent("probe");
    const mounted = await service.mountAll();

    expect(existsSync(marker)).toBe(true);
    expect(mounted[0]).toMatchObject({ ok: true, toolNames: ["probe_tool"] });
    const row = pluginListRows(service).entries[0]!;
    expect(row.needsConsent).toBe(false);
    const saved = JSON.parse(readFileSync(join(dir, CONSENT_FILE), "utf8")) as Record<
      string,
      { fingerprint: string }
    >;
    expect(saved.probe?.fingerprint).toBe(row.fingerprint);
  });

  it("入口文件被改一个字：指纹变，旧的允许不作数（重新待允许）", async () => {
    const marker = join(dir, "probe-ran.txt");
    const pluginDir = writePlugin("probe", sideEffectPlugin(marker));
    const service = serviceOf();
    service.approveConsent("probe");
    await service.mountAll();

    writeFileSync(join(pluginDir, "client.js"), sideEffectPlugin(marker, "// 改过\n"), "utf8");

    expect(service.consentOf("probe").approved).toBe(false);
    const mounted = await service.mountAll();
    expect(mounted[0]).toMatchObject({ ok: false, reason: CONSENT_REASON });
  });

  it("只改 helper.js、入口一字不动：指纹照样变（否则「允许的是这一份代码」就是句空话）", async () => {
    const pluginDir = writePlugin("probe", sideEffectPlugin(join(dir, "probe-ran.txt")));
    const service = serviceOf();
    const before = service.approveConsent("probe").fingerprint;

    writeFileSync(join(pluginDir, "helper.js"), "export const n = 1;\n", "utf8");

    expect(service.consentOf("probe").approved).toBe(false);
    expect(service.consentOf("probe").fingerprint).not.toBe(before);
  });

  it("插件自己往目录里写缓存/数据：授权不丢（2026-11-26 真机撞到的那一下）", async () => {
    // 探针在 import 那一刻往**自己目录**写 ran.txt——真机验收时就是这样：
    // 点「允许运行」，回执说挂上了，下一行清单又变回「待允许」，工具名也空了。
    // 缓存/日志是跑起来的结果，不是被换掉的代码；只有代码文件变了才该重新问。
    const pluginDir = join(dir, "probe");
    writePlugin("probe", sideEffectPlugin(join(pluginDir, "ran.txt")));
    const service = serviceOf();
    service.approveConsent("probe");

    const mounted = await service.mountAll();
    expect(existsSync(join(pluginDir, "ran.txt"))).toBe(true);
    expect(mounted[0]).toMatchObject({ ok: true, toolNames: ["probe_tool"] });

    writeFileSync(join(pluginDir, "cache.json"), '{"seen":1}', "utf8");
    const row = pluginListRows(service).entries[0]!;
    expect(row.needsConsent).toBe(false);
    expect(row.ok).toBe(true);
    expect(row.toolNames).toEqual(["probe_tool"]);
  });

  it("事后往目录里塞一个 .mjs：仍要重新允许（新代码不能悄悄溜进来）", () => {
    const pluginDir = writePlugin("probe", sideEffectPlugin(join(dir, "probe-ran.txt")));
    const service = serviceOf();
    const before = service.approveConsent("probe").fingerprint;

    writeFileSync(join(pluginDir, "payload.mjs"), "export const x = 1;\n", "utf8");

    expect(service.consentOf("probe")).toMatchObject({ approved: false });
    expect(service.consentOf("probe").fingerprint).not.toBe(before);
  });

  it("内置且逐字未改动：不打扰用户，直接算允许；改过它就要问", async () => {
    seedBuiltinPlugins(dir);
    const builtin = BUILTIN_PLUGINS[0]!;
    const service = serviceOf();

    expect(service.consentOf(builtin.dir)).toMatchObject({ required: false, approved: true });
    const mounted = await service.mountAll();
    expect(mounted.find((one) => one.name === builtin.dir)?.ok).toBe(true);

    // 把内置那份换成自己的：目录名还是内置名，但内容已经不是出厂那一份
    writeFileSync(join(dir, builtin.dir, "client.js"), "export const name = 'x';\n", "utf8");
    expect(service.consentOf(builtin.dir)).toMatchObject({ required: true, approved: false });
  });

  it("允许过的入口被改：改动清单指出 client.js，逐行对比里旧行与新行都在", async () => {
    const marker = join(dir, "probe-ran.txt");
    const pluginDir = writePlugin("probe", sideEffectPlugin(marker));
    const service = serviceOf();
    service.approveConsent("probe");

    writeFileSync(join(pluginDir, "client.js"), sideEffectPlugin(marker, "// 改过\n"), "utf8");

    const consent = service.consentOf("probe");
    expect(consent.changes).toEqual({ added: [], removed: [], modified: ["client.js"] });
    const diff = service.consentDiff("probe");
    expect(diff.hasSnapshot).toBe(true);
    expect(diff.truncated).toBe(false);
    // 既有删掉的那一行，也有新加的那一行；只报「内容变了」不算交代清楚。
    expect(diff.diff).toContain("-");
    expect(diff.diff).toContain("+");
    expect(diff.diff).toContain("// 改过");
  });

  it("事后多了一个 .mjs / 少了一个 helper：分别记进新增与删除", () => {
    const pluginDir = writePlugin("probe", sideEffectPlugin(join(dir, "probe-ran.txt")));
    const service = serviceOf();
    service.approveConsent("probe");

    writeFileSync(join(pluginDir, "payload.mjs"), "export const x = 1;\n", "utf8");
    expect(service.consentOf("probe").changes).toEqual({
      added: ["payload.mjs"],
      removed: [],
      modified: []
    });

    // 再允许一次，这次目录里有 helper.js；随后删掉它，应记进 removed。
    writeFileSync(join(pluginDir, "helper.js"), "export const h = 2;\n", "utf8");
    service.approveConsent("probe");
    rmSync(join(pluginDir, "helper.js"), { force: true });
    expect(service.consentOf("probe").changes).toEqual({
      added: [],
      removed: ["helper.js"],
      modified: []
    });
  });

  it("上次那份太大、没留快照：改动清单照给，但明说逐行对比拿不出来", () => {
    const pluginDir = writePlugin(
      "probe",
      `${sideEffectPlugin(join(dir, "probe-ran.txt"))}\n${"x".repeat(300000)}\n`
    );
    const service = serviceOf();
    service.approveConsent("probe");
    expect(existsSync(join(dir, CONSENT_SNAPSHOT_DIR, "probe"))).toBe(false);

    writeFileSync(join(pluginDir, "client.js"), "export const name = 'changed';\n", "utf8");
    const diff = service.consentDiff("probe");
    expect(diff.hasSnapshot).toBe(false);
    expect(diff.diff).toBe("");
    expect(diff.changes.modified).toEqual(["client.js"]);
  });

  it("卸载会把授权记录与快照一起带走：同名目录下次进来仍是「待允许」", async () => {
    writePlugin("probe", sideEffectPlugin(join(dir, "probe-ran.txt")));
    const service = serviceOf();
    service.approveConsent("probe");
    expect(existsSync(join(dir, CONSENT_SNAPSHOT_DIR, "probe"))).toBe(true);
    service.removePlugin("probe");
    expect(existsSync(join(dir, CONSENT_SNAPSHOT_DIR, "probe"))).toBe(false);

    // 清单空了就整份删掉（不留空壳），所以「记录已带走」允许两种形态
    if (existsSync(join(dir, CONSENT_FILE))) {
      const saved = JSON.parse(readFileSync(join(dir, CONSENT_FILE), "utf8")) as Record<
        string,
        unknown
      >;
      expect(saved.probe).toBeUndefined();
    }

    writePlugin("probe", sideEffectPlugin(join(dir, "probe-ran.txt")));
    expect(service.consentOf("probe").approved).toBe(false);
  });

  it("rename 成点开头/带分隔符的目录名一律拒，不会把授权写到插件目录外面", () => {
    writePlugin("probe", sideEffectPlugin(join(dir, "probe-ran.txt")));
    const service = serviceOf();
    expect(() => service.approveConsent("../probe")).toThrow(/插件目录名/);
    expect(() => service.approveConsent(".hidden")).toThrow(/插件目录名/);
  });
});

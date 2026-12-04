/**
 * 模型配置备份段（2026-12-03）。
 *
 * 【判据】
 * ① 导出：连接与档案原样带走，密钥只以 `Cipher` 密文出现；加密不可用时宁可不带，也不明文。
 * ② 导入：先校验 schema 再写 config.json；解不开的密钥不推翻配置，只回 `keysFailed`。
 * ③ 写完后必须调 `reload`：否则旧的 provider 缓存会在下一次改动时把导入结果盖回去。
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderStoreFile } from "@mochen/contracts";
import type { Cipher, CredentialStore } from "./credential-store.js";
import { exportProviderBackup, restoreProviderBackup } from "./provider-backup.js";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "mochen-provider-backup-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function credentialsOf(seed: Record<string, string> = {}): CredentialStore {
  const values = new Map(Object.entries(seed));
  return {
    async read(ref) {
      return values.get(ref) ?? null;
    },
    async save(ref, key) {
      values.set(ref, key);
    },
    async clear(ref) {
      values.delete(ref);
    },
    async hasLegacy() {
      return false;
    },
    async moveLegacyTo() {}
  };
}

/** 只做可逆置换的假 cipher：能证明「进出都过了它」，不假装自己是加密。 */
function fakeCipher(available = true, decryptThrows = false): Cipher {
  return {
    available,
    encrypt: (plain) => Buffer.from(`enc:${plain}`, "utf8").toString("base64"),
    decrypt: (text) => {
      if (decryptThrows) throw new Error("safeStorage 解不开");
      return Buffer.from(text, "base64").toString("utf8").replace(/^enc:/, "");
    }
  };
}

const STORE: ProviderStoreFile = {
  connections: [
    {
      id: "conn-1",
      providerId: "custom",
      baseURL: "https://api.example/v1",
      authHeader: "bearer",
      thinkingWire: "standard"
    }
  ],
  profiles: [{ id: "p1", connectionId: "conn-1", model: "m3", enabled: true }]
};

async function writeConfig(dir: string, store: unknown): Promise<void> {
  await writeFile(path.join(dir, "config.json"), `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

describe("导出模型配置段", () => {
  it("连接与档案照原样带走；密钥只有密文", async () => {
    const dir = await tempDir();
    await writeConfig(dir, STORE);
    const backup = await exportProviderBackup({
      dir,
      credentials: credentialsOf({ "conn-1": "sk-secret" }),
      cipher: fakeCipher()
    });
    expect(backup.section.store).toEqual(STORE);
    expect(backup.connections).toBe(1);
    expect(backup.keys).toBe(1);
    expect(backup.encrypted).toBe(true);
    const blob = backup.section.keys["conn-1"] ?? "";
    expect(blob).not.toContain("sk-secret");
    expect(Buffer.from(blob, "base64").toString("utf8")).toBe("enc:sk-secret");
  });

  it("safeStorage 不可用：包照出，但不带任何密钥", async () => {
    const dir = await tempDir();
    await writeConfig(dir, STORE);
    const backup = await exportProviderBackup({
      dir,
      credentials: credentialsOf({ "conn-1": "sk-secret" }),
      cipher: fakeCipher(false)
    });
    expect(backup.encrypted).toBe(false);
    expect(backup.section.keys).toEqual({});
  });

  it("本机没有模型配置：store 为 null，不编一份空配置出来", async () => {
    const backup = await exportProviderBackup({
      dir: await tempDir(),
      credentials: credentialsOf(),
      cipher: fakeCipher()
    });
    expect(backup.section.store).toBeNull();
    expect(backup.connections).toBe(0);
  });
});

describe("恢复模型配置段", () => {
  it("解密后写 config.json 与 credential-store，并清缓存", async () => {
    const dir = await tempDir();
    const credentials = credentialsOf();
    const reload = vi.fn(async () => "ok");
    const result = await restoreProviderBackup(
      { dir, credentials, cipher: fakeCipher(), reload },
      {
        store: STORE,
        keys: { "conn-1": Buffer.from("enc:sk-restored", "utf8").toString("base64") }
      }
    );
    expect(result).toMatchObject({ ok: true, connections: 1, keys: 1, keysFailed: 0 });
    expect(JSON.parse(await readFile(path.join(dir, "config.json"), "utf8"))).toEqual(STORE);
    expect(await credentials.read("conn-1")).toBe("sk-restored");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("换机器解不开：连接照常恢复，只报密钥没恢复", async () => {
    const dir = await tempDir();
    const reload = vi.fn(async () => "ok");
    const result = await restoreProviderBackup(
      { dir, credentials: credentialsOf(), cipher: fakeCipher(true, true), reload },
      {
        store: STORE,
        keys: { "conn-1": "Zm9yZWlnbi1tYWNoaW5l" }
      }
    );
    expect(result.ok).toBe(true);
    expect(result.keys).toBe(0);
    expect(result.keysFailed).toBe(1);
    expect(result.message).toContain("重新填写");
    expect(JSON.parse(await readFile(path.join(dir, "config.json"), "utf8"))).toEqual(STORE);
  });

  it("坏配置整段拒收：不写盘、不调 reload", async () => {
    const dir = await tempDir();
    const reload = vi.fn(async () => "ok");
    const result = await restoreProviderBackup(
      { dir, credentials: credentialsOf(), cipher: fakeCipher(), reload },
      {
        store: {
          connections: [],
          profiles: [{ id: "x", connectionId: "nope", model: "m" }]
        } as never,
        keys: {}
      }
    );
    expect(result.ok).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("空的 store 不误删本机配置（只回 0，不动盘）", async () => {
    const dir = await tempDir();
    await writeConfig(dir, STORE);
    const result = await restoreProviderBackup(
      { dir, credentials: credentialsOf(), cipher: fakeCipher() },
      { store: null, keys: {} }
    );
    expect(result).toMatchObject({ ok: true, connections: 0 });
    expect(JSON.parse(await readFile(path.join(dir, "config.json"), "utf8"))).toEqual(STORE);
  });
});

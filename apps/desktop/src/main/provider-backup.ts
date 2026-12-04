/**
 * 设置备份里的模型配置段（2026-12-03）。
 *
 * 【病灶】设置包原本只带「不是密钥的那部分设置」：API Key 住 credential-store，
 * `providerView()` 只回掩码，渲染层拿不到，所以导出包换台机器后模型全得重填。
 * 但密钥也不可能从渲染层递：那等于把「密钥不过 IPC」这条硬边界拆掉。
 *
 * 【判据】整段由主进程读写：
 * ① 导出：主进程直接读 config.json + credential-store，用 `safeStorage`（Cipher）把每条
 *    连接的密钥加密成 base64；渲染层只收到「带了几条」的数字。
 * ② 导入：渲染层只把包里那段密文（字符串）递回来，解密、校验 store schema、写 config.json
 *    与 credential-store 全在主进程；任何一条解不开都不挡其余连接的配置恢复。
 * ③ 换机器时 safeStorage 解不开是常态而不是故障：如实回 `keysFailed`，界面据此说「请重填」。
 *
 * 恢复后必须让 `provider-settings` 丢掉内存缓存（`reload`），否则用户在重启前改一次模型
 * 就会把刚导入的 config.json 用旧的缓存整份盖回去。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  migrateProviderStore,
  providerStoreFileSchema,
  type ProviderStoreFile,
  type SettingsBackupProviderImportResult,
  type SettingsBackupProviderSection
} from "@mochen/contracts";
import { defaultAtomicFs, writeFileAtomic } from "@mochen/fs-store";
import type { Cipher, CredentialStore } from "./credential-store.js";

export interface ProviderBackupDeps {
  /** appData 下 provider 配置目录（config.json 与 secrets/ 都在这里）。 */
  dir: string;
  credentials: CredentialStore;
  /** safeStorage 包装；available=false 时导出仍成功，只是不带密钥。 */
  cipher: Cipher;
  /** 恢复后清缓存；失败不阻断导入结果。 */
  reload?: () => Promise<unknown>;
}

export interface ProviderBackupExport {
  section: SettingsBackupProviderSection;
  connections: number;
  keys: number;
  encrypted: boolean;
}

function isStringMap(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

async function readStore(dir: string): Promise<ProviderStoreFile | null> {
  const file = path.join(dir, "config.json");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(
      `模型配置文件读取失败（${error instanceof Error ? error.message : String(error)}）。`,
      { cause: error }
    );
  }
  if (raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error("模型配置文件不是有效 JSON，无法导出。", { cause: error });
  }
  return migrateProviderStore(parsed).store;
}

export async function exportProviderBackup(
  deps: ProviderBackupDeps
): Promise<ProviderBackupExport> {
  const store = await readStore(deps.dir);
  const keys: Record<string, string> = {};
  if (deps.cipher.available && store !== null) {
    for (const connection of store.connections) {
      try {
        const key = await deps.credentials.read(connection.id);
        if (key !== null && key !== "") keys[connection.id] = deps.cipher.encrypt(key);
      } catch (error) {
        // 读坏一条只影响它自己：其余连接的密钥照常带走，失败数回给界面。
        console.error(`导出连接 ${connection.id} 的密钥失败`, error);
      }
    }
  }
  return {
    section: { store, keys },
    connections: store?.connections.length ?? 0,
    keys: Object.keys(keys).length,
    encrypted: deps.cipher.available
  };
}

/**
 * 恢复模型配置段。
 *
 * 顺序是「先校验 → 再写 config.json → 最后逐条写密钥 → 清缓存」：
 * config 先落盘，用户至少拿回连接与模型清单；密钥写坏几条只报数，不推翻已恢复的配置。
 */
export async function restoreProviderBackup(
  deps: ProviderBackupDeps,
  section: SettingsBackupProviderSection
): Promise<SettingsBackupProviderImportResult> {
  if (section === null || typeof section !== "object" || !isStringMap(section.keys)) {
    return {
      ok: false,
      connections: 0,
      keys: 0,
      keysFailed: 0,
      message: "包里的模型配置段形状不对，没有导入。"
    };
  }
  if (section.store === null) {
    return { ok: true, connections: 0, keys: 0, keysFailed: 0 };
  }
  const checked = providerStoreFileSchema.safeParse(section.store);
  if (!checked.success) {
    return {
      ok: false,
      connections: 0,
      keys: 0,
      keysFailed: 0,
      message: "包里的模型配置形状不对，没有导入。"
    };
  }
  const store = checked.data;

  let keysFailed = 0;
  const plainKeys: Record<string, string> = {};
  for (const [connectionId, blob] of Object.entries(section.keys)) {
    try {
      plainKeys[connectionId] = deps.cipher.decrypt(blob);
    } catch {
      // 换机器时 safeStorage 解不开是预期：继续恢复配置，只记账。
      keysFailed += 1;
    }
  }

  await writeFileAtomic(
    path.join(deps.dir, "config.json"),
    `${JSON.stringify(store, null, 2)}\n`,
    defaultAtomicFs
  );

  let keys = 0;
  for (const [connectionId, key] of Object.entries(plainKeys)) {
    try {
      await deps.credentials.save(connectionId, key);
      keys += 1;
    } catch (error) {
      keysFailed += 1;
      console.error(`写入连接 ${connectionId} 的密钥失败`, error);
    }
  }

  try {
    await deps.reload?.();
  } catch (error) {
    // 缓存没清掉不影响盘上结果，但重启前改模型会用旧缓存覆盖；如实提示。
    console.error("导入后刷新模型配置缓存失败", error);
    return {
      ok: true,
      connections: store.connections.length,
      keys,
      keysFailed,
      message: "模型配置已写入，但当前会话还是旧缓存；重启后再修改模型设置。"
    };
  }

  return {
    ok: true,
    connections: store.connections.length,
    keys,
    keysFailed,
    ...(keysFailed === 0
      ? {}
      : { message: "有一部分密钥在本机解不开（多见于换机器），连接已恢复，请重新填写这些密钥。" })
  };
}

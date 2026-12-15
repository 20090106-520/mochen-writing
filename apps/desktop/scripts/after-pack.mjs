/**
 * 打包收尾：把摊平好的 DSH 运行时拷进 `resources/dsh`（2026-12-13）。
 *
 * 【为什么不用 electron-builder 的 `extraResources`】配置写了、日志也打了
 * 「copying … to resources\dsh」，可产物里就是没有——同样的 `from`/`to` 换了写法依旧，
 * 属于那边的不确定行为。这个钩子是 `await` 到底的普通 `fs` 复制，结果一眼可验。
 *
 * 源目录由 `scripts/stage-dsh-runtime.mjs` 在打包前摊平出来（`pnpm dist` / `dist:dir` 的第一步）。
 * 运行时由 `src/main/dsh-host-boot.ts` 的 `modulesDir` 指向这里。
 */
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export default async function afterPack(context) {
  const source = join(context.packager.projectDir, "build", "dsh-runtime", "node_modules");
  if (!existsSync(source)) {
    throw new Error(`没找到摊平好的 DSH 运行时：${source}（先跑 scripts/stage-dsh-runtime.mjs）。`);
  }
  const target = join(context.appOutDir, "resources", "dsh", "node_modules");
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true, dereference: true });
  console.log(`[dsh] 运行时已拷入 ${target}`);
}

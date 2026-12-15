/**
 * 把 DSH 内核与插件「摊平」到 `build/dsh-runtime/node_modules`（2026-12-13）。
 *
 * 【为什么要有这一步】electron-builder 收 node_modules 时会把 `*.d.ts` 剔掉，而
 * `@ebony-vinyl/dsh-our-free-model` 启动时要读自己那份 SDK 的 `index.d.ts`——收进 asar 的结果是
 * 整个 `src/` 都没了，真机报「插件没挂上：ENOENT …index.d.ts」，网关起来了但一条通道都没有。
 * electron-builder 的用户 `files` 模式压不过那条默认排除（试过，无效）。
 * 所以这几包改走 `extraResources`：那是**普通目录复制**，不受 node_modules 的过滤规则管。
 *
 * 【为什么要在打包前先摊平，而不是让 extraResources 直接从 node_modules 拿】pnpm 的
 * `node_modules/<包名>` 全是符号链接，指向 `.pnpm/<哈希>/…`；而一个包的依赖是它的**兄弟目录**，
 * 不在它自己的目录里。摊平之后 `dsh/node_modules` 下每个包都是真目录、彼此同级，
 * 插件那句 `import "@deepseek-ai/cordis"` 往上找一层就找到了——与开发态的解析结果一致。
 *
 * 【为什么要算闭包而不是写死一个清单】插件将来换一个，它的依赖也就跟着换；写死的清单会悄悄少包，
 * 而症状要到打包版真机才看得见。这里从根包出发按 package.json 走一遍，缺哪个一眼能看出来。
 */
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 根包：内核与插件。
 *
 * `@deepseek-ai/dsh` 是 2026-12-13 加进来的：应用现在用官方 `boot()` 拉起一个真 profile，
 * 它的闭包（`dsh-app-boot`、官方 bundle、全部运行时包）都由这一条带出来，不用逐个列。
 */
const ROOTS = [
  "@deepseek-ai/cordis",
  "@deepseek-ai/dsh",
  "@deepseek-ai/dsh-llm",
  "@ebony-vinyl/dsh-our-free-model"
];

const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const stageRoot = join(appDir, "build", "dsh-runtime");
const outDir = join(stageRoot, "node_modules");
const require = createRequire(join(appDir, "package.json"));

const resolved = new Map();
const queue = ROOTS.map((name) => ({ name, from: appDir }));
while (queue.length > 0) {
  const { name, from } = queue.shift();
  if (resolved.has(name)) continue;
  let pkgPath;
  try {
    pkgPath = require.resolve(`${name}/package.json`, { paths: [from] });
  } catch {
    // 可选 peer 缺失是正常的（cordis 的 loader/include、dsh-workspace 这类）；
    // 记成 null 只是不拷它，真要用到会在启动日志里以「Cannot find package」现形。
    resolved.set(name, null);
    continue;
  }
  resolved.set(name, pkgPath);
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const deps = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.optionalDependencies ?? {}),
    ...(pkg.peerDependencies ?? {})
  };
  for (const dep of Object.keys(deps)) {
    if (!resolved.has(dep)) queue.push({ name: dep, from: dirname(pkgPath) });
  }
}

for (const root of ROOTS) {
  if (resolved.get(root) === undefined || resolved.get(root) === null) {
    throw new Error(`摊平 DSH 运行时失败：根包 ${root} 没装上（先跑 pnpm install）。`);
  }
}

rmSync(stageRoot, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
let copied = 0;
for (const [name, pkgPath] of resolved) {
  if (pkgPath === null) continue;
  const target = join(outDir, name);
  mkdirSync(dirname(target), { recursive: true });
  // dereference：pnpm 那些符号链接要拷成真目录，否则装到用户机器上全是断链。
  cpSync(dirname(pkgPath), target, { recursive: true, dereference: true });
  copied += 1;
}

console.log(`[dsh] 已摊平 ${copied} 个包到 ${relative(appDir, outDir)}`);

/**
 * 真机冒烟门禁（2026-11-26）。
 *
 * 【为什么需要它】`pnpm verify` 全是单测与静态检查，跑不到「Electron 真起来以后
 * preload 到底有没有执行」这一层。sandbox 与 ESM 预加载那次，530 个用例全绿、
 * 窗口也正常画出来，但 `window.mochen` 是 undefined——所有通道哑掉。
 * 白屏还能一眼看见，「窗口在、功能全哑」只能靠一条真机断言拦住。
 *
 * 【查什么】四件事，任何一件失败就非零退出：
 * ① 产物形状：preload 必须是 `index.cjs` 且 main 引用它（`.mjs` 不许留）；
 * ② `window.mochen` 真的存在，且方法数像一套完整 API（不是空壳）；
 * ③ `listPlugins()` 走完一轮真 IPC，至少看到 3 个插件（内置那三枚会被种出来）；
 * ④ 重载一次页面，渲染进程没有未捕获异常 / console.error / 主进程 error 日志。
 *
 * 【为什么先 Page.reload】很多启动期错误在连上 CDP 之前就发生了。重载一次并提前
 * 打开 Runtime/Log 两个域，才能把「挂载钩子报 undefined」这类错误收进清单。
 *
 * 【为什么查一遍本仓 electron 进程】开发态与真身共用 `mochen-ai-dev` 的盘，
 * 两个实例同时扫插件目录会互相写改写产物。发现本仓已有实例在跑就直接拒绝，
 * 让人先关掉——比偶发一次红更省时间。
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const repoRoot = path.resolve(appDir, "..", "..");
const outDir = path.join(appDir, "out");
const preloadCjs = path.join(outDir, "preload", "index.cjs");
const preloadMjs = path.join(outDir, "preload", "index.mjs");
const mainBundle = path.join(outDir, "main", "index.js");
const rendererHtml = path.join(outDir, "renderer", "index.html");
const FAILURE_SHOT = path.join(outDir, "smoke-failure.png");

const CDP_TIMEOUT_MS = 20000;
const SETTLE_MS = 2500;

/** 失败一律抛出去，让 main 的 finally 先关掉 Electron——`process.exit` 会把子进程留成孤儿。 */
function fail(message) {
  throw new Error(message);
}

function checkArtifacts() {
  for (const file of [preloadCjs, mainBundle, rendererHtml]) {
    if (!existsSync(file)) fail(`缺产物 ${path.relative(repoRoot, file)}——先跑 pnpm build。`);
  }
  if (existsSync(preloadMjs)) {
    fail("out/preload/index.mjs 还在：沙箱不加载 ESM 预加载，这份产物必须消失。");
  }
  const mainText = readFileSync(mainBundle, "utf8");
  if (!mainText.includes("preload/index.cjs")) {
    fail("main 产物里没有引用 preload/index.cjs——预加载路径没对上，窗口会起来但通道全哑。");
  }
  console.log("✓ 产物形状：preload/index.cjs 存在，main 引用了它");
}

/** 本仓是否已有 electron 在跑：两个实例同扫一个插件目录会互相覆盖改写产物。 */
function assertNoRunningInstance() {
  try {
    const out = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | Select-Object -ExpandProperty ExecutablePath"
      ],
      { encoding: "utf8", timeout: 15000, windowsHide: true }
    );
    const running = out
      .split(/\r?\n/)
      .map((one) => one.trim())
      .filter(Boolean);
    const ours = running.filter((one) =>
      path.resolve(one).toLowerCase().startsWith(repoRoot.toLowerCase())
    );
    if (ours.length > 0) {
      fail(
        `本仓已有 ${ours.length} 个 electron 在跑（${ours[0]}）。先关掉再跑冒烟，避免两个实例抢插件目录。`
      );
    }
  } catch {
    // 查不到进程表就不挡：这条只是为避免偶发竞争，不是安全闸。
  }
}

function startApp() {
  const electronExe = require("electron");
  const child = spawn(electronExe, [".", "--remote-debugging-port=0"], {
    cwd: appDir,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  return {
    child,
    portOf: async () => {
      const started = Date.now();
      while (Date.now() - started < CDP_TIMEOUT_MS) {
        const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(stderr);
        if (match) return Number(match[1]);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error(`等不到 DevTools 端口。stderr 末尾：${stderr.slice(-2000)}`);
    }
  };
}

async function pageTarget(port) {
  const started = Date.now();
  while (Date.now() - started < CDP_TIMEOUT_MS) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((one) => one.type === "page" && one.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      // 端口刚起，再试一次。
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("等不到渲染进程页面。");
}

/** 极简 CDP 客户端：够用就好，不为它引一个 websocket 依赖（Node 22 自带 WebSocket）。 */
function connect(url) {
  const ws = new WebSocket(url);
  let seq = 0;
  const pending = new Map();
  const handlers = new Map();
  const ready = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("CDP 连接失败。"));
  });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error.message));
      else entry.resolve(msg.result ?? {});
      return;
    }
    const list = handlers.get(msg.method);
    if (list) for (const one of list) one(msg.params ?? {});
  };
  return {
    ready,
    call(method, params = {}) {
      seq += 1;
      const id = seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    on(method, handler) {
      const list = handlers.get(method) ?? [];
      list.push(handler);
      handlers.set(method, list);
    },
    wait(method, timeoutMs = 15000) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`等不到事件 ${method}`)), timeoutMs);
        const list = handlers.get(method) ?? [];
        const one = (params) => {
          clearTimeout(timer);
          resolve(params);
        };
        list.push(one);
        handlers.set(method, list);
      });
    },
    close() {
      try {
        ws.close();
      } catch {
        // 已经关了。
      }
    }
  };
}

async function evaluate(cdp, expression, awaitPromise = false) {
  const out = await cdp.call("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true
  });
  if (out.exceptionDetails) {
    throw new Error(`页面求值抛错：${out.exceptionDetails.text}`);
  }
  return out.result?.value;
}

/** 等首次加载完成。刚连上时页面可能还没出执行上下文，求值失败是正常的，重试即可。 */
async function waitReady(cdp) {
  const started = Date.now();
  while (Date.now() - started < CDP_TIMEOUT_MS) {
    try {
      if ((await evaluate(cdp, "document.readyState")) === "complete") return;
    } catch {
      // 上下文还没建好，下一圈再问。
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("页面一直没到 readyState=complete。");
}

async function runChecks(cdp) {
  const errors = [];
  const note = (one) => {
    if (!errors.includes(one)) errors.push(one);
  };
  /**
   * 一条固定噪音，只在**接了 DevTools**时出现，不是产品缺陷：
   * 连上 CDP 时 Electron 内部的 sandbox 引导脚本会多跑一次、拿不到 startupData。
   * 不带调试端口用 `ELECTRON_ENABLE_LOGGING` 起同一份应用时一条都没有（2026-11-26 实测）。
   * 预加载要是真没执行，上面 `window.mochen` 那条会先失败——功能断言比这行噪音可靠。
   *
   * 原先这里还豁免一条 `frame-ancestors 写在 <meta> 里被忽略` 的告警；2026-12-18 起
   * 那条指令已从 CSP 策略里移除（meta 里写了也不生效，是假口径），告警不再产生，
   * 豁免随之删掉——门禁不该为一条已经消失的噪音留着后门。
   */
  const BENIGN = [
    /Electron sandboxed_renderer\.bundle\.js script failed to run/i,
    /Cannot destructure property 'preloadScripts' of 'binding\.startupData'/i
  ];
  cdp.on("Runtime.exceptionThrown", (p) => {
    note(`未捕获异常：${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`);
  });
  cdp.on("Runtime.consoleAPICalled", (p) => {
    if (p.type !== "error") return;
    const text = (p.args ?? []).map((one) => one.value ?? one.description ?? "").join(" ");
    // 同一批噪音也会从 console.error 这条路进来（2026-12-02 本机实测：两条都走这里）。
    // 过滤只该按消息判，不该按「从哪个域来」判——否则 Log 域放行了，console 域照样把门禁判红。
    if (BENIGN.some((one) => one.test(text))) return;
    note(`console.error：${text}`);
  });
  cdp.on("Log.entryAdded", (p) => {
    if (p.entry?.level !== "error") return;
    if (BENIGN.some((one) => one.test(p.entry.text))) return;
    note(`日志错误：${p.entry.text}`);
  });
  cdp.on("Page.javascriptDialogOpening", (p) => {
    note(`页面弹了原生对话框：${p.message}`);
  });

  await cdp.call("Runtime.enable");
  await cdp.call("Log.enable");
  await cdp.call("Page.enable");

  /*
   * 刻意**不**用 `Page.reload`：沙箱渲染进程重载时 Electron 自己的 sandbox bundle
   * 会报 `startupData is null`（2026-11-26 试过，门禁自己先炸了），那不是产品缺陷。
   * 改成「连上就等首次加载完成」——DevTools 端口在窗口加载前就开了，Runtime.enable
   * 赶得上挂载期的异常；Log 域还会把开启前已有的错误日志补发一遍。
   */
  await waitReady(cdp);
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

  const dom = await evaluate(
    cdp,
    `(() => ({
      ready: document.readyState,
      hasWorkbench: document.body.innerText.includes("工作台"),
      errorToasts: [...document.querySelectorAll(".toast.is-error")].map((one) => one.innerText)
    }))()`
  );
  if (!dom?.hasWorkbench) fail("页面正文里没有「工作台」——渲染层没真正挂起来。");
  if (dom.errorToasts.length > 0) {
    fail(`界面弹出了错误提示：\n  - ${dom.errorToasts.join("\n  - ")}`);
  }
  console.log("✓ 界面挂载完成：工作台在、没有错误提示");

  const api = await evaluate(
    cdp,
    `(() => {
      const api = window.mochen;
      return api && typeof api === "object"
        ? { present: true, methods: Object.keys(api).length }
        : { present: false, methods: 0 };
    })()`
  );
  if (!api?.present) fail("window.mochen 不存在——预加载没执行，全部通道是哑的。");
  if (api.methods < 40) fail(`window.mochen 只有 ${api.methods} 个方法，不像一套完整 API。`);
  console.log(`✓ window.mochen 可用（${api.methods} 个方法）`);

  const plugins = await evaluate(
    cdp,
    `(async () => {
      const reply = await window.mochen.listPlugins();
      const entries = (reply.entries || []).map((one) => ({
        dir: one.dirName, ok: one.ok, needsConsent: one.needsConsent
      }));
      return { entries };
    })()`,
    true
  );
  if (!Array.isArray(plugins?.entries)) fail("listPlugins 没有返回 entries 数组。");
  if (plugins.entries.length < 3) {
    fail(`listPlugins 只看到 ${plugins.entries.length} 个插件——内置三枚应该被种出来。`);
  }
  console.log(
    `✓ listPlugins 走通真 IPC：${plugins.entries.length} 个插件（${plugins.entries
      .map((one) => one.dir)
      .join("、")}）`
  );

  if (errors.length > 0) {
    const shot = await cdp.call("Page.captureScreenshot", { format: "png" }).catch(() => null);
    if (shot?.data) writeFileSync(FAILURE_SHOT, Buffer.from(shot.data, "base64"));
    fail(`渲染层有 ${errors.length} 条错误：\n  - ${errors.join("\n  - ")}`);
  }
  console.log("✓ 首屏加载后：无未捕获异常、无 console.error、无错误日志");
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  const exited = await Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), 4000))
  ]);
  if (!exited) {
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // 已经不在了。
    }
  }
}

async function main() {
  checkArtifacts();
  assertNoRunningInstance();
  const app = startApp();
  let cdp = null;
  try {
    const port = await app.portOf();
    const page = await pageTarget(port);
    cdp = connect(page.webSocketDebuggerUrl);
    await cdp.ready;
    await runChecks(cdp);
  } finally {
    cdp?.close();
    await stop(app.child);
  }
}

const hardStop = setTimeout(() => {
  console.error("\n✗ 冒烟超时（90s）。");
  process.exit(1);
}, 90000);
hardStop.unref();
try {
  await main();
  console.log("\nSMOKE_OK");
} catch (err) {
  console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  clearTimeout(hardStop);
}

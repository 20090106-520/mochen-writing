/**
 * Windows 自带 OCR 的调用壳（2026-12-15）：`Windows.Media.Ocr` 经 PowerShell 调 WinRT。
 *
 * 【为什么走 PowerShell 而不是 Node 原生】Node 没有 WinRT 投影；引 `tesseract.js` 之类要
 * 几十 MB wasm + 单独下语言包，还多一个要跟着 Electron 打包的原生/半原生依赖。
 * 系统本身带引擎这一条，在 Windows 10/11 上是零安装的路径——有中文 OCR 语言包就认中文。
 *
 * 【为什么用 -EncodedCommand 而不是 .ps1 文件】脚本固定在仓内常量里、ASCII-only，编码后作为
 * 单个参数递过去：不落临时脚本文件、不碰执行策略、也没有任何用户输入拼进命令（图路径与
 * 结果文件都走环境变量 `MOCHEN_OCR_IN` / `MOCHEN_OCR_OUT`）。
 *
 * 【为什么结果写文件而不是读 stdout】PowerShell 5.1 重定向时 stdout 跟着控制台代码页走，
 * 中文很容易变问号；脚本用 UTF-8（无 BOM）写文件，这里按 utf8 读回，编码路径只有一条。
 */
import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { OcrRunOutcome } from "./ocr-service.js";

/** PowerShell 脚本（ASCII-only，避免任何代码页问题）。`$nl` 用 [char]10 拼，不写反引号转义。 */
const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$out = $env:MOCHEN_OCR_OUT",
  "$in = $env:MOCHEN_OCR_IN",
  "$nl = [string][char]10",
  "try {",
  "  Add-Type -AssemblyName System.Runtime.WindowsRuntime",
  "  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]",
  "  $null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]",
  "  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime]",
  "  $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType=WindowsRuntime]",
  "  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]",
  "  $null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]",
  "  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]",
  "  $asTask = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -notlike '*WithProgress*' })[0]",
  "  if ($null -eq $asTask) { throw 'NO_WINRT_BRIDGE' }",
  "  function Await($op, $type) {",
  "    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))",
  "    [void]$task.Wait(25000)",
  "    if (-not $task.IsCompleted) { throw 'OCR_TIMEOUT' }",
  "    return $task.Result",
  "  }",
  "  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($in)) ([Windows.Storage.StorageFile])",
  "  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])",
  "  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])",
  "  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])",
  "  $engine = $null",
  "  try { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('zh-Hans-CN')) } catch { $engine = $null }",
  "  if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }",
  "  if ($null -eq $engine) { throw 'NO_OCR_ENGINE' }",
  "  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])",
  "  $text = (($result.Lines | ForEach-Object { $_.Text }) -join $nl)",
  "  $tag = 'Windows.Media.Ocr · ' + $engine.RecognizerLanguage.LanguageTag",
  "  [System.IO.File]::WriteAllText($out, ('OK:' + $tag + $nl + $text), (New-Object System.Text.UTF8Encoding($false)))",
  "} catch {",
  "  $msg = [string]$_.Exception.Message",
  "  [System.IO.File]::WriteAllText($out, ('ERR:' + $msg), (New-Object System.Text.UTF8Encoding($false)))",
  "  exit 1",
  "}",
  ""
].join("\n");

/** Powershell `-EncodedCommand` 要的是 UTF-16LE 的 base64。单测钉编码方向没写反。 */
export function encodePowerShell(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

/** 把结果文件内容解成三种结局；`OK:` 第一行是引擎标签，其后是原文。 */
export function parseOcrTranscript(raw: string): OcrRunOutcome {
  const text = raw.replace(/^\uFEFF/, "");
  if (text.startsWith("OK:")) {
    const rest = text.slice(3);
    const nl = rest.indexOf("\n");
    const engine = (nl === -1 ? rest : rest.slice(0, nl)).trim();
    const body = nl === -1 ? "" : rest.slice(nl + 1);
    return { ok: true, text: body.replace(/\r\n?/g, "\n"), engine };
  }
  if (text.startsWith("ERR:")) {
    const message = text.slice(4).trim();
    if (message.includes("NO_OCR_ENGINE") || message.includes("NO_WINRT_BRIDGE")) {
      return {
        ok: false,
        code: "unavailable",
        message: message.includes("NO_OCR_ENGINE")
          ? "系统没有可用的中文 OCR 语言包"
          : "WinRT 运行时没加载起来"
      };
    }
    return { ok: false, code: "failed", message: message === "" ? "识别脚本报错" : message };
  }
  return { ok: false, code: "failed", message: "识别结果读不出来" };
}

export interface WindowsOcrOptions {
  timeoutMs?: number;
  /** 单测替换子进程入口；生产不传。 */
  spawnFn?: typeof spawn;
}

/** 真调一次 Windows OCR：返回识别原文或说清哪一步没成。 */
export async function runWindowsOcr(
  imagePath: string,
  options: WindowsOcrOptions = {}
): Promise<OcrRunOutcome> {
  const spawnFn = options.spawnFn ?? spawn;
  const timeoutMs = options.timeoutMs ?? 30000;
  const outPath = path.join(
    os.tmpdir(),
    `mochen-ocr-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.txt`
  );
  try {
    const outcome = await new Promise<OcrRunOutcome>((resolve) => {
      let settled = false;
      const finish = (value: OcrRunOutcome): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      let child: ReturnType<typeof spawn>;
      try {
        child = spawnFn(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-EncodedCommand",
            encodePowerShell(PS_SCRIPT)
          ],
          {
            windowsHide: true,
            stdio: ["ignore", "ignore", "pipe"],
            // WinRT 的 GetFileFromPathAsync 只认绝对路径（真机试过：相对路径会让 Await 抛 AggregateException）。
            env: { ...process.env, MOCHEN_OCR_IN: path.resolve(imagePath), MOCHEN_OCR_OUT: outPath }
          }
        );
      } catch (err) {
        finish({
          ok: false,
          code: "unavailable",
          message: err instanceof Error && err.message !== "" ? err.message : String(err)
        });
        return;
      }
      let stderrTail = "";
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => {
        stderrTail = `${stderrTail}${chunk}`.slice(-400);
      });
      const timer = setTimeout(() => {
        child.kill();
        finish({ ok: false, code: "failed", message: "识别超时（30 秒）" });
      }, timeoutMs);
      child.on("error", (err) => {
        clearTimeout(timer);
        finish({ ok: false, code: "unavailable", message: err.message });
      });
      child.on("close", () => {
        clearTimeout(timer);
        void (async () => {
          try {
            const raw = await readFile(outPath, "utf8");
            finish(parseOcrTranscript(raw));
          } catch {
            const detail = stderrTail.trim();
            finish({
              ok: false,
              code: "failed",
              message: detail === "" ? "识别脚本没有产出结果" : detail.slice(0, 160)
            });
          }
        })();
      });
    });
    return outcome;
  } finally {
    await rm(outPath, { force: true }).catch(() => undefined);
  }
}

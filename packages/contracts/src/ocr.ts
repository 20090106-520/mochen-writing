/**
 * 参考图 OCR（2026-12-15）：把一张截图 / 参考图里的字认出来，交给渲染层整理成设定描述。
 *
 * 【为什么 OCR 在主进程、而且没有参数】与壁纸 / 素材上传同一条规矩：
 * 选图框在主进程弹，读图与识别也在主进程；渲染层连一个路径都递不进来，
 * 于是「让页面指一个磁盘任意位置的文件去读」这条路在这一层不存在。
 *
 * 【为什么先用 Windows 自带 OCR】不引第三方引擎（tesseract / wasm 动辄几十 MB、还要额外下载语言包）：
 * Windows 10/11 自带 `Windows.Media.Ocr`，系统装了中文语言包就能认中文。
 * 它没有就**诚实说没有**（`unavailable`），不退回一个悄悄乱认的假结果。
 *
 * 【为什么结果里要有 engine / lineCount / truncated】识别不是"成功/失败"两态：
 * 哪个语言包认的、认了几行、有没有被上限截断，作者看一眼就知道这份字可不可信。
 */

/** 认的源图扩展名（小写比较）。全是 `BitmapDecoder` 能解的常见位图格式。 */
export const OCR_SOURCE_EXTS = ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"] as const;

/** 原图上限。OCR 引擎本身对长边也有上限（10000px），这一条只挡"选错文件"。 */
export const OCR_MAX_SOURCE_BYTES = 20 * 1024 * 1024;

/** 回传上限：认出来几千行时别把整段 OCR 噪声塞过 IPC。截了多少要明说（`truncated`）。 */
export const OCR_MAX_LINES = 120;
export const OCR_MAX_CHARS = 12000;

export type OcrRejectReason =
  "unsupported" | "too-large" | "unreadable" | "empty" | "unavailable" | "failed";

/** 选图并识别的回话。`canceled` 是用户自己关框，`rejected` 必须说清为什么没成。 */
export type OcrPickResult =
  | {
      status: "ok";
      /** 识别出的原文（行与行以 \n 分隔，尚未做中文去空格等清洗——清洗在渲染层 utils/ocr-setting）。 */
      text: string;
      lineCount: number;
      truncated: boolean;
      sourceName: string;
      /** 认字用的引擎与语言（例：`Windows.Media.Ocr · zh-Hans-CN`）。 */
      engine: string;
    }
  | { status: "canceled" }
  | { status: "rejected"; reason: OcrRejectReason; message: string };

/** 一句人话：每种拒绝都要说得出口，不拿"识别失败"一句糊过去。 */
export function ocrRejectMessage(reason: OcrRejectReason, detail?: string): string {
  const extra = detail === undefined || detail.trim() === "" ? "" : `（${detail.trim()}）`;
  switch (reason) {
    case "unsupported":
      return `这个格式读不了。用 ${OCR_SOURCE_EXTS.join(" / ")} 其中一种再试。`;
    case "too-large":
      return `这张图超过 ${Math.round(OCR_MAX_SOURCE_BYTES / 1024 / 1024)} MB，换一张小些的，或者截小一点再试。`;
    case "unreadable":
      return "这张图打不开（可能已经损坏，或者不是真正的图片文件）。";
    case "empty":
      return "图里没认出文字——换一张字大一点、清楚一点的图，或者把文字直接贴到下面。";
    case "unavailable":
      return `这台机器上没能启用系统自带的 OCR 引擎${extra}——可以把图里的文字直接贴到下面，再整理成设定描述。`;
    case "failed":
      return `识别时出错了${extra}——可以把图里的文字直接贴到下面，再整理成设定描述。`;
  }
}

/** 文件名是不是认得的图片。只看扩展名——真解码在 Windows OCR 那一步，它才是真判据。 */
export function ocrSourceAccepted(fileName: string): boolean {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return false;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return (OCR_SOURCE_EXTS as readonly string[]).includes(ext);
}

/**
 * 把 OCR 原文按行数与字数上限收口。返回截断后的文本与是否截过——
 * 不做这里就直接 `slice` 会悄悄丢尾巴，作者还以为图里就这些字。
 */
export function clipOcrText(raw: string): { text: string; lineCount: number; truncated: boolean } {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  let truncated = false;
  let kept = lines;
  if (lines.length > OCR_MAX_LINES) {
    kept = lines.slice(0, OCR_MAX_LINES);
    truncated = true;
  }
  let text = kept.join("\n").replace(/\s+$/, "");
  if (text.length > OCR_MAX_CHARS) {
    text = text.slice(0, OCR_MAX_CHARS);
    truncated = true;
  }
  return {
    text,
    lineCount: kept.filter((line) => line.trim() !== "").length,
    truncated
  };
}

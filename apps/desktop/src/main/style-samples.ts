import { parseStyleSamplesJson, type StyleSample } from "@mochen/contracts";
import { readBookData } from "@mochen/fs-store";

/**
 * 读作者范文库（2026-12-05）。
 *
 * 范文住在 `.mochen/data/style-samples.json`，走与笔记 / 故事圣经同一条 book data 通路：
 * 文件名只由主进程按白名单拼，渲染层只递键。这里读不到就按空库降级——一份范文缺失
 * 不该让整轮写作失败；渲染层要保存时会走自己的读写通路，失败会显式告诉用户。
 */
export async function loadStyleSamples(root: string | null): Promise<StyleSample[]> {
  if (root === null) return [];
  const result = await readBookData(root, "style-samples");
  if (!result.ok) return [];
  return parseStyleSamplesJson(result.json);
}

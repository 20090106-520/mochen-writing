import { onUnmounted, ref } from "vue";
import { copyText } from "../../utils/clipboard";

/**
 * 复制一段文字并给一句看得见的回执（「已复制转发地址」/「…没复制成」）。
 *
 * 写入与成败判定只用 `utils/clipboard.ts` 的 `copyText`——失败必须看得见，
 * 不许像旧写法那样按钮切成「已复制」而剪贴板里什么也没有。
 */
export function useCopy() {
  const tip = ref("");
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function copy(text: string, what = "内容"): Promise<void> {
    const ok = await copyText(text);
    tip.value = ok ? `已复制${what}` : `${what}没复制成：剪贴板不可用。`;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      tip.value = "";
      timer = null;
    }, 1800);
  }

  onUnmounted(() => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  });

  return { tip, copy };
}

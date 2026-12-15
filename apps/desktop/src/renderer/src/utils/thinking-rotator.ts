/**
 * 思考态空窗期的**轮播旁白**（2026-12-15，原生移植 dsh-status-rotator 的思路）。
 *
 * ## 它补的是哪一格
 * 空窗期那一行已经有「正在想… N 秒」，但秒数干等久了只剩焦虑。
 * 这一层在下面多给一行**写作向的旁白**：隔一句换一句，像有人俯身在稿纸边低声嘀咕
 * 「在翻上一章的收尾」「在掂量这场戏该不该留」——等待从「卡住了」变成「在干活」。
 *
 * ## 为什么文案要自己写，而不是照搬插件那 1379 条
 * ① 那批大多是通用聊天/生活向的句子，跟写小说的现场对不上；
 * ② 插件许可见仓库 LICENSE，但文案是别人写的字，搬进来要单独记来源，收益不如自己写；
 * ③ 我们自己写的一律**写作现场视角**（伏笔、节拍、视角、口气、天色），
 *    与墨宸「主笔」的身份同源，且 48 句已够轮一轮十好几分钟不重样。
 *
 * ## 判据全部是纯函数
 * 组件只把 `elapsedMs` 喂进来，不自己算下标、不自己切字符串——
 * 这样单测不用起 DOM 就能把「什么时候出第一句、打几个字、什么时候换句」
 * 钉死；组件里也就不会出现第二个「门槛数字」（接线守卫会查那种字面量）。
 *
 * ## 减少动效
 * 打字机是一字一字长出来的，属于动效；应用内偏好或 OS 偏好任一为真时
 * 走 `reduced` 档：到点一次性给整句，并且**不再轮换**（轮换也是一种动）。
 * 判定读的是 `utils/motion-preference.ts` 那唯一一份，不另起一份。
 */

/** 等多久才露出第一句旁白。太早会跟「正在想…」抢第一眼，太晚前几秒又只剩干等。 */
export const ROTATOR_START_AFTER_MS = 1400;

/** 每句旁白停留多久。一句十来字 ≈ 1 秒打完，剩下两秒多留给它被读完。 */
export const ROTATOR_PHRASE_HOLD_MS = 3400;

/** 打字机每字步进。70ms 在 100ms 的计时器粒度下每次冒 1~2 个字，像手写而不是刷屏。 */
export const ROTATOR_TYPE_STEP_MS = 70;

/**
 * 48 句旁白。规矩：8~14 个汉字、不带句末标点、不用省略号（省略号由模板统一不加——
 * 每句自己带标点就会有的带有的不带，轮换时看得出来）。
 * 「在…」起头，读起来是持续进行的动作，不是一句要回答的话。
 */
export const THINKING_ROTATOR_PHRASES: readonly string[] = [
  "在翻上一章的收尾",
  "在掂量这场戏该不该留",
  "在数这一段的节拍",
  "在核对人物说话的口气",
  "在把散着的伏笔往回捡",
  "在找那个最省字的说法",
  "在听这一句读出来顺不顺",
  "在看角色会不会这样回嘴",
  "在把时间线重新排一遍",
  "在删掉多写的那半句",
  "在给冲突再往前推半步",
  "在等一句话慢慢成形",
  "在比对前后两处的天色",
  "在替谁保守一个秘密",
  "在回想他上一次为什么沉默",
  "在替这一章找个收束",
  "在把对话里的刺留着",
  "在看这段有没有抢戏",
  "在给一个动作找重量",
  "在把人物的顾虑说圆",
  "在检查谁不该知道这件事",
  "在找一个更冷的词",
  "在把场景里的光挪一挪",
  "在听脚步声近没近",
  "在掂量留白够不够",
  "在把前后的称呼对齐",
  "在替读者留一口气",
  "在看这一刀落得准不准",
  "在把旧账翻出来对一对",
  "在给沉默找个由头",
  "在把视角守住别飘",
  "在找一个不那么直白的说法",
  "在替下一场戏埋个扣",
  "在目测这一段的冷暖",
  "在把地名和路线走通",
  "在听这句台词像不像他",
  "在把情绪往里收一寸",
  "在确认那道伤口还在",
  "在找话头从哪儿接上",
  "在给结局留一条来路",
  "在把重复的意象砍掉一个",
  "在替这个选择算代价",
  "在等那口气落下来",
  "在把笔速放慢一点",
  "在看她进门先看哪里",
  "在核对那场雨停了没",
  "在把一句狠话磨钝",
  "在铺下一章的第一块砖"
];

function normalizeOffset(offset: number): number {
  const length = THINKING_ROTATOR_PHRASES.length;
  return ((Math.trunc(offset) % length) + length) % length;
}

/** 此刻该念第几句（相对起点偏移）；还没到露旁白的门槛返回 -1。 */
export function thinkingRotatorIndex(elapsedMs: number, offset = 0): number {
  if (elapsedMs < ROTATOR_START_AFTER_MS) return -1;
  const step = Math.floor((elapsedMs - ROTATOR_START_AFTER_MS) / ROTATOR_PHRASE_HOLD_MS);
  return normalizeOffset(step + offset);
}

/** 此刻该念的整句；还没到门槛返回空串（模板据此整行不渲染）。 */
export function thinkingRotatorPhrase(elapsedMs: number, offset = 0): string {
  const index = thinkingRotatorIndex(elapsedMs, offset);
  return index < 0 ? "" : THINKING_ROTATOR_PHRASES[index]!;
}

/**
 * 模板真正要显示的字：
 * - 普通档：当前这句按 `ROTATOR_TYPE_STEP_MS` 一字一字长出来，打完停在整句；
 * - 减少动效档：到门槛一次性给 `offset` 指向的那一句，并且**固定不动**（不轮换、不打字）。
 */
export function thinkingRotatorText(elapsedMs: number, offset = 0, reduced = false): string {
  if (elapsedMs < ROTATOR_START_AFTER_MS) return "";
  if (reduced) return THINKING_ROTATOR_PHRASES[normalizeOffset(offset)]!;
  const since = elapsedMs - ROTATOR_START_AFTER_MS;
  const slot = Math.floor(since / ROTATOR_PHRASE_HOLD_MS);
  const inSlot = since - slot * ROTATOR_PHRASE_HOLD_MS;
  const phrase = THINKING_ROTATOR_PHRASES[normalizeOffset(slot + offset)]!;
  const revealed = Math.floor(inSlot / ROTATOR_TYPE_STEP_MS) + 1;
  return phrase.slice(0, Math.min(revealed, phrase.length));
}

/**
 * 每次等待开始时抽一个起点偏移（0 ~ length-1 的整数）。
 * 用注入的 `random` 便于单测；`random` 允许返回 1，所以 clamp 到 length-1。
 */
export function pickRotatorOffset(random: () => number = Math.random): number {
  const length = THINKING_ROTATOR_PHRASES.length;
  const value = Math.floor(random() * length);
  return Math.min(length - 1, Math.max(0, value));
}

/**
 * 皮肤**卡面上显示的文字**：出处 / 许可两句，以及五层的中文档名（2026-12-01 从 appearanceSkins.ts 拆出）。
 *
 * 【为什么拆】
 * `appearanceSkins.ts` 到了 857 行，越过本仓 800 行的硬线（`tools/check-source-line-budget.mjs`）。
 * 拆的口子按**职责**找，不是按行数硬切：
 *   · 留在原文件的是「能上屏的数值」——三色、四层、画面/挂件档，以及从表派生的筛选档；
 *   · 这一份是「给别人读的文案」——出处、许可、中文档名。
 * 两者没有共享状态：这里不 import 皮肤表，皮肤表只 import 这里的四个字符串常量，
 * 再把整份 re-export 回去（既有 import 一行不用改）。
 *
 * 【常量为什么也搬】它们是卡片上 `{{ skin.origin }} · {{ skin.license }}` 那一行，
 * 与中文档名同属「卡面上的字」；而且那两段注释记的是素材来源与许可的裁定过程，
 * 放在一份纯文案文件里比夹在数据表中间更容易找到。
 */
import {
  type AppearanceArt,
  type AppearanceBackdrop,
  type AppearanceGlass,
  type AppearanceGrid,
  type AppearanceOrnament,
  type AppearanceSurface
} from "@mochen/contracts";

/* ── 出处与许可 ──────────────────────────────────────────────────────────
   下面这几段注释是历次素材裁定的原文记录，**逐字保留**——它们记的是每一版为什么换源，
   不是「当前口径」。当前口径只看最后两条 export。 */

/**
 * 墨宸**原创画面**的出处标记，也是广场里唯一允许出现的出处。
 *
 * 【为什么曾经有两句「自有」】
 * 5-㊷ 之前素面配色也在广场里，那时「墨宸自有」分成两族：只有三色的出厂配色
 * 与带整窗画面的原创皮，出处各一句（`OWN_SKIN_ORIGIN` / 画面皮那一句）——
 * 后者 2026-10-17 起已换成外站素材那一句（Unsplash 人像 → 动漫插画，见下面两条就地更正）。
 * 给「汐」系列用过同一句出处的后果是真机红过一次：那一族投影（`themePresets`）
 * 按出处字符串筛，两条带画的皮被投影了进去，10 条变 12 条。
 *
 * 第二刀之后出厂配色那一族整个删掉，**广场上只剩这一句**。
 * 所以这里不再留第二个名字，而 `appearance-skins.test.ts` 把「出处只能是这一句」
 * 直接钉在表上——将来往里加第二种归属（例如又搬一条上游）时，
 * 要同时改这条守卫，而不是悄悄多出一句没人对照的字符串。
 */
/* ⚠️【2026-10-17 第三刀：出处与许可两句就地更正】
   上面那一整段（含「墨宸**原创画面**」这个提法）说的是「自绘 + 自有图」那一版的口径。
   用户同日把它推翻了，原话：「在上面还有皮肤，你可以给它删掉，从网上寻找一点好看的
   真人美女图片做，或者动漫的做装扮不要自己创建图片。」
   ⇒ 八张画面**全部换成 Unsplash 上的真人女性人像**（四张照片 × 昼夜两个 grade，
     管线脚本见 `docs/ATTRIBUTION.md` 的皮肤段），自绘与自出的原画一张不留。
   ⇒ 于是这两句换成了下面这两句。**原文保留在上面**——它记的是 5-㊷ 那一版
     「自制素材、不引第三方」的真实理由，那一条如今被用户自己改掉了。
   ⇒ `origin` 这一句**不能省掉照片本身**：卡面上写「Unsplash 人像」，而具体是哪四张、
     哪一条许可、模特授权的事怎么算，逐条记在 `docs/ATTRIBUTION.md`（许可义务不住在代码里）。
   ⇒ 名字也随画面改了（本表的 `label` 与下面 `APPEARANCE_ART_LABELS`）：画面已经是人了，
     再叫「书舟 · 昼渡」就正是「卡上写 A、屏幕上是 B」。**id 一个字没动**——
     它是存进用户盘上 theme JSON 里的（理由见 `appearanceSkinVisual.ts` 的 `ART_FILES` 注释）。
   ⇒ 旧名 → 新名对照（别处按老名记下的读数，按这张表读）：
       汐·昼阁 → 绯青·昼影    汐·夜阁 → 绯青·夜影
       书舟·昼渡 → 青瓷·昼镜   书舟·夜航 → 青瓷·夜镜
       灯楼·晴昼 → 晴窗·昼颜   灯楼·燃夜 → 晴窗·夜颜
       墨潭·映日 → 暖砂·昼颜   墨潭·沉雾 → 暖砂·夜阑

   ⚠️【2026-10-17 第四刀就地更正：Unsplash 那一版只活了几小时】
   用户紧接着补了一句，把上一刀的取材范围整个否掉：
   「**我要的是中国的真人美女图片或动漫二次元图片做装扮不要外国的**」。
   上一版那八张是 Unsplash 的西方模特人像，正好落在被否的那一类里。
   ⇒ 中国真人照片在本机**没有可用的取材通路**（Unsplash / Pexels 的图片 CDN 通、
     搜索页与 API 全被拦，WebFetch 也取不到），所以这一刀走**动漫二次元**：
     四张 **`original` 标签的 Pixiv 插画**（原创插画，不是任何游戏 / 番剧的角色），
     各出「昼 / 夜」两版 grade = 八张。
   ⇒ 出处与许可两句因此再改一次：`PHOTO_ART_*` → `ANIME_ART_*`（就是下面这两句）。
     四张的 Pixiv 作品号、画师、Safebooru 索引号，以及**这些图没有拿到「可再分发」授权**
     这一层如实说明，全部落在 `docs/ATTRIBUTION.md` 的皮肤段，不在代码里复述。
   ⇒ 上面第三刀整段（Unsplash 人像那一段）**原文保留**——它记的是那一版真实的过程。
   ⇒ **id 照旧一个都没动**（理由见 `appearanceSkinVisual.ts` 的 `ART_FILES`）。 */
export const ANIME_ART_ORIGIN = "动漫插画（Pixiv 原作）";
export const ANIME_ART_LICENSE = "未获再分发授权";

/** 原生「澄光」两套的出处与许可（2026-11-20 裁定：干净纸面 + 液态玻璃，这两套无画；
 *  例外只许这两套——守卫把「无画皮 = 仅原生」钉死，第三套无画皮出现当场红）。
 *  ⚠️【2026-12-01 就地更正】「第三套无画皮」已经出现：用户点名保留「纸白 · 中性」，
 *  它与「纸白 · 夜读」同属原生那一族。守卫的例外名单纯原生 → 原生系列，理由见
 *  `appearance-skins.test.ts` 那条「带画是广场的入场条件」。 */
export const NATIVE_SKIN_ORIGIN = "墨宸原生主题";
export const NATIVE_SKIN_LICENSE = "本仓自有";

/**
 * EVA 四套（2026-12-14）：从 `Iris-change/dsh-eva-skins` 的调色板改编成墨宸原生 token。
 * 只搬 CSS 色值与「驾驶舱导轨 / 警示带」的构图概念，不搬它的 client.js、不挂 DSH DOM，
 * 也不复制它 NOTICE 里声明非 MIT 的 EVA 美术素材（线稿、intro 页面、语音）。
 * 上游源码 MIT，所以改编皮的许可仍是 MIT；EVA 角色与美术权利归各自权利人。
 */
export const EVA_SKIN_ORIGIN = "改编自 Iris-change/dsh-eva-skins 的 EVA 四套配色";
export const EVA_SKIN_LICENSE = "MIT";

/* ── 中文档名 ────────────────────────────────────────────────────────────
   筛选按钮上摆的是这几个词。**真身在这一份**，皮肤广场的模板只 v-for 引用，
   不在模板里写第二遍（写了就会有一处改了另一处没改）。
   键集必须与 contracts 的枚举**一一对应**（守卫钉着）：这里给的是「这一档叫什么」，
   不是「广场上有哪几档」——后者是上面那五张派生表的事。 */

export const APPEARANCE_BACKDROP_LABELS: Record<AppearanceBackdrop, string> = {
  plain: "平涂",
  abyss: "深渊光",
  aurora: "弥散光",
  nebula: "星云光",
  ember: "余烬光",
  midnight: "午夜光"
};

export const APPEARANCE_GLASS_LABELS: Record<AppearanceGlass, string> = {
  none: "无玻璃",
  subtle: "轻磨砂",
  standard: "磨砂",
  strong: "厚玻璃",
  regions: "分区域"
};

export const APPEARANCE_SURFACE_LABELS: Record<AppearanceSurface, string> = {
  plain: "常规",
  square: "全直角",
  "round-none": "胶囊圆角",
  dialogue: "对话框"
};

export const APPEARANCE_GRID_LABELS: Record<AppearanceGrid, string> = {
  none: "无网格",
  industrial: "工业网格",
  stage: "舞台网格"
};

/** 画面层的中文档名。`none` 这一档写「无画面」而不是「无插画」——
 *  它挡掉的是**整窗背景位图**，而 backdrop 那层 CSS 弥散光不受它影响。
 *
 *  ⚠️【2026-10-17 就地更正】下面八档的**键一个没动**（那是存进用户盘上 theme JSON 的 id），
 *  值从「场景画的档名」改成了**画面里那位姑娘的档名**——八张图当天全换成
 *  Unsplash 的真人女性人像，再叫「深海夜阁」就是卡上写 A、屏幕上是 B。
 *  旧值保留在 `docs/ATTRIBUTION.md` 的皮肤段与皮肤表的旧名→新名对照里。
 *
 *  ⚠️【2026-10-17 第四刀】素材又换了一轮（Unsplash 人像 → Pixiv 原创动漫插画，
 *  见上文两条就地更正）。**下面八档的值一个都没改**：它们现在是「绯青 / 青瓷 / 晴窗 /
 *  暖砂」这四族**配色档名**加上「昼 / 夜」，与画面里具体是哪张插画**故意解耦**——
 *  配色（`light` / `dark` 三色）本轮没动，档名跟着配色走，就不必每换一次画改一次名。
 *  旧值仍留在 `docs/ATTRIBUTION.md` 的皮肤段里。 */
export const APPEARANCE_ART_LABELS: Record<AppearanceArt, string> = {
  none: "无画面",
  "abyss-hall-night": "绯青夜影",
  "shallow-hall-day": "绯青昼影",
  "book-boat-night": "青瓷夜镜",
  "book-boat-day": "青瓷昼镜",
  "lamp-tower-night": "晴窗夜颜",
  "lamp-tower-day": "晴窗昼颜",
  "ink-pool-night": "暖砂夜阑",
  "ink-pool-day": "暖砂昼颜",
  /* ⚠️【2026-10-17 第五刀就地更正：画面档名从八档扩到十六档】
     新增八档沿用「配色族 + 昼夜」的命名法（与画面里具体是哪张插画解耦，见上面那段理由）。 */
  "firefly-river-night": "萤川夜萤",
  "firefly-river-day": "萤川昼草",
  "torii-path-night": "朱径夜灯",
  "torii-path-day": "朱径昼鸟",
  "valley-cabin-night": "幽谷夜岚",
  "valley-cabin-day": "幽谷昼光",
  "sakura-stop-night": "樱站夜樱",
  "sakura-stop-day": "樱站昼樱",
  /* 【2026-12-15：EVA 八档签名画面】档名 = 机体 + 昼夜，与皮肤表 `eva-<机体>-<昼夜>` 一一对应。 */
  "eva-asuka-night": "二号机夜袭",
  "eva-asuka-day": "二号机昼装",
  "eva-rei-night": "零号机夜瞳",
  "eva-rei-day": "零号机昼瞳",
  "eva-shinji-night": "初号机夜角",
  "eva-shinji-day": "初号机昼角",
  "eva-mari-night": "八号机夜轨",
  "eva-mari-day": "八号机昼轨"
};

/** 挂件层的中文档名（2026-10-17 第六刀）。`none` 那一档写「无挂件」——
 *  它只服务老 JSON，广场里不会出现（八套每套都有挂件，守卫逐条钉）。
 *  档名按**小件的物名**给（卷轴 / 墨瓶 / 宫灯……），与画面档名那种「配色 + 昼夜」的命名法不同：
 *  挂件本身就是一件实物，不需要再挂到配色族下。 */
export const APPEARANCE_ORNAMENT_LABELS: Record<AppearanceOrnament, string> = {
  none: "无挂件",
  whale: "鲸",
  scroll: "卷轴",
  "ink-jar": "墨罐",
  candle: "烛台",
  quill: "羽毛笔",
  bookmark: "书签",
  lantern: "宫灯",
  blossom: "花枝",
  /* ⚠️【2026-10-17 第五刀就地更正：档名从八枚扩到十六枚】，命名口径不变。 */
  book: "摊书",
  brush: "画笔",
  "red-envelope": "红包",
  mahjong: "麻将",
  "oil-lamp": "油灯",
  compass: "罗盘",
  teacup: "茶盏",
  maple: "枫叶"
};

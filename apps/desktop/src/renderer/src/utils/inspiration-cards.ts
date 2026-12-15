/**
 * 灵感卡（2026-12-15）：描写卡 28 张 + 桥段卡 24 张，共 52 张。
 *
 * 【它和「提示词模板」差在哪】模板是**指令**（「续写这段」「润色这段」），管的是这一轮干什么活；
 * 灵感卡是**写法方向**（「写雨夜的街口，让声音先到」「写一场冷战，不写吵架内容」），
 * 管的是一段字该怎么落笔。两者都是「点一下填进输入框」，但内容与用法不同，
 * 所以卡库单独住在这一份静态表里，不塞进 `usePromptTemplateStore` 的分类。
 *
 * 【为什么是 52 张】描写卡 7 类 × 4 张 + 桥段卡 6 类 × 4 张 = 52，正好「一年五十二周，
 * 一周抽一张」。每类的第 N 张位置固定（1 起稿 / 2 换角度 / 3 加阻力 / 4 收住），
 * 所以增删卡时按「每类四张」对齐，别让某一类突然胖成两张或瘦成六张。
 *
 * 【为什么每张都带一句「参考句」】只给要求（「少用形容词」）AI 容易写成说明书；
 * 给一句真的句子，语感立刻落地。注入时明说「只学语气，别照抄」——不写这半句，
 * 下一段正文里原样出现卡上那句是常事。
 *
 * 本文件全是静态数据与纯函数：不读盘、不碰 store，筛选与随机抽都进单测。
 */

export type InspirationFamily = "description" | "plot";
export type InspirationFamilyFilter = InspirationFamily | "all";

export interface InspirationFamilyMeta {
  id: InspirationFamily;
  /** 卡片角标与注入前缀共用的名字（「描写卡」/「桥段卡」）。 */
  label: string;
  hint: string;
}

export interface InspirationCategory {
  id: string;
  family: InspirationFamily;
  label: string;
  hint: string;
}

export interface InspirationCard {
  id: string;
  family: InspirationFamily;
  category: string;
  title: string;
  /** 注入输入框的主指令：要写什么、怎么写、别怎么写。 */
  directive: string;
  /** 参考句：只在卡面展示、并作为「只学语气」的样例带进输入框。 */
  example: string;
}

export interface InspirationFilter {
  family: InspirationFamilyFilter;
  /** 分类 id 或 "all"。 */
  category: string;
  query: string;
}

export const ALL_FILTER = "all";

export const INSPIRATION_FAMILIES: readonly InspirationFamilyMeta[] = [
  {
    id: "description",
    label: "描写卡",
    hint: "给一段字换一双眼睛：场景、光色、声音、气味与触感、人物、动作、心理。"
  },
  {
    id: "plot",
    label: "桥段卡",
    hint: "给一场戏找一种走法：开局、推进、冲突、反转、情感、收束。"
  }
];

export const INSPIRATION_CATEGORIES: readonly InspirationCategory[] = [
  { id: "scene", family: "description", label: "场景", hint: "天气、时辰、地方" },
  { id: "light", family: "description", label: "光色", hint: "光线、颜色、明暗" },
  { id: "sound", family: "description", label: "声音", hint: "环境声、人声、静默" },
  { id: "sense", family: "description", label: "气味与触感", hint: "温度、气味、质地、味道" },
  { id: "figure", family: "description", label: "人物", hint: "外貌、神态、习惯动作" },
  { id: "action", family: "description", label: "动作", hint: "打斗、日常、群像、奔跑" },
  { id: "mind", family: "description", label: "心理", hint: "犹豫、回忆、怒气、期待" },
  { id: "open", family: "plot", label: "开局", hint: "第一段、开篇钩子" },
  { id: "push", family: "plot", label: "推进", hint: "催时间、放信息、打断" },
  { id: "clash", family: "plot", label: "冲突", hint: "误会、争吵、施压、冷战" },
  { id: "turn", family: "plot", label: "反转", hint: "改口、掀翻、身份错位" },
  { id: "heart", family: "plot", label: "情感", hint: "重逢、告别、和解、承担" },
  { id: "close", family: "plot", label: "收束", hint: "章末钩子、呼应、余韵" }
];

export const INSPIRATION_CARDS: readonly InspirationCard[] = [
  // ───────────── 描写卡 · 场景（4） ─────────────
  {
    id: "desc-scene-rain-night",
    family: "description",
    category: "scene",
    title: "雨夜街口",
    directive:
      "写雨夜的街口：让声音先到——雨打遮阳棚、车胎碾过积水；再给光——霓虹碎在水洼里；最后才落到人物身上。少用形容词，多用动词和名词，别直接说「气氛压抑」。",
    example: "雨把霓虹敲碎在积水里，一辆车碾过去，碎光又合拢。"
  },
  {
    id: "desc-scene-old-room",
    family: "description",
    category: "scene",
    title: "空屋回音",
    directive:
      "写一间久无人住的屋子：先写推门时扬起的灰、家具的摆法，再写少了什么——少了声音、少了某个人的东西。让「空」由一个具体的缺口说出来，不要直接写「很冷清」。",
    example: "衣柜门半开着，衣架还在，最里面那根横杆上空了一截。"
  },
  {
    id: "desc-scene-crowd",
    family: "description",
    category: "scene",
    title: "人潮一角",
    directive:
      "写集市、站台或放学时的人潮：不要总览，只盯一个角落，用三件互不相干的小事拼出拥挤，再让主角在缝隙里看见他真正要找的东西。",
    example:
      "卖糖炒栗子的铁铲刮着锅底，穿校服的男生把书包甩上肩，那半个没吃完的包子被人一撞掉在地上。"
  },
  {
    id: "desc-scene-dawn",
    family: "description",
    category: "scene",
    title: "天亮之前",
    directive:
      "写天亮前最黑的那一段：用声音（鸡叫、送奶车、扫帚）而不是亮光来报时；人物醒来时先不知道几点了，把这个不确定写出来。",
    example: "巷子深处有铁皮桶被踢翻，扫帚随后沙沙地响起来——天还没亮，但夜里的人才刚睡下。"
  },

  // ───────────── 描写卡 · 光色（4） ─────────────
  {
    id: "desc-light-lamp",
    family: "description",
    category: "light",
    title: "一盏灯的光域",
    directive:
      "写夜里的一盏灯：写它照亮了哪一小块地方、照不到的地方藏着什么。让光域的边缘成为画面里最不安的位置，不要面面俱到。",
    example: "台灯只够着桌角那摊稿纸，纸外的黑暗里，椅背上搭着的外套像个人坐着。"
  },
  {
    id: "desc-light-dusk",
    family: "description",
    category: "light",
    title: "黄昏变色",
    directive:
      "写落日前那十五分钟的变色：颜色要有先后顺序——先褪暖、再发青、最后沉下去；至少写一次某个物体的颜色跟着变。",
    example: "白墙先红了一刻，随后泛青，晾在阳台上的衬衫最后只剩一个灰白的轮廓。"
  },
  {
    id: "desc-light-water",
    family: "description",
    category: "light",
    title: "水面反光",
    directive:
      "写水面：别写「波光粼粼」，用具体的倒影说事——倒影比实物更早暴露某件事（灯亮了、有人来了、风起了）。",
    example: "桥下的水面先亮起一盏灯，然后他才听见身后有人点上烟。"
  },
  {
    id: "desc-light-cold",
    family: "description",
    category: "light",
    title: "冷光里的暖色",
    directive:
      "写冬天的白、阴天的灰或医院的惨白：用冷光收窄颜色的数量，只让一样暖色的东西（一杯水、一条围巾）在画面里跳出来。",
    example: "整个走廊都是那种没有影子的白，只有她手里那杯热水冒着一点暖黄。"
  },

  // ───────────── 描写卡 · 声音（4） ─────────────
  {
    id: "desc-sound-silence",
    family: "description",
    category: "sound",
    title: "静下来的一瞬",
    directive:
      "写突然安静：先给常态的底噪（风扇、车流、邻桌说话），再一件一件抽走它们，最后写静下来以后听见了什么身体内部的声音。",
    example: "风扇停了，楼下的车声也断在红灯里，他听见自己咽口水的声音，吓了一跳。"
  },
  {
    id: "desc-sound-footstep",
    family: "description",
    category: "sound",
    title: "脚步与回声",
    directive:
      "写一段脚步声：用鞋底与地面的材质（水泥、木楼梯、落叶）说明来人的处境与去向，让回声替他暴露距离，不要直接写「近了」。",
    example: "楼梯上的皮鞋声停在三楼，又迟疑地上了半步，接着咚咚地快起来。"
  },
  {
    id: "desc-sound-voice",
    family: "description",
    category: "sound",
    title: "只听其声",
    directive:
      "写只闻其声：不写脸，靠语速、停顿、口音、称呼把人立起来；让主角在声音里听出某件他不想确认的事。",
    example: "门外的人说「是我」，尾音习惯性地往上挑——他手里的杯子停在半空。"
  },
  {
    id: "desc-sound-rain",
    family: "description",
    category: "sound",
    title: "雨声的层次",
    directive:
      "写一场雨：写雨落在不同东西上的不同声音（铁皮、伞面、树叶、水面），让雨声的变化代替时间流逝或情绪转折。",
    example: "起初雨只在铁皮雨棚上响，后来伞面也响了，街上的灯一盏一盏熄下去。"
  },

  // ───────────── 描写卡 · 气味与触感（4） ─────────────
  {
    id: "desc-sense-smell",
    family: "description",
    category: "sense",
    title: "气味认路",
    directive:
      "写气味带出的记忆：一种具体的味道先到（煤炉、旧书、消毒水、晒过的被子），人还没认出是什么，身体先有了反应。",
    example: "楼道里有股煤炉和樟脑混在一起的味道，他上到二楼才明白那是外婆家从前的气味。"
  },
  {
    id: "desc-sense-cold",
    family: "description",
    category: "sense",
    title: "冷从哪来",
    directive:
      "写冷：不写「很冷」，写冷先落在身体的哪个部位、衣物怎样失效、人怎样与它对抗——缩手、跺脚、哈气、换手拿杯子。",
    example: "风从袖口灌进来，他先是把小臂夹紧，后来换了个手拿豆浆，另一只插进口袋，再也拔不出来。"
  },
  {
    id: "desc-sense-fever",
    family: "description",
    category: "sense",
    title: "发烧的触感",
    directive:
      "写生病或受伤：写温度、重量、视线发飘的方向、声音变远；让身体的不适决定句子长短——难受时句子变短。",
    example: "天花板在转，很慢。被子重得像压着一个人。他分不清是楼道还是楼下在滴水。"
  },
  {
    id: "desc-sense-taste",
    family: "description",
    category: "sense",
    title: "嘴里的味道",
    directive:
      "写吃或喝：写入口的第一层、咽下去的回味，以及这一口味道让他想起什么；别评价好不好吃，只写他的动作变了没有。",
    example: "汤已经凉了，浮着一层薄油。他喝了一口，放下勺子，又拿起来，把碗底喝干净。"
  },

  // ───────────── 描写卡 · 人物（4） ─────────────
  {
    id: "desc-figure-habit",
    family: "description",
    category: "figure",
    title: "习惯动作",
    directive:
      "给人物一个人人都会做、但只有他这样做的小动作（转杯子、掐烟、把袖口折两折）：一个动作胜过三行外貌。",
    example: "他说话时总把烟盒在桌沿上磕两下，磕完再放回去，一根也不抽。"
  },
  {
    id: "desc-figure-hands",
    family: "description",
    category: "figure",
    title: "手与旧伤",
    directive:
      "写一双手：指甲、茧、旧伤、戒指痕。用这些痕迹倒推这个人靠什么吃饭、放不下什么，不要旁白解释。",
    example: "她的手背上有三道平行的细疤，指甲剪得极短，虎口那块茧在剥橘子时绷得很白。"
  },
  {
    id: "desc-figure-dress",
    family: "description",
    category: "figure",
    title: "穿错的一件衣服",
    directive:
      "用一件不合时宜的穿戴（太大的外套、洗白的领口、扣反的扣子）暗示处境或心事，只写这件衣服怎么不合身，不解释来历。",
    example: "六月天她穿着件男式夹克，袖口挽了三道，露出的手腕上戴着根褪色的红绳。"
  },
  {
    id: "desc-figure-face",
    family: "description",
    category: "figure",
    title: "写脸别写五官",
    directive:
      "写脸时避开「大眼睛高鼻梁」：写一个表情出现的顺序——先动的是哪里，收回去时哪里最后松懈，让情绪有轨迹。",
    example: "他先是笑了一下，嘴角比眼睛先到；听到后半句，笑还挂着，眼角那点光已经收回去了。"
  },

  // ───────────── 描写卡 · 动作（4） ─────────────
  {
    id: "desc-action-fight",
    family: "description",
    category: "action",
    title: "动手之前",
    directive:
      "写动手前的那几秒：不写招式，写距离、重心的变化、呼吸、手边有什么可以用；第一下动作要短、要突然。",
    example: "他往后退了半步，后跟碰到墙根。桌上的啤酒瓶还剩半瓶，两人都看见了它。"
  },
  {
    id: "desc-action-daily",
    family: "description",
    category: "action",
    title: "一件日常事写完整",
    directive:
      "把一件小事（洗碗、系鞋带、热饭）写完整：动作之间有因果，手在动，脑子在别处——让心思从手的迟疑里漏出来。",
    example: "水龙头开着，碗早就冲干净了，他还捏着碗沿抹第三遍，直到指腹被热水烫得发红。"
  },
  {
    id: "desc-action-group",
    family: "description",
    category: "action",
    title: "一群人同时动",
    directive:
      "写群像：给三个互不相干的人各一个动作，节奏由快到慢，最后收在主角眼里的一件小事上；不要写「大家都很紧张」。",
    example:
      "有人在撕票根，有人把行李往脚边拢，角落里的小孩把脸埋进母亲的大衣。广播响起来，所有人一起抬头。"
  },
  {
    id: "desc-action-run",
    family: "description",
    category: "action",
    title: "奔跑中的视野",
    directive: "写跑：句子变短，视角变窄，只写眼前和脚下；把声音压成心跳和呼吸，让读者跟着喘。",
    example: "楼梯。拐角。有人喊他名字，他没回头。风从耳边过去，像有人一直在身后追。"
  },

  // ───────────── 描写卡 · 心理（4） ─────────────
  {
    id: "desc-mind-choice",
    family: "description",
    category: "mind",
    title: "做决定的手指",
    directive:
      "写犹豫：不写「他很纠结」，写身体在替脑子做决定——手伸出去又收回、话到嘴边改成另一句。",
    example: "电话拨出去两个号，他按掉了。屏幕暗下去，他又按亮它，看着那串号码发了一会儿呆。"
  },
  {
    id: "desc-mind-memory",
    family: "description",
    category: "mind",
    title: "被勾起的回忆",
    directive:
      "写闪回：用一个当下的小物件或声音作为开关，回忆用三两句带过，马上回到现在——现在的人已经和回忆里不一样了。",
    example: "楼下有人吹口哨，走调得厉害。他想起很多年前也有个人这样吹过——那时候他还会笑着跟着哼。"
  },
  {
    id: "desc-mind-anger",
    family: "description",
    category: "mind",
    title: "怒气的样子",
    directive:
      "写愤怒：大多时候不是爆发，而是变得过分礼貌、过分安静、动作过分精确；写他做什么停了一下，再继续。",
    example: "他把茶杯放回原位，杯底磕在玻璃上很轻的一声。然后他说：「好，我知道了。」"
  },
  {
    id: "desc-mind-hope",
    family: "description",
    category: "mind",
    title: "以为有希望",
    directive:
      "写希望冒头又不敢认：写人如何用一个很小的动作压住期待——咳一声、把笑咬回去、故意说句丧气话。",
    example: "他看着那行字看了两遍，把手机扣在桌上，又翻过来，嘴角压了一下，没压住。"
  },

  // ───────────── 桥段卡 · 开局（4） ─────────────
  {
    id: "plot-open-midscene",
    family: "plot",
    category: "open",
    title: "半句开场",
    directive:
      "写这一章的开头：第一句就落在动作或对白的半截上，不交代时间地点；前三段只给冲突与异样，背景留到读者想知道时再补。",
    example: "她第三次把钥匙插进锁孔，门才开了——里面数到一半的数，停了。"
  },
  {
    id: "plot-open-deadline",
    family: "plot",
    category: "open",
    title: "开局给期限",
    directive:
      "开场第一屏就把一个期限摆在台面上（今晚之前、三天后、最后一班车），让后面的每一段都带着滴答声。",
    example: "最后一班渡船十一点开。现在十点四十，他还在等一个说了「马上到」的人。"
  },
  {
    id: "plot-open-misread",
    family: "plot",
    category: "open",
    title: "开局给错位",
    directive:
      "用一个小的错位开场（走错门、认错人、拿错手机），让两拨不相干的人被迫站到同一个场面里。",
    example: "他推开门才发现这是隔壁的包间，而满桌人已经举起了杯：「你可算来了。」"
  },
  {
    id: "plot-open-confession",
    family: "plot",
    category: "open",
    title: "开场就是摊牌",
    directive:
      "从一场摊牌或质问开始：把两人之间最难听的那句话放进第一段，再回头补他们怎么走到这一步。",
    example: "「你昨晚根本没去加班。」她说完，把手机屏幕扣在桌上，等他撒谎。"
  },

  // ───────────── 桥段卡 · 推进（4） ─────────────
  {
    id: "plot-push-ticking",
    family: "plot",
    category: "push",
    title: "让时间往前走",
    directive:
      "在这一段里放进一个倒计时式的物件或约定（约好的半小时、末班车、锅上烧着的水），让对话或行动被时间催着走。",
    example: "锅里的水开了又续，续了又开。他看了眼表：她说半小时，现在已经四十分钟。"
  },
  {
    id: "plot-push-information",
    family: "plot",
    category: "push",
    title: "挤牙膏式给信息",
    directive:
      "把一条关键信息掰成三次给：第一次只有一半，第二次被别的遮住，第三次由一个本来靠不住的人说出来。",
    example:
      "「他去年就辞职了。」「不对，他上个月还在单位食堂。」两人都沉默了——那每天早上出门的人是谁。"
  },
  {
    id: "plot-push-interrupt",
    family: "plot",
    category: "push",
    title: "在要紧处打断",
    directive:
      "写一场正在往关键处走的对话或行动，在最要紧的一句之前被外力打断（来电、敲门、孩子哭），之后当事人选择不再说下去。",
    example:
      "「你当年到底为什么——」楼下突然响起倒车的警报声，一声接一声。等它停了，她只说：「没什么，吃饭吧。」"
  },
  {
    id: "plot-push-escort",
    family: "plot",
    category: "push",
    title: "被押着走一段路",
    directive:
      "写两个各怀心事的人被迫同行的一段路：路程每推进一点就露一点底；用脚步和路途节点（过桥、拐弯、红灯）切分对话。",
    example: "过了红绿灯她就停下来：「送到这儿就行。」他没停，她只好又跟着走起来。"
  },

  // ───────────── 桥段卡 · 冲突（4） ─────────────
  {
    id: "plot-clash-misunderstand",
    family: "plot",
    category: "clash",
    title: "误会往死里推",
    directive:
      "写一个误会：让误会双方各自都有理，谁也不解释；误会要靠一个巧合加一次沉默坐实，而不是靠人物犯蠢。",
    example:
      "他在雨里等了四十分钟，把带来的伞都收好了；她其实早就从后门走了——同事说「有人来接你了吧」，她以为是玩笑。"
  },
  {
    id: "plot-clash-quarrel",
    family: "plot",
    category: "clash",
    title: "吵架别骂脏话",
    directive:
      "写一场争吵：让两人吵的不是表面那件事，各自真正想说的是另一句；台词要短、要有打断，最后一句留一个拿不回来的口子。",
    example:
      "「你永远都这样。」「我哪样？」「你心里清楚。」她张了张嘴，最后说：「那我改。」他反而没词了。"
  },
  {
    id: "plot-clash-power",
    family: "plot",
    category: "clash",
    title: "不对等的一场戏",
    directive:
      "写一次不对等的交锋：强势的一方不用发火，用礼貌、停顿和一个随手的动作施压；弱势的一方用一件小事守住一点点东西。",
    example:
      "他把烟在桌面上转了半圈，笑着说：「年轻人，急什么。」她没抬头，把自己的申请表从他手边抽了回来。"
  },
  {
    id: "plot-clash-silence",
    family: "plot",
    category: "clash",
    title: "冷战",
    directive:
      "写冷战：不写吵架内容，只写同处一室的两个人如何用物件和家务错开彼此——谁先吃饭、碗留给谁洗、灯留没留。",
    example: "他把饭盛好放在桌角，自己端着碗去了阳台。她的那碗，他没盖，饭凉了半截。"
  },

  // ───────────── 桥段卡 · 反转（4） ─────────────
  {
    id: "plot-turn-witness",
    family: "plot",
    category: "turn",
    title: "目击者补一句",
    directive:
      "让一个此前唯一的目击者改口，或补一句「其实还有一个人」，把先前的结论翻面，同时抛出新疑问。",
    example: "老周搓着手，忽然说：「那天下午，巷口还停了辆车，停了很久。」在场三个人的脸色都变了。"
  },
  {
    id: "plot-turn-evidence",
    family: "plot",
    category: "turn",
    title: "小物件掀翻结论",
    directive:
      "用一个先前被随手带过的小物件推翻当下的判断，并倒回去让读者想起它确实出现过——它第一次出现时不能引人注意。",
    example: "他正要把那张旧照片收起来，忽然停住——照片角落的日历上，写着下周三的日期。"
  },
  {
    id: "plot-turn-identity",
    family: "plot",
    category: "turn",
    title: "身份错位",
    directive:
      "写一个身份反转：不是「原来他是卧底」这种空转，而是让前面的善意或恶意因为这个反转被重新解释；至少写一个人的表情。",
    example: "她还没从门缝里看清里面的人，就听见那个每天给她送菜的「李叔」说：「账本在车里。」"
  },
  {
    id: "plot-turn-will",
    family: "plot",
    category: "turn",
    title: "临阵变卦",
    directive:
      "让一个下定决心的人在关键时刻改主意：理由必须早就埋下，不是临时编；改口的方式要具体到一个动作。",
    example: "签字的前一秒，他把笔放平，笔尖朝向她的那边。「我反悔了。」他说得很轻。"
  },

  // ───────────── 桥段卡 · 情感（4） ─────────────
  {
    id: "plot-heart-reunion",
    family: "plot",
    category: "heart",
    title: "久别重逢的停顿",
    directive:
      "写重逢：先写认出来的那半秒——手势停在半空、叫错名字、一句客套话；把想说的话压到后面再说。",
    example: "他伸手想握手，半路改成了接她手里的行李：「你……头发长了。」「嗯，剪短了三次了。」"
  },
  {
    id: "plot-heart-goodbye",
    family: "plot",
    category: "heart",
    title: "告别别写送",
    directive:
      "写告别：不要写送上车，写两个人一起走到一个谁都不能再往前的地方，把最重要的话放在一句废话后面。",
    example:
      "到了巷口，她说：「明天好像要下雨。」「嗯。」「那你带伞。」他点点头，两个人谁也没转身。"
  },
  {
    id: "plot-heart-reconcile",
    family: "plot",
    category: "heart",
    title: "没有台词的和解",
    directive:
      "写和解：不道歉，一句软话都不说，让一方替另一方做一件小事（盛饭、修车、递药），另一方接下了，就算数。",
    example:
      "他蹲下去修她那辆总掉链子的车。她站在旁边看了一会儿，说：「饭吃了吗？」「没。」「锅里还有。」"
  },
  {
    id: "plot-heart-bear",
    family: "plot",
    category: "heart",
    title: "有人替他扛了",
    directive:
      "写一次不声张的承担：让第三个人或读者的视角看见，而受益的人在当下不知道，也不要安排任何人说破。",
    example: "她把体检报告收进抽屉最里面，转头对女儿说：「医生说没事，小毛病。」"
  },

  // ───────────── 桥段卡 · 收束（4） ─────────────
  {
    id: "plot-close-hook",
    family: "plot",
    category: "close",
    title: "章末钩子",
    directive:
      "写章末最后一段：最后一句必须放一个未知——一个声音、一样东西、一句没头没尾的话，让读者忍不住翻下一页；别解释，别总结。",
    example: "他关灯躺下，手机在黑暗里亮了一下，是一条很短的短信：「我到你楼下了。」"
  },
  {
    id: "plot-close-echo",
    family: "plot",
    category: "close",
    title: "呼应开头的一件东西",
    directive:
      "写章末：让开头出现过的一样东西以不同的样子再出现一次，不用点破变化，读者自己会算出中间发生了什么。",
    example: "早上他在门口系鞋带，两双脚；晚上回来，门口只有他的一双，鞋尖朝着门里。"
  },
  {
    id: "plot-close-quiet",
    family: "plot",
    category: "close",
    title: "余韵收",
    directive:
      "写一段安静的收尾：大事已经发生，只写人物事后的一个日常动作（关窗、洗手、把灯关掉），不写感想，情绪留在空缺里。",
    example: "他洗了把脸，把毛巾挂回原处，顺手把桌上多出来的那副碗筷收进了柜子。"
  },
  {
    id: "plot-close-last",
    family: "plot",
    category: "close",
    title: "全篇最后一句",
    directive:
      "写全篇最后一句：要短，要具体，最好落在一个动作或一个画面里；不要总结主题，不要解释命运。",
    example: "第二年春天，那棵树又开花了，树下再没有人等。"
  }
];

const FAMILY_BY_ID: Record<InspirationFamily, InspirationFamilyMeta> = {
  description: INSPIRATION_FAMILIES[0]!,
  plot: INSPIRATION_FAMILIES[1]!
};

/** 族的中文名（「描写卡」/「桥段卡」）。未知族原样退回，不编一个名字。 */
export function familyLabel(family: InspirationFamily): string {
  return FAMILY_BY_ID[family]?.label ?? family;
}

/**
 * 分类的中文名。查不到时退回 id 本身——装不出「某个分类」的时候宁可显示原串，
 * 也不显示空白（调用方会在 `filterInspirationCards` 里因为查不到分类而筛出空集，那里有实话可说）。
 */
export function categoryLabel(categoryId: string): string {
  return INSPIRATION_CATEGORIES.find((category) => category.id === categoryId)?.label ?? categoryId;
}

/** 某一族下的分类；`all` 返回全部（13 个），顺序即表里顺序（描写族在前）。 */
export function categoriesFor(family: InspirationFamilyFilter): readonly InspirationCategory[] {
  if (family === ALL_FILTER) return INSPIRATION_CATEGORIES;
  return INSPIRATION_CATEGORIES.filter((category) => category.family === family);
}

/**
 * 按族 / 分类 / 搜索词筛卡。
 * - 族与分类各管各的：族 `all` + 分类 `open` 是合法组合（只看桥段·开局）。
 * - 搜索词按空白切成若干个词，**每个词都要命中**（AND）；命中范围是卡名、主指令、
 *   参考句、分类名与族名，不区分大小写。空搜索词 = 不过滤。
 * - 分类 id 不在表里时返回空集（而非忽略分类），免得「筛了个不存在的分类」静默显示全部。
 */
export function filterInspirationCards(
  cards: readonly InspirationCard[],
  filter: InspirationFilter
): InspirationCard[] {
  const query = filter.query.trim().toLowerCase();
  const tokens = query === "" ? [] : query.split(/\s+/);
  const knownCategory =
    filter.category === ALL_FILTER ||
    INSPIRATION_CATEGORIES.some((category) => category.id === filter.category);
  if (!knownCategory) return [];
  return cards.filter((card) => {
    if (filter.family !== ALL_FILTER && card.family !== filter.family) return false;
    if (filter.category !== ALL_FILTER && card.category !== filter.category) return false;
    if (tokens.length === 0) return true;
    const haystack = [
      card.title,
      card.directive,
      card.example,
      categoryLabel(card.category),
      familyLabel(card.family)
    ]
      .join("\n")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * 一张卡填进输入框时的全文。三行：抬头（族 + 卡名）、主指令、参考句。
 * 「只学语气，别照抄」是写给模型看的那半句，不是装饰——少了它，参考句常被原样搬进正文。
 */
export function formatCardForComposer(card: InspirationCard): string {
  return `【${familyLabel(card.family)} · ${card.title}】\n${card.directive}\n参考句（只学语气，别照抄）：${card.example}`;
}

/**
 * 从一组卡里抽一张。`rng` 可注入（单测用固定序列钉住边界）；
 * 入参为空返回 null；`rng()` 返回 1（或越界）时收在最后一张，绝不返回 undefined 让调用方空指针。
 */
export function drawRandomCard<T>(cards: readonly T[], rng: () => number = Math.random): T | null {
  if (cards.length === 0) return null;
  const raw = Math.floor(rng() * cards.length);
  const index = Number.isFinite(raw) ? Math.min(cards.length - 1, Math.max(0, raw)) : 0;
  return cards[index] ?? null;
}

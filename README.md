# 墨宸 AI

长篇小说与长文写作的**本地 Agent 桌面端**。Electron 42 + Vue 3 + Pinia，pnpm workspace。
正文、会话、修改记录全在你自己的磁盘上；模型走你配的任意 OpenAI 兼容端点，本仓库不含任何云端服务。

本地目录现在叫 `魔渊写作`（早期名为 `深渊写作`），品牌定稿为「墨宸 AI」，代码内沿用 `@mochen/*` / `.mochen/` / `window.mochen`。

## 打开就能做的事

- **工作台**：中栏是「对话 + 文档」并排；左栏是作品与章节的导航（卷级大纲在单独的面板里）；上下文占用、
  伏笔、水词、审稿评分、变更历史各有一块面板，都读同一份现场状态，不是摆设。
- **六个墨宸档案**：`墨宸 · 世界`、`总编`、`角色`、`主笔`、`续写`、`审稿`（`packages/contracts/src/agent-profile.ts`）。
  一档绑一条连接一个模型，切档案即切「这条连接 + 这个模型」，切失败的理由摆在界面上而不是静默回退。
- **一轮最多六枚工具**：`read_doc` / `list_docs` / `search_docs` / `propose_patch` / `write_doc` / `web_search`。
  其中只有 `propose_patch` 与 `write_doc` 会产生待写入动作，而写盘必经审批；`web_search` 出网但只读。
  「联网」开关决定的是**这一枚 function 工具有没有出站**：开 = 递 6 枚，关 = 递 5 枚，工具清单同步显示。
  出站只允许一种形状（`{type:"function", function}`）——这是真机 400/422 量出来的教训，
  账在 `docs/superpowers/plans/README.md` 批次 5-㊹ 一节与提交 `ef46153`。
- **插件与技能**：内置插件首次启动种到盘上，用户改过就永不覆盖；有技能市场与技能装载。
- **皮肤广场 16 套**（8 系列 × 昼夜）：`绯青`（昼影 / 夜影）、`青瓷`（昼镜 / 夜镜）、`晴窗`（昼颜 / 夜颜）、`暖砂`（昼颜 / 夜阑）、
  `萤川`（昼草 / 夜萤）、`朱径`（昼鸟 / 夜灯）、`幽谷`（昼光 / 夜岚）、`樱站`（昼樱 / 夜樱），
  每套都是带整窗画面的皮肤，出厂配色不再单独充当皮肤。**四层质感（背景 / 玻璃 / 表面 / 图案）与窗角那枚挂件逐套两两不同**
  （2026-10-17 用户否掉「只换画」那一版后，这一刀把整套拆开、每套各配一枚挂件）。十六张画面**全部是外站的动漫二次元插画位图**
  （`.jpg`，2026-10-17 第四刀换笔、第五刀再扩四张）：取自 **Safebooru 的 `original` 原创插画**
  （不是任何游戏 / 番剧的角色；画师原作分别发在 Pixiv / X / ArtStation），
  八张母图各出昼 / 夜两版，按 1536×1024 落盘，**没有一张是墨宸自己生成的**——
  口径由用户 2026-10-17 那两句话定：「从网上寻找一点好看的……**不要自己创建图片**」，
  以及「**我要的是中国的真人美女图片或动漫二次元图片做装扮不要外国的**」
  （前一轮换上的 Unsplash 西方人像因此被换掉；中国真人照片本机没有可用通路，见下文）。
  八张的 Safebooru 索引号 / 画师 / 原作地址，以及**这些画并未取得再分发授权**
  这一层如实说明，全写在 `docs/ATTRIBUTION.md`。
  质量由两道像素闸 G1（分层桶数）与 G2（全局不空）盯
  （`apps/desktop/scripts/check-scene-art.mjs`，跑
  `pnpm --filter @mochen/desktop check:scene-art`；需先 build 并自起一台实例；
  原「两缘 / 中段」那两条对**人像**是范畴错误，已降为观察项，理由写在脚本头部）。
  仓内还留着波2a 那批矢量画的生成器（`apps/desktop/scripts/gen-scene-svgs.mjs` + 配色表
  `apps/desktop/scripts/scene-palettes.mjs`），它产出的六个 `.svg` 已不再进广场。
- **中文输入法组合态**（IME）、**思考窗**（按发送到首字之间不再空窗）、**视图过渡与弹簧缓动**——
  这三件都是真机巡检量出来的缺口，不是先设计后实现的。

## 怎么跑

```bash
pnpm install                 # 没装全局 pnpm 时先 `npm i -g pnpm@11`，版本见 packageManager
pnpm mock-provider           # 本地假模型服务（8787），不联网也能把整条链路跑通
pnpm dev                     # 开发
pnpm build && pnpm smoke     # 构建后起一次真实例做冒烟
pnpm verify:smoke            # 真机冒烟门禁：预加载真的跑没跑、IPC 通不通、有没有错误
```

> 本机实测（2026-11-30）：`pnpm` 在 PATH 里（11.7.0），`node -v` 是 26.13.0，
> 两者都满足 `engines`（node ≥24 / pnpm ≥11）；本机没有 `corepack`，直接用 `pnpm` 即可。

> **构建约定**（2026-11-26 真机教训）：渲染进程开了 `sandbox: true`，而沙箱**不加载 ESM 预加载**。
> `apps/desktop/src/preload/` 必须产出 CJS 的 `index.cjs`（`electron.vite.config.ts` 已钉死 format 与扩展名）。
> 用 `.mjs` 的后果不是白屏：窗口照常画出来、导航照常点，但 `window.mochen` 是 `undefined`，
> 所有 IPC 全哑（界面上先炸的会是 `onAgentEvent` / `onQuitFlushRequest`）。

模型地址与密钥在界面里配（连接 + 档案两层），仓库里没有也不该有凭据文件。
作品目录由你在首次启动时指定；会话 JSONL 与写盘前备份落在作品目录的 `.mochen/` 下，
**永远不进仓库**（`.gitignore` 里有这一条，且写明了理由）。

## 目录

| 路径                         | 装的是什么                                                   |
| ---------------------------- | ------------------------------------------------------------ |
| `apps/desktop/src/main/`     | Electron 主进程：服务编排、插件宿主、审批读取、提示词装配    |
| `apps/desktop/src/preload/`  | 桥：界面能调的 IPC 面                                        |
| `apps/desktop/src/renderer/` | 界面：组件、store、utils（纯函数 + 各自的用例）              |
| `packages/contracts/`        | 跨进程共享的 zod 契约与工具/档案/皮肤的表                    |
| `packages/fs-store/`         | 作品目录读写、变更历史、技能装载                             |
| `packages/agent-runtime/`    | 与模型对话的运行时：流式解析、工具调用、每轮出站字段         |
| `packages/plugin-kernel/`    | 插件宿主内核：插件工具的挂载与调用                           |
| `packages/dsh-host/`         | 真 DeepSeek Harness 内核 + 本机 OpenAI 网关（外部 DSH 插件） |
| `tools/`                     | 假模型服务、图标容器检查与各类工程脚本                       |
| `apps/desktop/scripts/`      | 人像画像素闸 G1/G2 与矢量画生成器（皮肤那套不在 `tools/`）   |
| `docs/superpowers/plans/`    | 逐批的实现计划与「本轮真机量到了什么」的账（中文）           |

## 出处与许可

界面与交互层有大量照搬开源项目 **deepwrite** 的同源实现（结构、CSS、行为）：
上游 `https://github.com/20090106-520/deepwrite`（v1.5.6），设置中心骨架另参考
`https://github.com/swjybky/deepwrite`。许可证是 Apache-2.0，全文保留在 `LICENSE-DEEPWRITE.txt`，
**逐文件**的对照表在 `docs/ATTRIBUTION.md`——想知道某块样式是谁写的，看那张表而不是猜。
本仓库自己的部分是：写作向的领域模型（档案 / 伏笔 / 水词 / 审稿 / 变更历史这套），
以及皮肤广场及其像素闸。

## 现在还没有的

- **没有账号系统，也没有云端同步**；数据就是本地文件。可选的一条 WebDAV 通路只做整书备份的
  推送 / 列表 / 拉回（设置中心「备份」页签，`push / list / pull`），**不是多端协同**：
  远程那份是某一刻的整书快照，不会跟本地双向合并。
- 皮肤广场 16 套的四层与挂件都在仓内（挂件是代码里的矢量件，随皮肤配色表走），
  但 16 张画面**全部是外站的动漫插画**，再分发授权并未取得（画是画师发在 Pixiv 的原创作品，
  Pixiv 条款不授予第三方再分发权），风险如实记在 `docs/ATTRIBUTION.md`。自用无碍，
  对外分发前必须换成有授权的素材。
- 语音输入只到「接进了输入卡」，没做方言与长录音的稳定性验证。
- 分镜/漫剧那条线不在本仓库，别在这里找。

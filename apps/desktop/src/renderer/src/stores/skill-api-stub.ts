import type { RendererApi } from "@mochen/contracts";

/**
 * 技能相关新通道的**测试占位实现**（2026-11-10）。
 *
 * 【为什么抽成一份而不是每个测试各写一遍】
 * `RendererApi` 加了五条通道（列远端源 / 取预览 / 装远端 / 存自写 / 删），
 * 而渲染层的 store 测试里有八处「整份 API 的假对象」。五条各写一遍就是 8 × 18 行，
 * 其中 `useProviderStore.test.ts` 本来只剩 4 行余量，直接顶破 800 行预算——
 * 预算被顶破之后最容易被顺手放宽，那是比重写一遍更坏的结果。
 *
 * 【这里的返回值一律「什么都没做成功」】
 * 这些用例验的是别的东西（书、模型档案、自动保存），技能通道只要**不抛**、形状对就够。
 * 真验技能通路的用例在 `useSkillFetchStore.test.ts` 与主进程那两份里。
 */
export const SKILL_API_STUBS = {
  listRemoteSkills: async () => ({ entries: [], listed: false, notice: "", source: "" }),
  previewRemoteSkill: async () => ({
    ok: false,
    notice: "",
    dirName: "",
    displayName: "",
    description: "",
    stages: [],
    appliesTo: [],
    skillMd: "",
    synthesized: false,
    bytes: 0,
    fetchedFrom: ""
  }),
  installRemoteSkill: async () => ({ ok: false, notice: "", dirName: "", displayName: "" }),
  convertWebpageSkill: async () => ({
    ok: false,
    notice: "",
    dirName: "",
    displayName: "",
    bytes: 0,
    truncated: false,
    sourceUrl: ""
  }),
  saveAuthoredSkill: async () => ({ ok: false, notice: "", dirName: "", displayName: "" }),
  removeSkill: async () => ({ ok: false, notice: "", dirName: "", displayName: "" }),
  // 导入技能包两条（2026-12-12）：默认档是「用户把框关了」——notice 空串，
  // 与主进程取消时的回执一致，无关用例不会因为一句凭空出现的回执而红。
  importSkillPackZip: async () => ({ ok: false, notice: "", dirName: "", files: 0 }),
  importSkillPackFolder: async () => ({ ok: false, notice: "", dirName: "", files: 0 }),
  // 覆盖重导（2026-12-12）：同样无参，语义由主进程的会话记忆决定。
  importSkillPackOverwrite: async () => ({ ok: false, notice: "", dirName: "", files: 0 }),
  // 打开留档目录（2026-12-12）：无参；默认档是「打不开」且不带话，
  // 与取消同一条口径——无关用例不会因为一句凭空出现的回执而红。
  openSkillBackupDir: async () => ({ ok: false, notice: "" }),
  // 恢复上一版（2026-12-13）：无参；默认档同样是「什么也没发生且不带话」，
  // 无关用例不会因为一句凭空出现的回执而红。
  restoreSkillBackup: async () => ({ ok: false, notice: "" }),
  // 留档清单 / 按版本恢复（2026-12-13）：默认档都是「空表、不带话」与「没恢复成」，
  // 无关用例不会因为一句凭空出现的回执或一行留档而红。
  listSkillBackups: async () => ({ ok: true, notice: "", entries: [] }),
  restoreSkillBackupAt: async () => ({ ok: false, notice: "" }),
  // 素材上传两条（2026-12-13）：与技能无关，但同样属于「这批夹具一律不该碰」的无参通道——
  // 八处假对象各抄两行就把 `useBookStore.test.ts` 与 `useProviderStore.test.ts` 顶过 800 行，
  // 本文件当初正是为这件事而抽。默认档是「用户把框关了」，与主进程取消时的回执同形。
  uploadMaterialsFiles: async () => ({ ok: false, reason: "canceled", message: "" }),
  uploadMaterialsFolder: async () => ({ ok: false, reason: "canceled", message: "" }),
  // DSH 插件三条（2026-12-14）：与技能无关，但同样属于「这批夹具一律不该碰」的通道。
  // `useBookStore.test.ts` 与 `useProviderStore.test.ts` 在加它们之前正好贴着 800 行，
  // 八处假对象各抄三行又会顶破预算——与素材上传两条同一个理由。
  // 默认档是「一条都没列出来 / 什么都没做成且不带话」，无关用例不会因此红。
  listDshPlugins: async () => ({ ok: false, rows: [], message: "" }),
  installDshPlugin: async () => ({ ok: false, message: "" }),
  removeDshPlugin: async () => ({ ok: false, message: "" }),
  // DSH 界面内嵌三条（2026-12-14）：同属「这批夹具一律不该碰」的通道。
  // 默认档是「没打开成且不带话 / 什么都没挪 / 什么都没关」
  openDshUi: async () => ({ ok: false, message: "" }),
  moveDshUi: async () => {},
  closeDshUi: async () => {},
  // SkillHub 广场三条（2026-12-14）：同属「夹具不该碰」的只读通道。
  // 默认档是「列不出来 / 没取到计划且不带话」，无关用例不会因此红。
  listSkillHubPlugins: async () => ({
    ok: false,
    items: [],
    page: 1,
    pageSize: 20,
    total: 0,
    message: ""
  }),
  listSkillHubCategories: async () => ({ ok: false, items: [], message: "" }),
  skillHubInstallPlan: async () => ({
    ok: false,
    fullName: "",
    source: "",
    steps: [],
    repositoryUrl: "",
    headSha: "",
    profile: "",
    message: ""
  })
} satisfies Pick<
  RendererApi,
  | "listRemoteSkills"
  | "previewRemoteSkill"
  | "installRemoteSkill"
  | "convertWebpageSkill"
  | "saveAuthoredSkill"
  | "removeSkill"
  | "importSkillPackZip"
  | "importSkillPackFolder"
  | "importSkillPackOverwrite"
  | "openSkillBackupDir"
  | "restoreSkillBackup"
  | "listSkillBackups"
  | "restoreSkillBackupAt"
  | "uploadMaterialsFiles"
  | "uploadMaterialsFolder"
  | "listDshPlugins"
  | "installDshPlugin"
  | "removeDshPlugin"
  | "openDshUi"
  | "moveDshUi"
  | "closeDshUi"
  | "listSkillHubPlugins"
  | "listSkillHubCategories"
  | "skillHubInstallPlan"
>;

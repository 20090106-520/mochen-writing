import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { MarketEntry } from "@mochen/contracts";
import { useSkillMarketStore } from "./useSkillMarketStore";

function entry(over: Partial<MarketEntry> = {}): MarketEntry {
  return {
    dirName: "chapter-intent",
    displayName: "落笔前先问清楚",
    summary: "动笔前问清楚。",
    category: "构思",
    origin: "改编自 linhut/dsh-skills 的 brainstorming（MIT）",
    license: "MIT",
    skillMd: "---\nname: 落笔前先问清楚\n---\n\n正文\n",
    installed: false,
    shadowedByBook: false,
    ...over
  };
}

const api = {
  listMarket: vi.fn(),
  installMarketSkill: vi.fn(),
  uninstallMarketSkill: vi.fn(),
  // 导入技能包的两条通道（2026-12-12）：都**不收参数**，路径由主进程弹框产生。
  importSkillPackZip: vi.fn(),
  importSkillPackFolder: vi.fn(),
  // 覆盖重导（2026-12-12）：同样不收参数——覆盖谁由主进程记着的「刚才被同名拒掉的那一份」定。
  importSkillPackOverwrite: vi.fn(),
  // 打开留档目录（2026-12-12）：无参，目录由主进程拼。
  openSkillBackupDir: vi.fn(),
  // 恢复上一版（2026-12-13）：同样无参——恢复谁、从哪份恢复在主进程的会话记忆里。
  restoreSkillBackup: vi.fn(),
  // 装卸完要去刷技能库那张表（agent store 的 refreshSkills），所以这条通道也得在场。
  // 不给桩的话 refreshSkills 会在自己内部把 TypeError 吞掉、断言照样「通过」——
  // 那种绿灯比红光更坏，它证明不了刷过。
  listSkills: vi.fn()
};

beforeEach(() => {
  setActivePinia(createPinia());
  api.listMarket.mockReset();
  api.installMarketSkill.mockReset();
  api.uninstallMarketSkill.mockReset();
  api.importSkillPackZip.mockReset();
  api.importSkillPackFolder.mockReset();
  api.importSkillPackOverwrite.mockReset();
  api.openSkillBackupDir.mockReset();
  api.restoreSkillBackup.mockReset();
  api.listSkills.mockReset();
  api.listSkills.mockResolvedValue([]);
  vi.stubGlobal("window", { mochen: api });
});

describe("refresh", () => {
  it("把主进程判好的那张表原样收下", async () => {
    api.listMarket.mockResolvedValue({ entries: [entry()], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.refresh();
    expect(store.listed).toBe(true);
    expect(store.visible.map((e) => e.dirName)).toEqual(["chapter-intent"]);
  });

  it("列不出来：标成没列出来并给出原因，**不假装市场是空的**", async () => {
    api.listMarket.mockRejectedValue(new Error("磁盘读不到"));
    const store = useSkillMarketStore();
    await store.refresh();
    expect(store.listed).toBe(false);
    expect(store.notice).toContain("磁盘读不到");
  });

  it("主进程回 listed:false 时照抄它，不自己乐观成 true", async () => {
    api.listMarket.mockResolvedValue({ entries: [], listed: false, notice: "技能目录没权限" });
    const store = useSkillMarketStore();
    await store.refresh();
    expect(store.listed).toBe(false);
    expect(store.notice).toContain("技能目录没权限");
  });
});

describe("install / uninstall", () => {
  it("装完**必须重列**，installed 那一态由主进程说了算——store 不自己翻", async () => {
    // 这条是市场那条铁律的可执行版本：主进程这一刻回的是「还没装上」，
    // store 若自己把 installed 翻成 true，卡片上就会亮起一个没装过的技能。
    api.installMarketSkill.mockResolvedValue("装好了《落笔前先问清楚》。");
    api.listMarket.mockResolvedValue({ entries: [entry()], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.install("chapter-intent");
    expect(api.listMarket).toHaveBeenCalledTimes(1);
    expect(store.entries[0]?.installed).toBe(false);
  });

  it("主进程说装上了，重列后那一态才变 true", async () => {
    api.installMarketSkill.mockResolvedValue("装好了《落笔前先问清楚》。");
    api.listMarket
      .mockResolvedValueOnce({ entries: [entry()], listed: true, notice: "" })
      .mockResolvedValueOnce({ entries: [entry({ installed: true })], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.refresh();
    await store.install("chapter-intent");
    expect(store.entries[0]?.installed).toBe(true);
    expect(store.notice).toContain("装好了");
  });

  it("装完把**技能库那张表**也刷一次——那是 agent store 的另一张表，不刷它就一直停在装之前", async () => {
    // 这里盯的是 `listSkills` 而不是 `listMarket`：两张表分属两个 store，
    // 只刷市场那张的话，用户切回「已有的」看到的是装之前的列表，而 notice 写着「装好了」。
    api.listMarket.mockResolvedValue({ entries: [entry()], listed: true, notice: "" });
    api.installMarketSkill.mockResolvedValue("装好了。");
    api.listSkills.mockResolvedValue([]);
    const store = useSkillMarketStore();
    await store.install("chapter-intent");
    expect(api.listSkills).toHaveBeenCalled();
  });

  it("卸也要刷技能库：盘上少了一个目录，那张表同样过期", async () => {
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    api.uninstallMarketSkill.mockResolvedValue("卸掉了。");
    api.listSkills.mockResolvedValue([]);
    const store = useSkillMarketStore();
    await store.uninstall("chapter-intent");
    expect(api.listSkills).toHaveBeenCalled();
  });

  it("只递目录名出去：路径由主进程按清单拼", async () => {
    api.installMarketSkill.mockResolvedValue("装好了。");
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.install("chapter-intent");
    expect(api.installMarketSkill).toHaveBeenCalledWith("chapter-intent");
    api.uninstallMarketSkill.mockResolvedValue("卸掉了。");
    await store.uninstall("chapter-intent");
    expect(api.uninstallMarketSkill).toHaveBeenCalledWith("chapter-intent");
  });

  it("失败只写一句中文，不摆一个假的成功态", async () => {
    api.installMarketSkill.mockResolvedValue("《落笔前先问清楚》已经装在全局技能目录里了。");
    api.listMarket.mockResolvedValue({ entries: [entry()], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.install("chapter-intent");
    expect(store.notice).toContain("已经装在全局技能目录里了");
  });

  it("通道抛错：说清是没能装卸，且 busy 一定松开（否则按钮永远点不动）", async () => {
    api.installMarketSkill.mockRejectedValue(new Error("EPERM"));
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.install("chapter-intent");
    expect(store.notice).toContain("没能装卸这一条");
    expect(store.notice).toContain("EPERM");
    expect(store.busyDirName).toBe("");
    expect(store.isBusyOn("chapter-intent")).toBe(false);
  });

  it("同一时刻只跑一个：第二次调用被挡下，不重复写盘", async () => {
    let release: (v: string) => void = () => {};
    api.installMarketSkill.mockReturnValue(new Promise<string>((r) => (release = r)));
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    const first = store.install("chapter-intent");
    expect(store.isBusyOn("chapter-intent")).toBe(true);
    await store.install("chapter-intent");
    expect(api.installMarketSkill).toHaveBeenCalledTimes(1);
    release("装好了。");
    await first;
    expect(store.busyDirName).toBe("");
  });
});

describe("importPack（2026-12-12）", () => {
  const RECEIPT = "装好了《伏笔收束术》（目录 foreshadow-ledger）：写进去 2 个文本文件。";

  it("成功回执原样上屏，并且两张表都刷（新技能要立刻出现在列表里）", async () => {
    api.importSkillPackZip.mockResolvedValue({
      ok: true,
      notice: RECEIPT,
      dirName: "foreshadow-ledger",
      files: 2
    });
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.importPack("zip");
    expect(store.notice).toBe(RECEIPT);
    expect(api.listSkills).toHaveBeenCalled();
    expect(store.importing).toBe(false);
  });

  it("市场重列自己带了 notice 时，导入回执不被它顶掉——用户刚问的那件事必须有结论", async () => {
    api.importSkillPackZip.mockResolvedValue({
      ok: true,
      notice: RECEIPT,
      dirName: "foreshadow-ledger",
      files: 2
    });
    // 市场清单列不出来（旧实现里 `refresh()` 会把这句写进 notice，写在导入回执之后）。
    api.listMarket.mockResolvedValue({ entries: [], listed: false, notice: "技能目录没权限" });
    const store = useSkillMarketStore();
    await store.importPack("zip");
    expect(store.notice).toBe(RECEIPT);
  });

  it("取消（主进程回空串）时页面不冒一句话", async () => {
    api.importSkillPackFolder.mockResolvedValue({ ok: false, notice: "", dirName: "", files: 0 });
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.importPack("folder");
    expect(store.notice).toBe("");
  });

  it("失败的中文原因照抄（同名、缺字段都由主进程说），不自己编一句「导入成功」", async () => {
    api.importSkillPackFolder.mockResolvedValue({
      ok: false,
      notice: "已经有一份同名的技能（taken）了，不会覆盖你手里那份。",
      dirName: "",
      files: 0
    });
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.importPack("folder");
    expect(store.notice).toContain("已经有一份同名的技能");
  });

  it("通道抛错：说清是没能导入，且 importing 一定松开（否则两颗钮永远点不动）", async () => {
    api.importSkillPackZip.mockRejectedValue(new Error("EPERM"));
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.importPack("zip");
    expect(store.notice).toContain("没能导入这个技能包");
    expect(store.notice).toContain("EPERM");
    expect(store.importing).toBe(false);
  });

  it("只递档位、不递路径：两条通道都是无参的", async () => {
    api.importSkillPackZip.mockResolvedValue({ ok: false, notice: "", dirName: "", files: 0 });
    api.importSkillPackFolder.mockResolvedValue({ ok: false, notice: "", dirName: "", files: 0 });
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.importPack("zip");
    await store.importPack("folder");
    expect(api.importSkillPackZip).toHaveBeenCalledWith();
    expect(api.importSkillPackFolder).toHaveBeenCalledWith();
  });

  it("把成败回给调用点（2026-12-12）：装成 true；没装成 / 取消 / 抛错都是 false", async () => {
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    api.importSkillPackZip.mockResolvedValueOnce({
      ok: true,
      notice: "装好了",
      dirName: "x",
      files: 1
    });
    api.importSkillPackZip.mockResolvedValueOnce({
      ok: false,
      notice: "同名",
      dirName: "",
      files: 0
    });
    api.importSkillPackZip.mockRejectedValueOnce(new Error("EPERM"));
    const store = useSkillMarketStore();
    // 「要不要把用户带到那张卡上」只能读这个值：看 notice 文字去猜就是第二份判据。
    expect(await store.importPack("zip")).toBe(true);
    expect(await store.importPack("zip")).toBe(false);
    expect(await store.importPack("zip")).toBe(false);
  });

  it("详情与覆盖标记跟着回执一起落到 store（2026-12-12）：同名失败自动展开", async () => {
    api.importSkillPackZip.mockResolvedValue({
      ok: false,
      notice: "这 2 份都没装上：a（已有一份同名技能）、b（没有 SKILL.md）。",
      dirName: "",
      files: 0,
      canOverwrite: true,
      details: [
        { label: "a", ok: false, reason: "已有一份同名技能", entries: 4, files: 0, dropped: 0 },
        { label: "b", ok: false, reason: "没有 SKILL.md", entries: 1, files: 0, dropped: 0 }
      ]
    });
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    await store.importPack("zip");
    expect(store.details).toHaveLength(2);
    // 有同名失败时默认展开：那颗「覆盖」钮就挨着详情，「哪一份撞了名」得先看得见。
    expect(store.detailsOpen).toBe(true);
    expect(store.canOverwrite).toBe(true);
    store.toggleDetails();
    expect(store.detailsOpen).toBe(false);
  });

  it("新一次导入先把上一次的详情清掉（否则点开会看到上一批的数字）", async () => {
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    api.importSkillPackZip.mockResolvedValueOnce({
      ok: true,
      notice: "装好了 2 份",
      dirName: "x",
      files: 2,
      details: [{ label: "x", ok: true, reason: "", entries: 2, files: 2, dropped: 0 }]
    });
    api.importSkillPackZip.mockResolvedValueOnce({ ok: true, notice: "", dirName: "", files: 0 });
    const store = useSkillMarketStore();
    await store.importPack("zip");
    expect(store.details).toHaveLength(1);
    await store.importPack("zip");
    expect(store.details).toEqual([]);
    expect(store.detailsOpen).toBe(false);
    expect(store.canOverwrite).toBe(false);
  });

  it("覆盖重导：只表达「重试刚才那一下」，一个参数都不递", async () => {
    api.importSkillPackOverwrite.mockResolvedValue({
      ok: true,
      notice: "覆盖了《a》：新增 1 个文件、改写 2 个、删除 1 个（按路径计）。",
      dirName: "a",
      files: 4,
      backupDir: "C:/skills/.backup/a-2026-12-12T10-00-00-000Z"
    });
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    const store = useSkillMarketStore();
    expect(await store.overwriteLast()).toBe(true);
    expect(api.importSkillPackOverwrite).toHaveBeenCalledWith();
    expect(store.notice).toContain("覆盖了《a》");
  });
});

describe("留档：那颗钮的依据与它自己的失败（2026-12-12）", () => {
  it("覆盖过的回执把 backedUp 落到 store：没覆盖过就是 false（没有旧的那份可看）", async () => {
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    api.importSkillPackOverwrite.mockResolvedValue({
      ok: true,
      notice: "覆盖了《a》：新增 1 个文件…\n旧的那份留档在 C:/skills/.backup/a-…",
      dirName: "a",
      files: 4,
      backupDir: "C:/skills/.backup/a-2026-12-12T10-00-00-000Z",
      backedUp: true
    });
    const store = useSkillMarketStore();
    await store.overwriteLast();
    expect(store.backedUp).toBe(true);

    // 新一次导入先把它清掉：留着上一批的 true，那颗钮会指向「这次并没有的留档」。
    api.importSkillPackZip.mockResolvedValue({
      ok: true,
      notice: "装好了",
      dirName: "b",
      files: 1
    });
    await store.importPack("zip");
    expect(store.backedUp).toBe(false);
  });

  it("打开留档目录：一个参数都不递；成功不写回执（否则把刚上屏的导入回执顶掉）", async () => {
    api.openSkillBackupDir.mockResolvedValue({
      ok: true,
      notice: "已打开留档目录：C:/skills/.backup"
    });
    const store = useSkillMarketStore();
    store.notice = "覆盖了《a》：新增 1 个文件、改写 2 个、删除 1 个。";
    await store.openBackup();
    expect(api.openSkillBackupDir).toHaveBeenCalledWith();
    // 成功的反馈是「系统的窗口自己弹出来了」，不必用一句话换掉回执里那个留档路径。
    expect(store.notice).toContain("覆盖了《a》");
  });

  it("恢复上一版：回执落在同一格（含「覆盖后的那份在哪」），成功时刷新技能表", async () => {
    // 2026-12-13：这条回执不能像「打开留档目录」那样成功不吭声——
    // 「覆盖后的那份现在在哪」只有主进程知道，而用户很可能想再换回去。
    api.listMarket.mockResolvedValue({ entries: [], listed: true, notice: "" });
    api.restoreSkillBackup.mockResolvedValue({
      ok: true,
      notice:
        "恢复了 1 个技能：\n· a：回到 2026-12-13 08:20:31 那一版；覆盖后的那份留着：C:/skills/.backup/a-2026-12-13T08-25-00-000Z"
    });
    const store = useSkillMarketStore();
    store.backedUp = true;
    store.canRestore = true;
    const before = api.listSkills.mock.calls.length;
    await store.restoreBackup();
    expect(api.restoreSkillBackup).toHaveBeenCalledWith();
    expect(store.notice).toContain("恢复了 1 个技能");
    expect(store.notice).toContain("覆盖后的那份留着");
    // 与导入同一套刷新：不刷的话技能库那张卡还是覆盖后的版本，用户以为没恢复。
    expect(api.listSkills.mock.calls.length).toBe(before + 1);
    expect(store.importing).toBe(false);
    // 恢复成功后「恢复」那颗钮要收起来（2026-12-13 真机）：主进程记忆已清空，
    // 钮留着再点只会得到一句「还没有覆盖过」，等于让用户以为还有一版可撤销。
    expect(store.canRestore).toBe(false);
    // 但「打开留档目录」不能跟着消失（真机上正是这么丢的）：`.backup` 里那几份还在，
    // 用户下一步最可能就是想去看一眼。
    expect(store.backedUp).toBe(true);
  });

  it("恢复失败也要出声：主进程那句话原样上屏（静默失败等于让用户以为已经回到旧版）", async () => {
    api.restoreSkillBackup.mockResolvedValue({
      ok: false,
      notice: "这一次会话里还没有覆盖过技能，没有可以恢复的上一版。"
    });
    const store = useSkillMarketStore();
    await store.restoreBackup();
    expect(store.notice).toContain("还没有覆盖过");
    expect(store.importing).toBe(false);
  });

  it("打开失败：把主进程那句话写进来（窗口没弹出来时必须出声）", async () => {
    api.openSkillBackupDir.mockResolvedValue({
      ok: false,
      notice: "打不开留档目录（C:/skills/.backup）：Failed to open path"
    });
    const store = useSkillMarketStore();
    await store.openBackup();
    expect(store.notice).toContain("Failed to open path");
  });

  it("通道抛错：说清是打不开留档目录，且不许静默", async () => {
    api.openSkillBackupDir.mockRejectedValue(new Error("EPERM"));
    const store = useSkillMarketStore();
    await store.openBackup();
    expect(store.notice).toContain("打不开留档目录");
    expect(store.notice).toContain("EPERM");
  });
});

describe("详情里点名字就复制（2026-12-12）", () => {
  it("复制成功：那个名字亮起「已复制」，1.5 秒后自己复原", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => undefined) } });
    vi.useFakeTimers();
    const store = useSkillMarketStore();
    await store.copyDropped("scripts/anti-ai-scan.py");
    expect(store.copiedName).toBe("scripts/anti-ai-scan.py");
    expect(store.copyNote).toBe("");
    vi.advanceTimersByTime(1500);
    expect(store.copiedName).toBe("");
    vi.useRealTimers();
  });

  it("系统拒绝时不假装成了：不给「已复制」，而是给一句人话", async () => {
    // 复制没有任何可见副作用：这里若还亮「已复制」，用户会粘出上一条剪贴板内容。
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error("denied");
        })
      }
    });
    const store = useSkillMarketStore();
    await store.copyDropped("scripts/a.py");
    expect(store.copiedName).toBe("");
    expect(store.copyNote).toContain("scripts/a.py");
    expect(store.copyNote).toContain("复制不了");
  });
});

describe("筛选", () => {
  it("「全部」摆全部；选某一类只摆那一类——判定在 store，模板不自己 filter", async () => {
    api.listMarket.mockResolvedValue({
      entries: [
        entry({ dirName: "a", category: "构思" }),
        entry({ dirName: "b", category: "结构" }),
        entry({ dirName: "c", category: "文风" })
      ],
      listed: true,
      notice: ""
    });
    const store = useSkillMarketStore();
    await store.refresh();
    expect(store.visible).toHaveLength(3);
    store.setFilter("结构");
    expect(store.visible.map((e) => e.dirName)).toEqual(["b"]);
    store.setFilter("全部");
    expect(store.visible).toHaveLength(3);
  });
});

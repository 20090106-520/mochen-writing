import { unusedApiStub } from "./unused-api-stub";
import { providerQuotaApiStub } from "./provider-quota-api-stub";
/**
 * 自动保存排程 × 设置档（2026-10-05 设置页「写作」页签的接线证据）。
 * 排程真身 scheduleAutoSave 每次键入重读偏好档：默认 2000ms（与原常量同值，行为不变）；
 * 0 = 关（不排程，只剩手动保存）；5000 = 到点才存。落盘真身仍是 writeDoc 那条指纹链。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  DEFAULT_CHANGE_RETENTION,
  DEFAULT_PERMISSION_MODE,
  type BookOpenResult,
  type DocContent,
  type DocWriteResult,
  type RendererApi
} from "@mochen/contracts";
import { AUTOSAVE_PREFERENCE_KEY } from "../utils/autosave-preference";
import { useBookStore } from "./useBookStore";
import { SKILL_API_STUBS } from "./skill-api-stub";

const openResult: BookOpenResult = {
  rootPath: "/book",
  meta: {
    id: "b1",
    title: "深渊之下",
    schemaVersion: 1,
    stages: [{ id: "draft", name: "正文" }],
    activeStage: "draft",
    permissionMode: DEFAULT_PERMISSION_MODE,
    chapterOrder: ["chapters/01-a.md"]
  },
  docs: [{ relPath: "chapters/01-a.md", kind: "chapter", title: "开局" }]
};

const writeDoc = vi.fn<
  (relPath: string, content: string, expectedFingerprint: string) => Promise<DocWriteResult>
>(async (): Promise<DocWriteResult> => ({
  ok: true,
  fingerprint: "fp-next",
  backupRelPath: null
}));

const prefs = new Map<string, string>();

const api = {
  pickBookDirectory: vi.fn(async (): Promise<string | null> => "/book"),
  openBook: vi.fn(async () => openResult),
  createBook: vi.fn(async () => {
    throw new Error("不该建书");
  }),
  // 作品库（2026-10-21）：applyOpened 会顺手刷一次清单。
  listRecentBooks: vi.fn(async () => ({ books: [] })),
  forgetRecentBook: vi.fn(async () => ({ books: [] })),
  saveMeta: vi.fn(async () => {}),
  readDoc: vi.fn(async (relPath: string) => ({
    relPath,
    content: "正文\n",
    fingerprint: "fp-a"
  })),
  writeDoc,
  createDoc: vi.fn(async () => {
    throw new Error("不该建稿");
  }),
  renameDoc: vi.fn(async () => {
    throw new Error("不该改文件名");
  }),
  appearanceGet: vi.fn(async () => {
    throw new Error("不该读外观");
  }),
  appearanceSave: vi.fn(async () => {
    throw new Error("不该写外观");
  }),
  startTurn: vi.fn(async () => {
    throw new Error("不该发轮次");
  }),
  interruptTurn: vi.fn(async () => {
    throw new Error("不该打断");
  }),
  decideProposal: vi.fn(async () => {
    throw new Error("不该裁决提案");
  }),
  proposalDiff: vi.fn(async () => {
    throw new Error("不该算 diff");
  }),
  loadSession: vi.fn(async () => {
    throw new Error("不该载会话");
  }),
  listSessions: vi.fn(async () => []),
  contextPreview: vi.fn(async () => ({
    profileId: "",
    profileName: "",
    items: [],
    chars: 0,
    approxTokens: 0,
    empty: true
  })),
  providerView: vi.fn(async () => {
    throw new Error("不该读 provider");
  }),
  providerSave: vi.fn(async () => {
    throw new Error("不该写 provider");
  }),
  providerConnectionRemove: vi.fn(async () => {
    throw new Error("不该删连接");
  }),
  providerVerify: vi.fn(async () => {
    throw new Error("不该体检");
  }),
  openProviderKeyPage: vi.fn(async () => {
    throw new Error("不该开密钥页");
  }),
  openWebSource: vi.fn(async () => {
    throw new Error("不该点开搜索来源");
  }),
  openZhuqueUi: vi.fn(async () => {
    throw new Error("不该打开朱雀检测");
  }),
  moveZhuqueUi: vi.fn(async () => {
    throw new Error("不该挪动朱雀检测");
  }),
  closeZhuqueUi: vi.fn(async () => {
    throw new Error("不该收起朱雀检测");
  }),
  readZhuqueUi: vi.fn(async () => {
    throw new Error("不该读朱雀检测结果");
  }),
  listModels: vi.fn(async () => {
    throw new Error("不该拉模型");
  }),
  profileUpsert: vi.fn(async () => {
    throw new Error("不该建档");
  }),
  profileRemove: vi.fn(async () => {
    throw new Error("不该删档");
  }),
  profileEnable: vi.fn(async () => {
    throw new Error("不该启停");
  }),
  setUtility: vi.fn(async () => {
    throw new Error("不该改后台杂活模型");
  }),
  onAgentEvent: vi.fn(() => () => {}),
  // 退出握手（P0-6）：这一格用例不碰它，给一对无害的假身即可过 RendererApi 的形状关。
  onQuitFlushRequest: () => () => {},
  onBookRecap: () => () => {},
  quitFlushDone: async () => {},
  saveFile: vi.fn(async () => true),
  buildExport: vi.fn(async () => ({
    content: "",
    bytes: null,
    format: "markdown" as const,
    filename: "",
    byteSize: 0
  })),
  listChanges: vi.fn(async () => []),
  readChange: vi.fn(async () => {
    throw new Error("不该读改稿备份");
  }),
  diffChange: vi.fn(async () => {
    throw new Error("不该算改稿对比");
  }),
  diffChangePair: vi.fn(async () => {
    throw new Error("不该算两版对比");
  }),
  restoreChange: vi.fn(async () => {
    throw new Error("不该回滚");
  }),
  notify: vi.fn(),
  listSkills: vi.fn(async () => {
    throw new Error("不该列技能");
  }),
  readSkill: vi.fn(async () => {
    throw new Error("不该读技能");
  }),
  // 2026-10-06 批次 5-⑧：`satisfies RendererApi` 要求保留上限这三枚在场，但自动保存这条路一个都不用。
  // 给默认档快照，真被调到也只会拿到「什么都没设过」，不会让本组用例的断言莫名其妙地红。
  changesRetentionGet: async () => ({ persisted: false, retention: DEFAULT_CHANGE_RETENTION }),
  changesRetentionSave: async (r) => r,
  changesPruneNow: async () => ({ removed: 0, kept: 0, freedBytes: 0, keptBytes: 0 }),
  // 技能市场三枚（2026-10-07 批次 5-㉖）：satisfies RendererApi 要求它们在场，
  // 但这些 store 一个都不用。给的是「空表 + 没问过」的默认档，
  // 真被调到也只会拿到「市场里什么都没有」这一种结果——不会让无关的断言莫名其妙地红。
  listMarket: async () => ({ entries: [], listed: false, notice: "" }),
  redeemSkill: async () => ({ ok: false, notice: "", dirName: "", displayName: "" }),
  ...SKILL_API_STUBS,
  installMarketSkill: async () => {
    throw new Error("不该装技能");
  },
  uninstallMarketSkill: async () => {
    throw new Error("不该卸技能");
  },
  listPlugins: async () => ({ entries: [], listed: true }),
  togglePlugin: async () => {
    throw new Error("不该停用插件");
  },
  uninstallPlugin: async () => {
    throw new Error("不该卸插件");
  },
  readPluginSource: async () => {
    throw new Error("不该读插件源码");
  },
  // 允许插件运行（2026-11-26）：自动保存这条路与插件授权无关，真被调到就是越界。
  approvePluginConsent: async () => {
    throw new Error("不该允许插件运行");
  },
  pluginConsentDiff: async () => {
    throw new Error("不该看插件改动");
  },
  // 设定落盘两枚（2026-10-09 扫描总单 P0-7）：自动保存这条路不碰书里的设定文件，
  // 给的是「越权即抛」的假身——静默返回空表会让误用变得看不见。
  readBookData: async () => {
    throw new Error("不该读书里的设定文件");
  },
  writeBookData: async () => {
    throw new Error("不该写书里的设定文件");
  },
  // 只重算一篇（2026-10-10 P1-4 后半）与回收站三条、更新检查（同日）：satisfies RendererApi
  // 要求它们在场，但这些用例一条都不消费——空实现回合法形状，真被调到也不至于污染用例。
  refreshDoc: async () => ({ ok: true, doc: null }),
  trashDoc: async () => ({ ok: true, trashName: "fixture" }),
  listTrash: async () => ({ ok: true, entries: [] }),
  restoreTrash: async () => ({ ok: true, relPath: "chapters/fixture.md" }),
  purgeTrash: async () => ({ ok: true }),
  createBookBackup: async () => ({ ok: true, name: null, fileCount: 0 }),
  listBookBackups: async () => ({ ok: true, entries: [] }),
  restoreBookBackup: async () => ({ ok: true, destName: "恢复目录" }),
  exportBookArchive: async () => ({ ok: false, reason: "no-book", message: "测试" }),
  restoreBookArchive: async () => ({ ok: false, reason: "no-book", message: "测试" }),
  updateCheck: async () => ({ status: "disabled", version: "", latestVersion: null, note: "" }),
  updateInstall: async () => ({ status: "disabled", version: "", latestVersion: null, note: "" }),
  importTxtPreview: async () => {
    throw new Error("不该做 TXT 导入预览");
  },
  materialsSearch: async () => {
    throw new Error("这条用例不该调素材库联网搜索");
  },
  materialsFetch: async () => {
    throw new Error("这条用例不该调素材库取全文");
  },
  importTxtCommit: async () => {
    throw new Error("不该提交 TXT 导入");
  },
  replaceAllInBook: async () => {
    throw new Error("不该在这条用例里做全书替换");
  },
  // WebDAV 远程备份（2026-10-15）：这条路上一个都不该被调到——谁真要用它在用例里显式铺好 mock。
  webdavConfigGet: async () => {
    throw new Error("不该读 WebDAV 配置");
  },
  webdavConfigSave: async () => {
    throw new Error("不该存 WebDAV 配置");
  },
  webdavVerify: async () => {
    throw new Error("不该验活 WebDAV");
  },
  webdavPush: async () => {
    throw new Error("不该推 WebDAV 远程备份");
  },
  webdavList: async () => {
    throw new Error("不该列 WebDAV 远程备份");
  },
  webdavPull: async () => {
    throw new Error("不该拉 WebDAV 远程备份");
  },
  // 多稿两枚（P0-②）：这几份夹具测的是书，选稿丢稿一个都不该被调到——越界当场喊出来。
  pickDraft: async () => {
    throw new Error("不该在这条用例里选稿");
  },
  discardDrafts: async () => {
    throw new Error("不该在这条用例里丢稿");
  },
  // 删除作品（2026-11-24）：这条用例不真删书；谁调了当场喊出来。
  trashBook: async () => {
    throw new Error("不该在这条用例里删除作品");
  },
  // 读另一本书的设定（2026-11-24）：这条用例不碰跨书导入；谁调了当场喊出来。
  biblePeek: async () => {
    throw new Error("不该在这条用例里读别的书的设定");
  },
  ...unusedApiStub,
  ...providerQuotaApiStub
} satisfies RendererApi;

beforeEach(() => {
  setActivePinia(createPinia());
  prefs.clear();
  vi.stubGlobal("window", {
    mochen: api,
    localStorage: {
      getItem: (key: string) => prefs.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        prefs.set(key, value);
      },
      removeItem: (key: string): void => {
        prefs.delete(key);
      }
    }
  });
  vi.useFakeTimers();
  writeDoc.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openedBook() {
  const store = useBookStore();
  await store.openBook("/book");
  await store.openDocTab("chapters/01-a.md");
  return store;
}

describe("scheduleAutoSave × 设置档", () => {
  it("没设置过 = 原行为：停手 2000ms 自动存（静默窗内重置）", async () => {
    const store = await openedBook();
    store.onEdit("第一笔\n");
    await vi.advanceTimersByTimeAsync(1999);
    expect(writeDoc).not.toHaveBeenCalled();
    store.onEdit("第二笔\n");
    await vi.advanceTimersByTimeAsync(1999);
    expect(writeDoc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(writeDoc).toHaveBeenCalledTimes(1);
    expect(writeDoc.mock.calls[0]?.[0]).toBe("chapters/01-a.md");
  });

  it("档位 0 = 关：onEdit 不排程，时间再长也不落盘（只剩手动保存）", async () => {
    prefs.set(AUTOSAVE_PREFERENCE_KEY, "0");
    const store = await openedBook();
    store.onEdit("写了\n");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(writeDoc).not.toHaveBeenCalled();
  });

  it("档位 5000：2000ms 时不存，5000ms 才存", async () => {
    prefs.set(AUTOSAVE_PREFERENCE_KEY, "5000");
    const store = await openedBook();
    store.onEdit("慢一点\n");
    await vi.advanceTimersByTimeAsync(2000);
    expect(writeDoc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(writeDoc).toHaveBeenCalledTimes(1);
  });

  it("改档即时生效：下一次键入按新档排程（已在路上的那一次照旧）", async () => {
    const store = await openedBook();
    store.onEdit("先按默认\n");
    prefs.set(AUTOSAVE_PREFERENCE_KEY, "0");
    store.onEdit("再改一笔，此时已是关\n");
    await vi.advanceTimersByTimeAsync(60_000);
    // 第一笔的排程在第二笔 onEdit 时被重置，重置后读到 0 ，两次都不落盘。
    expect(writeDoc).not.toHaveBeenCalled();
  });
});

/**
 * P2-14（2026-10-10 扫描总单）：切标签那一瞬的「按新路径写旧内容」窗口。
 * `openDocTab` 先换 `activeDocTab` 再 await 读盘，而挂起的自动保存窗原先**不在这次切换里取消**——
 * 到点那次发的是「B 的路径 × A 的正文 × A 的指纹」。写盘侧的期望指纹闸只在两篇内容不同时兜得住；
 * 新建章节的默认模板恰好相同，那种场合闸会放行，A 的字就真写进了 B 那一格。
 * 修法取第一种形状：**切标签先 `cancelAutoSave()`**（闸的真身在 cancelAutoSave，这里只接线），
 * 没落盘的字由 stashActive 留在暂存副本里，等切回来编辑、手动保存或退出兜底落盘。
 */
describe("切标签取消挂起的自动保存（P2-14）", () => {
  it("A 脏 + 静默窗挂着、B 读盘在途：窗到点时一个字都不许发出去", async () => {
    const store = await openedBook();
    store.onEdit("A 篇没落盘的字\n");
    await vi.advanceTimersByTimeAsync(1000);

    // 把 B 的读盘吊住，让 2000ms 静默窗正好落在「指针已是 B、正文还是 A」的危险窗里。
    let releaseRead: ((doc: DocContent) => void) | undefined;
    api.readDoc.mockImplementationOnce(
      () =>
        new Promise<DocContent>((resolve) => {
          releaseRead = resolve;
        })
    );
    const switching = store.openDocTab("chapters/02-b.md");
    await vi.advanceTimersByTimeAsync(1000);

    // 钉死的失败形状：要么根本没发，要么发的仍是 A 的路径与 A 的正文——
    // 绝不能按 B 的路径写 A 的正文。修法选了取消，所以这里断言一次都没发。
    expect(writeDoc).not.toHaveBeenCalled();

    releaseRead?.({
      relPath: "chapters/02-b.md",
      content: "B 篇正文\n",
      fingerprint: "fp-b"
    });
    await switching;
    expect(store.draft).toBe("B 篇正文\n");
    // 取消不许丢字：A 的未保存内容还在暂存副本里，且仍标脏。
    const stashedA = store.draftsByPath["chapters/01-a.md"];
    expect(stashedA?.draft).toBe("A 篇没落盘的字\n");
    expect(stashedA?.dirty).toBe(true);
    // 也不会有一发「迟到复活」的保存：那次排程整体作废了。
    await vi.advanceTimersByTimeAsync(60_000);
    expect(writeDoc).not.toHaveBeenCalled();
  });

  it("切到有暂存副本的标签（零延迟、不等读盘）：同样取消 A 排的那一窗", async () => {
    const store = await openedBook();
    await store.openDocTab("chapters/02-b.md");
    store.onEdit("B 篇的字\n");
    // 切回 A：走暂存通路，没有任何 await——旧写法里 B 那一窗照样挂在那儿，
    // 到点会拿着「此刻的 activeDocTab=A」去发保存，存的是 A 的干净稿、动作却纯属幽灵。
    await store.openDocTab("chapters/01-a.md");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(writeDoc).not.toHaveBeenCalled();
    // B 的字没丢：还在暂存副本里等下一次编辑/手动/退出兜底。
    expect(store.draftsByPath["chapters/02-b.md"]?.draft).toBe("B 篇的字\n");
    expect(store.draftsByPath["chapters/02-b.md"]?.dirty).toBe(true);
  });
});

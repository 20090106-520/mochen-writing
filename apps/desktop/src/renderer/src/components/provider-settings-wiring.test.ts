/**
 * 模型设置那条通路上的错误文案契约：剥壳判定**不许住在组件里，也不许有第二份**。
 * 本仓 verify 用裸 tsc（没有 vue-tsc），`tsconfig.web.json` 只收 `.ts`/`.d.ts`，
 * `vue-shim.d.ts` 把 `*.vue` 声明成 any ⇒ `.vue` 零类型检查、零运行时覆盖，
 * 所以只能钉成读源码断言（同律先例：proposal-card-wiring.test.ts）。
 * #104 之后这条通路多了第三个出口（模型名单的失败理由），三处 catch 合并进
 * useProviderStore 的一个 toReason——组件侧从「两处都过剥壳」变成「一处也不许过」，
 * 判据没变：中文理由的唯一真身永远只有一份实现。
 */
import { describe, expect, it } from "vitest";
import { scriptSource, templateSource, vueSource } from "../utils/vue-source-reader";

const dialog = "components/ProviderSettings.vue";
const store = "stores/useProviderStore.ts";

describe("ProviderSettings · 错误只经 presentableProviderError 一层", () => {
  it("剥壳的唯一真身在 store：组件里零次，store 里恰好一处调用", () => {
    expect(scriptSource(dialog)).not.toContain("presentableProviderError");
    const owned = vueSource(store);
    expect(owned).toContain('from "../utils/provider-error"');
    expect(owned.match(/presentableProviderError\(/g)?.length).toBe(1);
  });

  it("IPC 前缀、英文括注这类判据不许在别处再造一份", () => {
    expect(scriptSource(dialog)).not.toContain("Error invoking remote method");
    expect(vueSource(store)).not.toContain("Error invoking remote method");
  });

  it("错误那一行仍由模板渲染，只是值从 store 来：不在模板里拼句子", () => {
    const markup = templateSource(dialog);
    expect(markup).toContain("{{ provider.error }}");
    expect(markup).not.toContain("provider:get");
  });
});

describe("ProviderSettings · 卡片面板的每一步都有真身（铁律：报不出函数名的控件不进 UI）", () => {
  it("「添加模型」与 ⋯ 菜单的编辑/删除各调一个真身，启停开关调 enableProfile", () => {
    const markup = templateSource(dialog);
    const script = scriptSource(dialog);
    // 添加入口按钮真挂着 openAdd；空态文案指路同一个入口，不是死胡同。
    expect(markup).toContain('@click="openAdd"');
    expect(markup).toContain("添加模型");
    // ⋯ 菜单两项：编辑连接（openEdit）与删除模型（askRemoveProfile）。
    expect(markup).toContain('@click="openEdit(profile)"');
    expect(markup).toContain('@click="askRemoveProfile(profile)"');
    // 改钉（2026-12-03）：删除不再是「一点就没」。菜单只记下待删对象（pendingDelete），
    // 真正落盘在确认条的 confirmDelete 里；「先摆后果、再给两步」是本条要保的行为。
    expect(script).toContain('pendingDelete.value = { kind: "profile"');
    expect(script).toContain("await provider.removeProfile(pending.id)");
    // 开关是 input checkbox 语义，change 上真有启停调用（互斥在主进程）。
    expect(markup).toMatch(/:checked="profile\.enabled"[\s\S]*?@change="toggle\(profile\)"/);
    expect(script).toContain("provider.enableProfile(profile.id, !profile.enabled)");
  });

  it("删连接同样两步：垃圾桶只记待删，确认条里才调 removeConnection", () => {
    const markup = templateSource(dialog);
    const script = scriptSource(dialog);
    expect(markup).toContain('@click="askRemoveConnection(group.connection)"');
    expect(markup).toContain('<div v-if="pendingDeleteIn(group)"');
    expect(script).toContain("await provider.removeConnection(pending.id)");
    // 两条出路都得在：取消只收确认条，不碰 provider。
    expect(markup).toContain("pendingDelete = null");
    expect(markup).toContain("确认删除");
  });

  it("对话框只有一条活路：v-if 挂在 dialogMode 上，close/saved 都收回 null", () => {
    const markup = templateSource(dialog);
    expect(markup).toContain("<ModelProfileDialog");
    expect(markup).toMatch(/v-if="dialogMode !== null"[\s\S]*?@close="dialogMode = null"/);
    expect(markup).toMatch(/@saved="dialogMode = null"/);
  });

  it("面板不自己拉名单、不碰 provider:list-models（名单归输入卡的浮层与对话框）", () => {
    const markup = templateSource(dialog);
    expect(markup).not.toContain("loadModels");
    expect(markup).not.toContain("provider:list-models");
  });

  /**
   * 改钉（2026-10-25）：判据从 `modelKindOf` 收成 `modalityLabelOf`。
   *
   * 原来这里手写了一遍「kind → 图像/视频」的映射，而对话下拉那份也手写了一遍——
   * 同一份判据两处字面量，迟早走偏（改一处忘了另一处）。
   * 现在两边都引 utils/model-picker 的同一份，**判据只有一份**（铁律 6）。
   * 这条断言防的仍然是同一件事：设置页不自带第二套按名猜。
   */
  it("模态标记复用对话下拉那一份 modalityLabelOf：设置页不自带第二套按名猜", () => {
    const markup = templateSource(dialog);
    const script = scriptSource(dialog);
    // 判定只有一份：从 utils/model-picker 取，不在组件里另写关键词表。
    expect(script).toContain('from "../utils/model-picker"');
    expect(script).toContain("modalityLabelOf");
    expect(script).not.toContain("NAMED_IMAGE_FAMILIES");
    // 反向钉：组件里不许再留一份 kind → 字面量的映射（那正是两份判据的形状）。
    expect(script).not.toMatch(/kind\s*===\s*["']image["']/);
    expect(script).not.toMatch(/kind\s*===\s*["']video["']/);
    // 标记只渲染、不隐藏行：模型行仍是 v-for 铺全部 profile。
    expect(markup).toContain('v-for="profile in group.profiles"');
    expect(markup).toContain('class="provider-profile-tag"');
    expect(markup).toContain("modalityLabelOf(profile.model)");
    expect(markup).toContain("不能用来对话");
    // 按 kind 过滤掉图像/视频模型就是「隐藏」，本仓禁止。
    expect(markup).not.toMatch(/group\.profiles\.filter/);
  });
});

describe("ProviderSettings · 打开面板只体检「正在用的那条」", () => {
  /**
   * 改钉（2026-12-04）：原来 onMounted 里 `void refresh()` 之后立刻 `for ... view.connections`
   * 逐条 verifyConnection——两个毛病：
   * 1. refresh 是异步的，遍历时拿到的还是上一份视图（首次打开时是空的）⇒ 体检要么一条没发、
   *    要么发的是旧的那批，用户看到的「正在检查」并非当下配置；
   * 2. 连接多时一开面板就连发 N 个请求，像扫号，也拖慢设置页首屏。
   * 判据：先 await refresh，再只对启用中的 profile 发一次体检；其余卡片上的体检按钮不受影响。
   */
  it("先等 refresh 落地，再按启用中的 profile 只发一次体检", () => {
    const script = scriptSource(dialog);
    expect(script).toContain("await provider.refresh()");
    expect(script).toContain("provider.view?.profiles.find((profile) => profile.enabled)");
    expect(script).toContain("void provider.verifyConnection(active.connectionId)");
    // 反向钉：不许再回到「遍历所有连接逐个体检」的形状。
    expect(script).not.toMatch(/for \(const connection of provider\.view/);
    // 手动体检入口还在：卡片上的按钮仍逐条可点。
    expect(templateSource(dialog)).toContain('@click="check(group.connection.id)"');
  });
});

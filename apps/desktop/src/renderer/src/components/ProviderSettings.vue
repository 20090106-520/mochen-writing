<!-- 模型面板（设置中心「模型配置」分类的内容区）：按**连接**分组的卡片列表（2026-10-06 批次 5-⑤）。
     地址与密钥不再是全局一份：每家供应商一条连接，连接下面挂它能用的模型。
     卡片上常显「地址 / 有没有密钥 / 现在连不连得上」——此前这三样界面上一个都看不到，
     用户存完只能猜配没配好。密钥设置的唯一入口是对话框（spec §8）：明文只进主进程。 -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  OLLAMA_BASE_URL,
  type ProviderConnectionView,
  type ProviderProfileView
} from "@mochen/contracts";
import AppIcon from "./AppIcon.vue";
import ModelProfileDialog from "./ModelProfileDialog.vue";
import { modalityLabelOf } from "../utils/model-picker";
import { useProviderStore } from "../stores/useProviderStore";

const provider = useProviderStore();

/** null = 对话框没开；"add" = 新建；连接 id = 改那一条连接。 */
const dialogMode = ref<null | "add" | string>(null);
const editingModel = ref("");
/** ⋯ 菜单开在哪张模型卡上（null = 全关）。点卡片外自动收起。 */
const menuFor = ref<string | null>(null);

/**
 * 破坏性操作的二次确认（2026-12-03）。
 * 病灶：删连接（连带清掉密钥与其下所有模型）、删模型原先都是一点就执行，
 * 而「删除作品」有确认条——同一屏里两种安全等级。判据：先摆后果，再给「取消 / 确认」两步。
 */
interface PendingDelete {
  kind: "connection" | "profile";
  id: string;
  label: string;
}
const pendingDelete = ref<PendingDelete | null>(null);
const deleting = ref(false);
const pendingTitle = computed(() => {
  const pending = pendingDelete.value;
  if (pending === null) return "";
  return pending.kind === "connection"
    ? `删除连接「${pending.label}」？`
    : `删除模型「${pending.label}」？`;
});
const pendingNote = computed(() =>
  pendingDelete.value?.kind === "connection"
    ? "地址、密钥与它名下的模型会一起消失；密钥不保留，重加要重新填。"
    : "只从名单里移除，随时可以在原来的连接下重新加回来。"
);

interface ConnectionGroup {
  connection: ProviderConnectionView;
  profiles: ProviderProfileView[];
}

const groups = computed<ConnectionGroup[]>(() =>
  (provider.view?.connections ?? []).map((connection) => ({
    connection,
    profiles: (provider.view?.profiles ?? []).filter((p) => p.connectionId === connection.id)
  }))
);

/**
 * 「后台杂活模型」的可选项（2026-11-20）：每条档案都列出来，
 * 标签带上连接名——两家供应商都叫同一个模型名时，只看模型名会分不清。
 */
const utilityOptions = computed(() =>
  (provider.view?.profiles ?? []).map((profile) => ({
    id: profile.id,
    label: `${provider.connectionOf(profile.connectionId)?.label ?? "未知连接"} · ${profile.model}`
  }))
);

function chooseUtility(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  // 空串 = 跟随主模型；主进程收 null 才会把这一格删掉。
  void provider.setUtility(value === "" ? null : value);
}

function openAdd(): void {
  editingModel.value = "";
  dialogMode.value = "add";
}

/** 编辑改的是**连接**（地址与密钥全部模型共用），模型本身只读展示。 */
function openEdit(profile: ProviderProfileView): void {
  menuFor.value = null;
  editingModel.value = profile.model;
  dialogMode.value = profile.connectionId;
}

function askRemoveProfile(profile: ProviderProfileView): void {
  menuFor.value = null;
  pendingDelete.value = { kind: "profile", id: profile.id, label: profile.model };
}

function askRemoveConnection(connection: ProviderConnectionView): void {
  menuFor.value = null;
  pendingDelete.value = { kind: "connection", id: connection.id, label: connection.label };
}

/** 这张连接卡里有没有待确认的删除（连接本身或它名下的某条模型）。 */
function pendingDeleteIn(group: ConnectionGroup): boolean {
  const pending = pendingDelete.value;
  if (pending === null) return false;
  if (pending.kind === "connection") return pending.id === group.connection.id;
  return group.profiles.some((profile) => profile.id === pending.id);
}

async function confirmDelete(): Promise<void> {
  const pending = pendingDelete.value;
  if (pending === null || deleting.value) return;
  deleting.value = true;
  try {
    if (pending.kind === "connection") await provider.removeConnection(pending.id);
    else await provider.removeProfile(pending.id);
  } finally {
    deleting.value = false;
    pendingDelete.value = null;
  }
}

function toggle(profile: ProviderProfileView): void {
  void provider.enableProfile(profile.id, !profile.enabled);
}

/** 体检：软校验，连不上也只是把状态摆出来，不拦着用户继续用。 */
function check(connectionId: string): void {
  void provider.verifyConnection(connectionId);
}

/** 本机端点单独标一眼：它与预置供应商不是一回事，混在一起会让人以为「本地也是一种供应商」。 */
function isLocalBase(baseURL: string): boolean {
  return baseURL === OLLAMA_BASE_URL;
}

function onDocClick(event: MouseEvent): void {
  if (menuFor.value === null) return;
  const target = event.target;
  if (target instanceof Element && target.closest(".provider-profile-card")) return;
  menuFor.value = null;
}

onMounted(async () => {
  document.addEventListener("click", onDocClick);
  // 先等视图回来再决定体检谁：原来「refresh() 之后立刻遍历 view」遍历的是上一份视图，
  // refresh 还没落地时它可能一条连接都没有——于是打开面板时体检要么没发、要么发旧的那批。
  await provider.refresh();
  // 只体检启用中那条连接（2026-12-04）：打开设置就按连接数发一串体检请求，连接多时像扫号，
  // 而且用户此刻真正关心的只有「现在用的这条能不能用」；其余卡片上的体检按钮照旧可点。
  const active = provider.view?.profiles.find((profile) => profile.enabled);
  if (active !== undefined) void provider.verifyConnection(active.connectionId);
});
onUnmounted(() => {
  document.removeEventListener("click", onDocClick);
});
</script>

<template>
  <section class="settings-group provider-panel">
    <div class="provider-panel-head">
      <div>
        <h2 class="settings-group-title provider-panel-title">模型</h2>
        <p class="provider-panel-note">多家供应商可以并存，各用各的地址与密钥，随时切。</p>
      </div>
      <button class="dialog-primary-button provider-add-button" type="button" @click="openAdd">
        <AppIcon name="plus" :size="15" />
        添加模型
      </button>
    </div>

    <p v-if="provider.error" class="provider-error">{{ provider.error }}</p>

    <!-- 后台杂活模型（2026-11-20）：写作轮永远用主模型，这里只改摘要 / 状态卡走哪条。 -->
    <div v-if="utilityOptions.length" class="provider-utility">
      <label class="provider-utility-label" for="provider-utility-select">后台杂活模型</label>
      <select
        id="provider-utility-select"
        class="provider-utility-select"
        :value="provider.view?.utilityProfileId ?? ''"
        @change="chooseUtility"
      >
        <option value="">跟随主模型</option>
        <option v-for="option in utilityOptions" :key="option.id" :value="option.id">
          {{ option.label }}
        </option>
      </select>
      <p class="provider-panel-note">
        用于章末摘要与全书状态卡，可以选更便宜或更快的模型；写作仍用主模型。
      </p>
    </div>

    <ul v-if="groups.length" class="provider-connection-list">
      <li v-for="group in groups" :key="group.connection.id" class="provider-connection-card">
        <header class="provider-connection-head">
          <div class="provider-connection-text">
            <strong>{{ group.connection.label }}</strong>
            <!-- 地址常显：此前界面上一个都看不到，用户无从判断自己配的是哪家。 -->
            <span class="provider-connection-url">{{ group.connection.baseURL }}</span>
            <span v-if="isLocalBase(group.connection.baseURL)" class="provider-connection-tag"
              >本机端点</span
            >
            <span
              class="provider-connection-key"
              :class="{ 'is-missing': !group.connection.hasKey }"
            >
              {{ group.connection.hasKey ? `密钥 ${group.connection.keyMask}` : "没有密钥" }}
            </span>
            <span
              v-if="group.connection.authHeader === 'api-key'"
              class="provider-connection-tag"
              title="小米 MiMo 那类端点只认 api-key 头"
            >
              api-key 头
            </span>
            <!-- 思考档的线格式同样常显（2026-10-09 批次 5-㊻）：Agnes 那类端点把最高档叫 xhigh，
                 发 high 上去整笔请求 400，而地址与密钥全对——不标出来用户只能靠撞报错反推。 -->
            <span
              v-if="group.connection.thinkingWire === 'xhigh'"
              class="provider-connection-tag"
              title="这条端点把「深度」叫 xhigh：发 reasoning_effort=high 会被它 400 拒收"
            >
              深度走 xhigh
            </span>
          </div>
          <div class="provider-connection-actions">
            <button
              class="dialog-secondary-button provider-check-button"
              type="button"
              :aria-label="`体检 ${group.connection.label} 的连接`"
              @click="check(group.connection.id)"
            >
              体检
            </button>
            <button
              class="icon-button"
              type="button"
              :aria-label="`删除 ${group.connection.label} 这条连接`"
              @click="askRemoveConnection(group.connection)"
            >
              <AppIcon name="trash" :size="16" />
            </button>
          </div>
        </header>

        <!-- 体检结果常显在卡片上：软校验三档，别压成一个「已配置 / 未配置」。

             2026-10-06：连不上一支的前缀「连不上：」去掉了。主进程给的 reason 现在**自己就是
             一句完整的话**，而且分了类（证书对不上域名 / 域名解析不出来 / 没人监听 / 路由不到）。
             再套一个「连不上：」会把它说反——实测那台机器上出现过
             「连不上：连上了那台机器但没人监听这个端口」，前后两句自相矛盾（ModelProfileDialog
             同一处一起改）。reason 原样出网，分类那句话就是唯一的真身（铁律 6）。 -->
        <p
          v-if="provider.verify[group.connection.id]"
          class="provider-verify"
          :class="`is-${provider.verify[group.connection.id].state}`"
        >
          <template v-if="provider.verify[group.connection.id].state === 'ok'">
            连得上，名单里有 {{ provider.verify[group.connection.id].modelCount }} 个模型。
          </template>
          <template v-else-if="provider.verify[group.connection.id].state === 'unreachable'">
            {{ provider.verify[group.connection.id].reason }}
          </template>
          <template v-else>{{ provider.verify[group.connection.id].reason }}</template>
        </p>

        <ul v-if="group.profiles.length" class="provider-profile-list">
          <li v-for="profile in group.profiles" :key="profile.id" class="provider-profile-card">
            <span class="provider-profile-icon" aria-hidden="true">
              <AppIcon name="model" :size="18" />
            </span>
            <div class="provider-profile-text">
              <strong :title="profile.model">{{ profile.model }}</strong>
            </div>
            <!-- 模态标记与对话下拉同一套按名猜（utils/model-picker 的 modalityLabelOf，
                 两处引同一份，判据只有一份）：图像/视频模型能加进名单，
                 但对话发请求打上去会 400，先在设置页就在这里说出来。 -->
            <span
              v-if="modalityLabelOf(profile.model)"
              class="provider-profile-tag"
              :title="`${profile.model} 像是${modalityLabelOf(profile.model)}生成模型，不能用来对话`"
            >
              {{ modalityLabelOf(profile.model) }}
            </span>
            <div class="provider-profile-actions">
              <button
                class="icon-button"
                type="button"
                :aria-label="`${profile.model} 的更多操作`"
                @click="menuFor = menuFor === profile.id ? null : profile.id"
              >
                <AppIcon name="ellipsis" :size="18" />
              </button>
              <!-- 开关 = 启用这条模型（互斥）：对话发请求用的就是启用中这条。 -->
              <label class="provider-switch" :aria-label="`启用 ${profile.model}`">
                <input type="checkbox" :checked="profile.enabled" @change="toggle(profile)" />
                <span class="provider-switch-slider" />
              </label>
            </div>
            <div v-if="menuFor === profile.id" class="provider-profile-menu" role="menu">
              <button type="button" role="menuitem" @click="openEdit(profile)">编辑连接</button>
              <button type="button" role="menuitem" @click="askRemoveProfile(profile)">
                删除模型
              </button>
            </div>
          </li>
        </ul>
        <p v-else class="provider-profile-empty">
          这条连接下还没有模型。点右上角「添加模型」，选回这家供应商加一个。
        </p>
        <!-- 二次确认条落在这张卡里（2026-12-03）：删连接与删模型都先说后果，再给两步。 -->
        <div v-if="pendingDeleteIn(group)" class="settings-item settings-confirm-row" role="alert">
          <span class="settings-item-text">
            <strong>{{ pendingTitle }}</strong>
            <small>{{ pendingNote }}</small>
          </span>
          <div class="settings-confirm-actions">
            <button
              class="dialog-secondary-button"
              type="button"
              :disabled="deleting"
              @click="pendingDelete = null"
            >
              取消
            </button>
            <button
              class="dialog-primary-button is-danger"
              type="button"
              :disabled="deleting"
              @click="confirmDelete"
            >
              {{ deleting ? "正在删除…" : "确认删除" }}
            </button>
          </div>
        </div>
      </li>
    </ul>
    <p v-else class="provider-profile-empty">
      还没有模型。点右上角「添加模型」，选一家供应商，填上密钥就能自动拉取名单。
    </p>

    <ModelProfileDialog
      v-if="dialogMode !== null"
      :mode="dialogMode === 'add' ? 'add' : 'edit'"
      :model="editingModel"
      :connection-id="dialogMode === 'add' ? undefined : dialogMode"
      @close="dialogMode = null"
      @saved="dialogMode = null"
    />
  </section>
</template>

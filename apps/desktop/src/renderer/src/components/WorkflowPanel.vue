<!-- 九阶段创作流程（2026-12-15）：立意 / 大纲 / 设定 / 人物 / 分章 / 初稿 / 审校 / 修订 / 定稿。
     每段有门禁清单，全勾上才放行到下一段；进度按书存 localStorage（utils/workflow-stages）。
     点「本阶段指引」可把阶段号、门禁与建议句填入输入框；不改正文、不调模型。 -->
<script setup lang="ts">
import { computed, ref, toRef, watch } from "vue";
import { useModalFocus } from "../composables/useModalFocus";
import AppIcon from "./AppIcon.vue";
import { useBookStore } from "../stores/useBookStore";
import {
  EMPTY_WORKFLOW_STATE,
  WORKFLOW_STAGES,
  advanceStage,
  clearedStageCount,
  isGateChecked,
  readWorkflow,
  retreatStage,
  selectStage,
  stageCleared,
  stageUnlocked,
  toggleGate,
  workflowPreferenceStorage,
  workflowStagePrompt,
  writeWorkflow,
  type WorkflowState
} from "../utils/workflow-stages";

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ close: []; apply: [text: string, title: string] }>();

const root = ref<HTMLElement>();
useModalFocus({
  root,
  close: () => emit("close"),
  isOpen: toRef(() => props.visible),
  initialFocus: "root"
});

const book = useBookStore();
const bookKey = computed(() => book.meta?.id ?? book.rootPath ?? "no-book");
const state = ref<WorkflowState>({ ...EMPTY_WORKFLOW_STATE, checks: {} });

const current = computed(() => WORKFLOW_STAGES[state.value.stage] ?? WORKFLOW_STAGES[0]!);
const currentCleared = computed(() => stageCleared(state.value, current.value));
const clearedCount = computed(() => clearedStageCount(state.value));
const isLast = computed(() => state.value.stage >= WORKFLOW_STAGES.length - 1);
const canAdvance = computed(() => currentCleared.value && !isLast.value);
const canRetreat = computed(() => state.value.stage > 0);
const checkedGates = computed(
  () =>
    current.value.gates.filter((_, gateIndex) =>
      isGateChecked(state.value, current.value.id, gateIndex)
    ).length
);

function persist(next: WorkflowState): void {
  state.value = next;
  writeWorkflow(workflowPreferenceStorage(), bookKey.value, next);
}

function unlock(stage: (typeof WORKFLOW_STAGES)[number], index: number): boolean {
  return stageUnlocked(state.value, index);
}

function pickStage(index: number): void {
  persist(selectStage(state.value, WORKFLOW_STAGES, index));
}

function checkGate(gateIndex: number, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  persist(toggleGate(state.value, WORKFLOW_STAGES, current.value.id, gateIndex, checked));
}

function goNext(): void {
  if (!canAdvance.value) return;
  persist(advanceStage(state.value));
}

function goBack(): void {
  if (!canRetreat.value) return;
  persist(retreatStage(state.value));
}

function applyPrompt(): void {
  emit(
    "apply",
    workflowStagePrompt(current.value, state.value.stage, state.value),
    `流程·${current.value.name}`
  );
  emit("close");
}

watch(
  () => [props.visible, bookKey.value],
  () => {
    if (props.visible) state.value = readWorkflow(workflowPreferenceStorage(), bookKey.value);
  },
  { immediate: true }
);
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="workflow-overlay assist-overlay" @mousedown.self="emit('close')">
      <section
        ref="root"
        class="workflow-panel assist-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-title"
        tabindex="-1"
      >
        <header class="workflow-header assist-head">
          <div class="assist-head-main">
            <span class="assist-glyph"><AppIcon name="map" :size="18" /></span>
            <div class="assist-titles">
              <h3 id="workflow-title">九阶段创作流程</h3>
              <p>
                门禁式推进：这一段全勾上，才放行下一段 · 已通过 {{ clearedCount }} /
                {{ WORKFLOW_STAGES.length }}
              </p>
            </div>
          </div>
          <div class="workflow-header-actions assist-head-actions">
            <button class="workflow-apply assist-primary" type="button" @click="applyPrompt">
              <AppIcon name="sparkles" :size="14" />
              <span>本阶段指引填入输入框</span>
            </button>
            <button
              class="workflow-close assist-close"
              type="button"
              aria-label="关闭创作流程"
              @click="emit('close')"
            >
              <AppIcon name="close" :size="16" />
            </button>
          </div>
        </header>

        <div class="workflow-body">
          <nav class="workflow-rail" aria-label="九个阶段">
            <span class="workflow-rail-title">创作阶段</span>
            <button
              v-for="(stage, index) in WORKFLOW_STAGES"
              :key="stage.id"
              class="workflow-step"
              :class="{
                'is-active': index === state.stage,
                'is-cleared': stageCleared(state, stage),
                'is-locked': !unlock(stage, index)
              }"
              type="button"
              :disabled="!unlock(stage, index)"
              :aria-current="index === state.stage ? 'step' : undefined"
              @click="pickStage(index)"
            >
              <span class="workflow-step-no">{{ index + 1 }}</span>
              <span class="workflow-step-name">{{ stage.name }}</span>
              <AppIcon
                v-if="stageCleared(state, stage)"
                class="workflow-step-mark"
                name="check"
                :size="13"
              />
            </button>
          </nav>

          <main class="workflow-main">
            <div class="workflow-stage-head">
              <span class="workflow-stage-index">
                第 {{ state.stage + 1 }} / {{ WORKFLOW_STAGES.length }} 阶段
              </span>
              <h4>{{ current.name }}</h4>
              <p>{{ current.summary }}</p>
            </div>

            <div class="workflow-gates-head">
              <span>门禁清单</span>
              <em>{{ checkedGates }} / {{ current.gates.length }} 已勾选</em>
            </div>
            <ul class="workflow-gates">
              <li
                v-for="(gate, gateIndex) in current.gates"
                :key="gate"
                class="workflow-gate"
                :class="{ 'is-checked': isGateChecked(state, current.id, gateIndex) }"
              >
                <label>
                  <input
                    type="checkbox"
                    :checked="isGateChecked(state, current.id, gateIndex)"
                    @change="checkGate(gateIndex, $event)"
                  />
                  <span>{{ gate }}</span>
                </label>
              </li>
            </ul>

            <div class="workflow-guidance">
              <span>这一段的建议问法</span>
              <p>{{ current.prompt }}</p>
            </div>

            <div class="workflow-actions">
              <button
                class="workflow-btn assist-ghost"
                type="button"
                :disabled="!canRetreat"
                @click="goBack"
              >
                <AppIcon name="arrow-left" :size="13" />
                <span>回退上一阶段</span>
              </button>
              <button
                class="workflow-btn assist-primary"
                type="button"
                :disabled="!canAdvance"
                @click="goNext"
              >
                <template v-if="isLast">
                  {{ currentCleared ? "已到最后一个阶段——可以定稿了" : "勾完门禁即可定稿" }}
                </template>
                <template v-else>
                  {{ currentCleared ? "通过门禁，进入下一阶段" : "门禁没勾完，暂不放行" }}
                </template>
              </button>
            </div>
          </main>
        </div>

        <footer class="workflow-footer assist-foot">
          <span>进度按书保存；勾选与回退都不会动你的稿子</span>
          <span>已通过 {{ clearedCount }} / {{ WORKFLOW_STAGES.length }} 段</span>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="./workflow-panel.css"></style>

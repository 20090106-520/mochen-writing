<!-- 全书关系体检（2026-11-26）：把所有人物卡的关系问题摆在一处，点条目直接跳回那张卡。 -->
<script setup lang="ts">
import { computed } from "vue";
import {
  RELATION_AUDIT_LABELS,
  relationAuditGroupsOf,
  type RelationAuditReport
} from "../utils/relation-audit";

const props = defineProps<{ report: RelationAuditReport }>();

const emit = defineEmits<{ select: [string] }>();

const groups = computed(() => relationAuditGroupsOf(props.report));
const issueCount = computed(() => props.report.issues.length);
</script>

<template>
  <section class="bible-relation-audit" aria-label="全书关系体检">
    <header class="bible-audit-head">
      <span class="bible-audit-title">全书关系体检</span>
      <span class="bible-audit-note">只看在场人物；归档的只作历史</span>
    </header>

    <div class="bible-audit-summary" aria-label="体检概览">
      <span
        ><strong>{{ report.characters }}</strong> 位人物</span
      >
      <span
        ><strong>{{ report.relationCount }}</strong> 条关系</span
      >
      <span :class="['bible-audit-tally', { 'is-warn': issueCount > 0 }]">
        <strong>{{ issueCount }}</strong> 处冲突
      </span>
      <span :class="['bible-audit-tally', { 'is-warn': report.isolated.length > 0 }]">
        <strong>{{ report.isolated.length }}</strong> 个孤立人物
      </span>
    </div>

    <p v-if="report.characters === 0" class="bible-audit-empty">
      这本书还没有人物卡。先建两张人物卡，再来检查关系。
    </p>

    <template v-else>
      <p v-if="issueCount === 0" class="bible-audit-good">
        没有发现关系冲突。同一段关系只写一边是这儿的约定，不必两边各补一条。
      </p>

      <ul v-else class="bible-audit-groups">
        <li v-for="group in groups" :key="group.ownerId" class="bible-audit-group">
          <button
            class="bible-audit-owner"
            type="button"
            :title="`去看「${group.ownerTitle}」`"
            :aria-label="`去看${group.ownerTitle}`"
            @click="emit('select', group.ownerId)"
          >
            <span>{{ group.ownerTitle }}</span>
            <span class="bible-audit-owner-count">{{ group.issues.length }} 处</span>
          </button>
          <ul class="bible-audit-issue-list">
            <li v-for="issue in group.issues" :key="issue.key" class="bible-audit-issue">
              <span :class="['bible-audit-kind', `is-${issue.kind}`]">
                {{ RELATION_AUDIT_LABELS[issue.kind] }}
              </span>
              <span class="bible-audit-issue-text">{{ issue.text }}</span>
            </li>
          </ul>
        </li>
      </ul>

      <section v-if="report.isolated.length > 0" class="bible-audit-isolated" aria-label="孤立人物">
        <h4>还没有关系的人</h4>
        <p>既没写关系，也没被别人的关系指向——正文里容易变成一张人名卡。</p>
        <div class="bible-audit-chips">
          <button
            v-for="entry in report.isolated"
            :key="entry.id"
            class="bible-audit-chip"
            type="button"
            :title="`去看「${entry.title}」`"
            @click="emit('select', entry.id)"
          >
            {{ entry.title }}
          </button>
        </div>
      </section>
      <p v-else class="bible-audit-isolated-none">每个人物都至少有一条关系。</p>
    </template>
  </section>
</template>

<style scoped src="./bible-relations.css"></style>

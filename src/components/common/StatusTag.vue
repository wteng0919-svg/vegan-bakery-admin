<script setup lang="ts">
import type { StatusMeta } from '@/utils/labels'

defineProps<{
  meta: StatusMeta
  /** 可选前缀，例如「支付」「制作」「履约」，避免三个状态混淆 */
  prefix?: string
}>()
</script>

<template>
  <span class="status-tag" :class="`tone-${meta.tone}`">
    <span class="status-tag__dot" aria-hidden="true"></span>
    <span class="status-tag__text">
      <template v-if="prefix">{{ prefix }} · </template>{{ meta.label }}
    </span>
  </span>
</template>

<style scoped>
.status-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--tone-line);
  background: var(--tone-bg);
  color: var(--tone-ink);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}

.status-tag__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
  opacity: 0.85;
}

.status-tag__text {
  display: inline-block;
}
</style>

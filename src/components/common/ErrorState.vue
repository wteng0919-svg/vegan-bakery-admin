<script setup lang="ts">
import { RefreshRight, WarningFilled } from '@element-plus/icons-vue'

withDefaults(
  defineProps<{
    message: string
    title?: string
    retryLabel?: string
  }>(),
  {
    title: '加载失败',
    retryLabel: '重新加载',
  },
)

defineEmits<{
  retry: []
}>()
</script>

<template>
  <div class="error-state" role="alert">
    <div class="error-state__icon" aria-hidden="true">
      <el-icon :size="20"><WarningFilled /></el-icon>
    </div>
    <div class="error-state__text">
      <p class="error-state__title">{{ title }}</p>
      <p class="error-state__message">{{ message }}</p>
    </div>
    <el-button class="error-state__action" :icon="RefreshRight" @click="$emit('retry')">
      {{ retryLabel }}
    </el-button>
  </div>
</template>

<style scoped>
.error-state {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 18px;
  border-radius: var(--radius-md);
  border: 1px solid var(--danger-line);
  background: var(--danger-bg);
  color: var(--danger-ink);
}

.error-state__icon {
  flex: none;
  margin-top: 1px;
  display: inline-flex;
}

.error-state__text {
  flex: 1;
  min-width: 0;
}

.error-state__title {
  font-size: 14px;
  font-weight: 600;
}

.error-state__message {
  margin-top: 2px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.error-state__action {
  flex: none;
}

@media (max-width: 560px) {
  .error-state {
    flex-wrap: wrap;
  }
  .error-state__action {
    margin-left: 32px;
  }
}
</style>

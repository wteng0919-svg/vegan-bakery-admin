<script setup lang="ts">
defineProps<{
  title: string
  description?: string
}>()
</script>

<template>
  <header class="page-header">
    <div class="page-header__text">
      <h1 class="page-header__title">{{ title }}</h1>
      <p v-if="description" class="page-header__desc">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="page-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<style scoped>
.page-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 20px;
  flex-wrap: wrap;
}

.page-header__text {
  min-width: 0;
  flex: 1 1 320px;
}

.page-header__title {
  font-size: 22px;
  font-weight: 650;
  line-height: 1.35;
  letter-spacing: 0.01em;
  color: var(--text);
}

.page-header__desc {
  margin-top: 4px;
  max-width: 72ch;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.page-header__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 640px) {
  .page-header__title {
    font-size: 19px;
  }
}
</style>

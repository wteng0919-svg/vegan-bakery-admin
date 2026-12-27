<script setup lang="ts">
import { computed } from 'vue'
import type { OrderEvent } from '@/types'
import { describeOrderEvent } from '@/utils/orderEvents'
import type { StatusTone } from '@/utils/labels'

const props = defineProps<{
  events: OrderEvent[]
}>()

const items = computed(() =>
  props.events.map((event) => ({
    id: event.id,
    raw: event,
    display: describeOrderEvent(event),
  })),
)

function timelineType(tone: StatusTone): 'primary' | 'success' | 'warning' | 'danger' | 'info' {
  if (tone === 'accent') return 'primary'
  if (tone === 'success') return 'success'
  if (tone === 'warn') return 'warning'
  if (tone === 'danger') return 'danger'
  return 'info'
}
</script>

<template>
  <div v-if="items.length === 0" class="events-empty">暂无订单事件记录。</div>
  <el-timeline v-else class="event-timeline">
    <el-timeline-item
      v-for="item in items"
      :key="item.id"
      :timestamp="item.display.timestamp"
      :type="timelineType(item.display.tone)"
      placement="top"
      :hollow="false"
    >
      <div class="event-card" :class="`tone-${item.display.tone}`">
        <div class="event-card__head">
          <span class="event-card__label">{{ item.display.label }}</span>
          <span class="event-card__actor">{{ item.display.actor }}</span>
        </div>
        <p v-for="(detail, index) in item.display.details" :key="index" class="event-card__detail">
          {{ detail }}
        </p>
      </div>
    </el-timeline-item>
  </el-timeline>
</template>

<style scoped>
.events-empty {
  padding: 8px 0 6px;
  color: var(--text-soft);
  font-size: 13px;
}

.event-timeline {
  padding-left: 2px;
  margin-top: 4px;
}

.event-timeline :deep(.el-timeline-item__timestamp) {
  font-size: 12px;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
  padding-bottom: 5px;
  line-height: 1.5;
}

.event-timeline :deep(.el-timeline-item__tail) {
  border-left-color: var(--line);
}

.event-timeline :deep(.el-timeline-item) {
  padding-bottom: 16px;
}

.event-timeline :deep(.el-timeline-item:last-child) {
  padding-bottom: 0;
}

.event-card {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--tone-bg);
  border: 1px solid var(--tone-line);
}

.event-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
}

.event-card__label {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--tone-ink);
}

.event-card__actor {
  font-size: 12px;
  color: var(--text-soft);
}

.event-card__detail {
  margin-top: 4px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}
</style>

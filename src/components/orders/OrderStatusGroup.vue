<script setup lang="ts">
import { computed } from 'vue'
import type { AdminOrder } from '@/types'
import StatusTag from '@/components/common/StatusTag.vue'
import {
  getFulfillmentStatusMeta,
  getPaymentMeta,
  getProductionMeta,
} from '@/utils/labels'

const props = defineProps<{
  order: Pick<AdminOrder, 'paymentStatus' | 'productionStatus' | 'fulfillmentStatus'>
}>()

const paymentMeta = computed(() => getPaymentMeta(String(props.order.paymentStatus)))
const productionMeta = computed(() => getProductionMeta(String(props.order.productionStatus)))
const fulfillmentMeta = computed(() =>
  getFulfillmentStatusMeta(String(props.order.fulfillmentStatus)),
)
</script>

<template>
  <div class="status-group" aria-label="订单状态：支付、制作、履约分别独立显示">
    <span class="status-group__item">
      <span class="status-group__key">支付</span>
      <StatusTag :meta="paymentMeta" />
    </span>
    <span class="status-group__item">
      <span class="status-group__key">制作</span>
      <StatusTag :meta="productionMeta" />
    </span>
    <span class="status-group__item">
      <span class="status-group__key">履约</span>
      <StatusTag :meta="fulfillmentMeta" />
    </span>
  </div>
</template>

<style scoped>
.status-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.status-group__item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.status-group__key {
  font-size: 12px;
  color: var(--text-soft);
}
</style>

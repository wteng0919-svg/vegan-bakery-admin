<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, Clock, Location, User } from '@element-plus/icons-vue'
import type { AdminOrder } from '@/types'
import CopyButton from '@/components/common/CopyButton.vue'
import OrderStatusGroup from '@/components/orders/OrderStatusGroup.vue'
import { formatDateKeyWithWeekday, formatDateTime } from '@/utils/date'
import {
  getChannelLabel,
  getFulfillmentLabel,
} from '@/utils/labels'
import { formatMoney } from '@/utils/money'
import {
  getNextStepLabel,
  getOrderPanelNote,
  isOrderActionable,
} from '@/utils/orderWorkflow'

const props = defineProps<{
  order: AdminOrder
}>()

const router = useRouter()

const detailTo = computed(() => ({
  name: 'order-detail',
  params: { orderNo: props.order.orderNo },
}))

const actionable = computed(() => isOrderActionable(props.order))

const schedule = computed(() => {
  const info = props.order.fulfillmentInfo
  const fulfillment = props.order.fulfillment
  const dateText = info.date
    ? formatDateKeyWithWeekday(info.date)
    : info.dateLabel || '日期待确认'
  const timeText = info.timeLabel && !info.timeLabel.includes('预计发货日') ? ` · ${info.timeLabel}` : ''

  if (fulfillment === 'pickup') {
    const store = info.storeName ? ` · ${info.storeName}` : ''
    return { label: '取货时间', text: `${dateText}${timeText}${store}` }
  }
  if (fulfillment === 'local_delivery') {
    const region = info.regionName ? ` · ${info.regionName}` : ''
    return { label: '配送时间', text: `${dateText}${timeText}${region}` }
  }
  if (fulfillment === 'express') {
    return { label: '预计发货', text: dateText }
  }
  return { label: '履约时间', text: `${dateText}${timeText}` }
})

const itemsSummary = computed(() => {
  const items = props.order.items
  if (!items.length) return '无商品行'
  const first = items[0]!
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0)
  if (items.length === 1) return `${first.productName} × ${first.quantity}`
  return `${first.productName} × ${first.quantity} 等 ${items.length} 种，共 ${totalQuantity} 件`
})

const amountLabel = computed(() => {
  if (props.order.paymentStatus === 'paid') return '顾客实付'
  return '顾客应付'
})

const amountTone = computed(() => {
  if (props.order.paymentStatus === 'paid') return 'is-paid'
  if (props.order.paymentStatus === 'unpaid') return 'is-unpaid'
  return 'is-neutral'
})

const nextStepText = computed(() => `下一步：${getNextStepLabel(props.order)}`)

const nextTone = computed(() => {
  if (actionable.value) return 'is-action'
  const status = props.order.paymentStatus
  if (status === 'unpaid') return 'is-wait'
  if (status === 'refunding') return 'is-danger'
  const note = getOrderPanelNote(props.order)
  if (note?.tone === 'success') return 'is-done'
  return 'is-neutral'
})

function onCardClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (target?.closest('a, button, input, textarea, select')) return
  void router.push(detailTo.value)
}
</script>

<template>
  <article
    class="order-card"
    :class="{ 'is-actionable': actionable }"
    @click="onCardClick"
  >
    <div class="order-card__main">
      <div class="order-card__top">
        <div class="order-card__identity">
          <RouterLink :to="detailTo" class="order-card__no mono">
            {{ order.orderNo }}
          </RouterLink>
          <CopyButton :text="order.orderNo" label="复制订单号" message="订单号已复制" />
          <span v-if="actionable" class="order-card__flag">
            <span class="order-card__flag-dot" aria-hidden="true" />
            待处理
          </span>
        </div>
        <OrderStatusGroup :order="order" />
      </div>

      <div class="order-card__meta">
        <div class="meta-item">
          <el-icon class="meta-item__icon" aria-hidden="true"><Clock /></el-icon>
          <span class="meta-item__label">下单</span>
          <span class="meta-item__value num">{{ formatDateTime(order.createdAt) }}</span>
        </div>
        <div class="meta-item">
          <el-icon class="meta-item__icon" aria-hidden="true"><User /></el-icon>
          <span class="meta-item__label">联系人</span>
          <span class="meta-item__value">
            <span class="contact-name">{{ order.contact.name || '—' }}</span>
            <a
              v-if="order.contact.phone"
              class="contact-phone num"
              :href="`tel:${order.contact.phone}`"
            >{{ order.contact.phone }}</a>
            <CopyButton
              v-if="order.contact.phone"
              :text="order.contact.phone"
              label="复制顾客手机号"
              message="手机号已复制"
            />
          </span>
        </div>
        <div class="meta-item">
          <el-icon class="meta-item__icon" aria-hidden="true"><Location /></el-icon>
          <span class="meta-item__label">{{ schedule.label }}</span>
          <span class="meta-item__value">{{ schedule.text }}</span>
        </div>
      </div>

      <div class="order-card__foot">
        <div class="order-card__tags">
          <span class="mini-chip">{{ getFulfillmentLabel(order.fulfillment) }}</span>
          <span class="mini-chip mini-chip--plain">{{ getChannelLabel(order.channel) }}</span>
          <span class="order-card__items">{{ itemsSummary }}</span>
        </div>
        <span class="order-card__next" :class="nextTone">{{ nextStepText }}</span>
      </div>
    </div>

    <div class="order-card__side">
      <div class="order-card__amount" :class="amountTone">
        <span class="order-card__amount-label">{{ amountLabel }}</span>
        <span class="order-card__amount-value num">{{ formatMoney(order.amounts.totalCents) }}</span>
      </div>
      <RouterLink
        :to="detailTo"
        class="order-card__link"
        :aria-label="`查看并处理订单 ${order.orderNo}`"
      >
        查看并处理
        <el-icon :size="14"><ArrowRight /></el-icon>
      </RouterLink>
    </div>
  </article>
</template>

<style scoped>
.order-card {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 16px;
  padding: 16px 18px 16px 20px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease,
    transform 0.15s ease;
  min-width: 0;
}

.order-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 14px;
  bottom: 14px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: transparent;
}

.order-card.is-actionable::before {
  background: var(--brand);
}

.order-card.is-actionable {
  background:
    linear-gradient(90deg, rgba(250, 243, 235, 0.9) 0%, rgba(255, 253, 249, 0) 34%),
    var(--surface);
}

.order-card:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-md);
}

.order-card__main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.order-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  flex-wrap: wrap;
}

.order-card__identity {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  min-width: 0;
}

.order-card__no {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--brand-dark);
  overflow-wrap: anywhere;
}

.order-card__no:hover {
  color: var(--brand);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.order-card__flag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff8ef;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.6;
}

.order-card__flag-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #f4d3ad;
}

.order-card__meta {
  display: grid;
  grid-template-columns: minmax(150px, auto) minmax(170px, auto) minmax(220px, 1fr);
  gap: 6px 20px;
  align-items: center;
}

.meta-item {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 5px;
  min-width: 0;
  font-size: 13px;
  line-height: 1.55;
}

.meta-item__icon {
  font-size: 14px;
  color: var(--text-faint);
  flex: none;
}

.meta-item__label {
  color: var(--text-soft);
  flex: none;
}

.meta-item__value {
  color: var(--text-regular);
  min-width: 0;
  overflow-wrap: anywhere;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 5px;
}

.contact-name {
  font-weight: 600;
  color: var(--text);
}

.contact-phone {
  color: var(--text-regular);
}

.contact-phone:hover {
  color: var(--brand);
  text-decoration: underline;
}

.order-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px 14px;
  flex-wrap: wrap;
  padding-top: 9px;
  border-top: 1px dashed var(--line-soft);
}

.order-card__tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.mini-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  color: var(--text-regular);
  font-size: 12px;
  line-height: 1.6;
  white-space: nowrap;
}

.mini-chip--plain {
  background: transparent;
  color: var(--text-soft);
}

.order-card__items {
  font-size: 12.5px;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

.order-card__next {
  display: inline-flex;
  align-items: center;
  font-size: 12.5px;
  font-weight: 600;
  padding: 2px 9px;
  border-radius: 6px;
  white-space: nowrap;
}

.order-card__next.is-action {
  color: var(--brand-dark);
  background: var(--brand-soft);
}

.order-card__next.is-wait {
  color: var(--warn-ink);
  background: var(--warn-bg);
}

.order-card__next.is-danger {
  color: var(--danger-ink);
  background: var(--danger-bg);
}

.order-card__next.is-done {
  color: var(--success-ink);
  background: var(--success-bg);
}

.order-card__next.is-neutral {
  color: var(--muted-ink);
  background: var(--muted-bg);
}

.order-card__side {
  flex: none;
  width: 150px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  padding-left: 16px;
  border-left: 1px solid var(--line-soft);
}

.order-card__amount {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.3;
}

.order-card__amount-label {
  font-size: 12px;
  color: var(--text-soft);
}

.order-card__amount-value {
  margin-top: 2px;
  font-size: 19px;
  font-weight: 700;
  color: var(--text);
  white-space: nowrap;
}

.order-card__amount.is-paid .order-card__amount-value {
  color: var(--success-ink);
}

.order-card__link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 13px;
  font-weight: 600;
  color: var(--brand);
  white-space: nowrap;
}

.order-card__link:hover {
  color: var(--brand-dark);
  gap: 5px;
}

@media (max-width: 1100px) {
  .order-card__meta {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .order-card__meta .meta-item:last-child {
    grid-column: 1 / -1;
  }
}

@media (max-width: 720px) {
  .order-card {
    flex-direction: column;
    gap: 12px;
    padding: 14px 14px 14px 16px;
  }
  .order-card__side {
    width: auto;
    flex-direction: row;
    align-items: center;
    padding-left: 0;
    padding-top: 10px;
    border-left: 0;
    border-top: 1px solid var(--line-soft);
  }
  .order-card__amount {
    flex-direction: row;
    align-items: baseline;
    gap: 6px;
  }
  .order-card__amount-value {
    margin-top: 0;
    font-size: 17px;
  }
  .order-card__meta {
    grid-template-columns: 1fr;
    gap: 4px;
  }
  .order-card__meta .meta-item:last-child {
    grid-column: auto;
  }
  .order-card__next {
    white-space: normal;
  }
}
</style>

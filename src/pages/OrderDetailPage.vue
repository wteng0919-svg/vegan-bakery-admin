<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowLeft, Refresh } from '@element-plus/icons-vue'
import type { AdminOrder, OrderLine, OrderTransitionPayload } from '@/types'
import CopyButton from '@/components/common/CopyButton.vue'
import ErrorState from '@/components/common/ErrorState.vue'
import OrderActionDialog from '@/components/orders/OrderActionDialog.vue'
import OrderActionPanel from '@/components/orders/OrderActionPanel.vue'
import OrderEventsTimeline from '@/components/orders/OrderEventsTimeline.vue'
import OrderStatusGroup from '@/components/orders/OrderStatusGroup.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'
import {
  fetchAdminOrder,
  processMockRefund,
  transitionAdminOrder,
} from '@/services/orderService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { productImageUrl } from '@/utils/assets'
import {
  formatDateKeyWithWeekday,
  formatDateTime,
  isPastIso,
} from '@/utils/date'
import {
  getCancelReasonLabel,
  getChannelLabel,
  getFulfillmentLabel,
} from '@/utils/labels'
import {
  formatDiscount,
  formatMoney,
  formatSignedMoney,
} from '@/utils/money'
import {
  getOrderActions,
  isOrderCancelled,
  type OrderAction,
  type OrderActionSubmitPayload,
} from '@/utils/orderWorkflow'

const props = defineProps<{
  orderNo: string
}>()

const router = useRouter()
const gate = createLatestGate()

const order = ref<AdminOrder | null>(null)
const loading = ref(false)
const errorMessage = ref('')
const notFound = ref(false)
const inlineError = ref('')
const conflictNotice = ref('')

const actionDialogVisible = ref(false)
const activeAction = ref<OrderAction | null>(null)
const submitting = ref(false)
const actionError = ref('')

const refundDialogVisible = ref(false)
const refundSubmitting = ref(false)
const refundError = ref('')

type LoadMode = 'reset' | 'refresh' | 'silent'

const actions = computed(() => (order.value ? getOrderActions(order.value) : []))
const primaryAction = computed(() => actions.value[0] ?? null)

const isUnpaid = computed(() => order.value?.paymentStatus === 'unpaid')
const isCancelled = computed(() => Boolean(order.value && isOrderCancelled(order.value)))
const reservationExpired = computed(
  () => Boolean(order.value && isPastIso(order.value.reservationExpiresAt)),
)
const hasTracking = computed(() =>
  Boolean(order.value?.trackingCompany || order.value?.trackingNo),
)

const scheduleDateTitle = computed(() =>
  order.value?.fulfillment === 'express' ? '预计发货日' : '预约日期',
)
const scheduleTimeTitle = computed(() =>
  order.value?.fulfillment === 'express' ? '发货说明' : '预约时段',
)
const scheduleDateText = computed(() => {
  const info = order.value?.fulfillmentInfo
  if (!info) return '—'
  if (info.date) return formatDateKeyWithWeekday(info.date)
  return info.dateLabel || '—'
})

const amountTitle = computed(() => {
  switch (order.value?.paymentStatus) {
    case 'paid':
      return '顾客实付'
    case 'unpaid':
      return '顾客应付'
    case 'refunding':
      return '订单金额（待退款）'
    case 'refunded':
      return '订单金额（已退款）'
    default:
      return '订单金额'
  }
})

const isDevEnv = import.meta.env.DEV
const showDevRefund = computed(
  () => isDevEnv && order.value?.paymentStatus === 'refunding',
)

/** 订单行图片：优先下单时 imageUrl 快照；旧订单回退 imageKey 演示插画 */
function orderLineImage(item: OrderLine): string | null {
  if (item.imageUrl) return item.imageUrl
  return productImageUrl(item.imageKey)
}

async function loadOrder(mode: LoadMode = 'reset'): Promise<void> {
  if (!props.orderNo) {
    notFound.value = true
    errorMessage.value = '缺少订单号'
    order.value = null
    return
  }
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    order.value = null
    errorMessage.value = ''
    notFound.value = false
    inlineError.value = ''
    conflictNotice.value = ''
  }
  try {
    const result = await fetchAdminOrder(props.orderNo, token.signal)
    if (!token.isLatest()) return
    order.value = result
    errorMessage.value = ''
    inlineError.value = ''
    notFound.value = false
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '订单加载失败，请稍后重试')
    if (isAdminApiError(error) && error.code === 'NOT_FOUND') {
      order.value = null
      notFound.value = true
      inlineError.value = ''
      errorMessage.value = message
    } else if (order.value) {
      // 已显示订单时刷新失败：保留当前内容并明确提示
      inlineError.value = message
    } else {
      errorMessage.value = message
      notFound.value = false
    }
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function manualRefresh(): void {
  conflictNotice.value = ''
  void loadOrder(order.value ? 'refresh' : 'reset')
}

function reloadAfterError(): void {
  void loadOrder('reset')
}

function goOrders(): void {
  void router.push({ name: 'orders' })
}

function openAction(action: OrderAction): void {
  if (submitting.value) return
  activeAction.value = action
  actionError.value = ''
  actionDialogVisible.value = true
}

/**
 * 弹窗完全关闭后再清空 activeAction / 错误，避免 Element Plus 关闭动画期间
 * 标题和按钮回退成“确认操作 / 确认”的占位文案。
 */
function handleActionDialogClosed(): void {
  activeAction.value = null
  actionError.value = ''
}

async function handleActionSubmit(payload: OrderActionSubmitPayload): Promise<void> {
  if (!order.value || submitting.value) return
  const currentOrderNo = order.value.orderNo
  const action = payload.action

  const body: OrderTransitionPayload = {
    field: action.field,
    to: action.to,
  }
  if (payload.note) body.note = payload.note
  if (action.requiresTracking) {
    body.trackingCompany = payload.trackingCompany ?? ''
    body.trackingNo = payload.trackingNo ?? ''
  }

  submitting.value = true
  actionError.value = ''
  try {
    // 不做乐观更新：等待后端返回更新后的完整 AdminOrder（含 events）
    const updated = await transitionAdminOrder(currentOrderNo, body)
    if (order.value?.orderNo !== currentOrderNo) return
    order.value = updated
    conflictNotice.value = ''
    actionDialogVisible.value = false
    ElMessage.success(action.successMessage)
  } catch (error) {
    if (isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '操作没有成功，请稍后重试')
    const isConflict =
      isAdminApiError(error) &&
      (error.status === 409 ||
        error.code === 'INVALID_TRANSITION' ||
        error.code === 'ORDER_CANCELLED')

    if (isConflict) {
      // 409：展示后端原因 -> 关闭确认框 -> 重新获取订单 -> 说明可能已被其他店员更新
      actionDialogVisible.value = false
      actionError.value = ''
      conflictNotice.value = `${message}。订单可能已被其他店员更新，已重新获取最新订单，请核对最新状态后再操作。`
      await loadOrder('silent')
    } else if (isAdminApiError(error) && error.code === 'NOT_FOUND') {
      actionDialogVisible.value = false
      await loadOrder('reset')
      if (!errorMessage.value) errorMessage.value = message
    } else {
      // 其余错误：保留弹窗与用户输入，展示可理解的后端 / 网络错误，不修改订单状态
      actionError.value = message
    }
  } finally {
    submitting.value = false
  }
}

function openRefundDialog(): void {
  if (!showDevRefund.value) return
  refundError.value = ''
  refundDialogVisible.value = true
}

function handleRefundBeforeClose(done: () => void): void {
  if (refundSubmitting.value) return
  done()
}

async function confirmMockRefund(): Promise<void> {
  if (!order.value || refundSubmitting.value || !showDevRefund.value) return
  const currentOrderNo = order.value.orderNo
  refundSubmitting.value = true
  refundError.value = ''
  try {
    const result = await processMockRefund(currentOrderNo)
    refundDialogVisible.value = false
    ElMessage.success(
      result.result === 'already_refunded'
        ? '该订单已完成模拟退款，无需重复处理'
        : '开发环境模拟退款完成',
    )
    await loadOrder('silent')
  } catch (error) {
    if (isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '模拟退款没有成功，请稍后重试')
    const isConflict =
      isAdminApiError(error) && (error.status === 409 || error.code === 'INVALID_TRANSITION')
    if (isConflict) {
      refundDialogVisible.value = false
      conflictNotice.value = `${message}。订单可能已被更新，已重新获取最新订单。`
    } else {
      refundError.value = message
    }
    await loadOrder('silent')
  } finally {
    refundSubmitting.value = false
  }
}

watch(
  () => props.orderNo,
  () => {
    actionDialogVisible.value = false
    actionError.value = ''
    submitting.value = false
    refundDialogVisible.value = false
    refundError.value = ''
    refundSubmitting.value = false
    void loadOrder('reset')
  },
  { immediate: true },
)

usePageRefresh(() => manualRefresh())

onBeforeUnmount(() => {
  gate.cancel()
})
</script>

<template>
  <div
    class="order-detail-page page-stack"
    :class="{ 'has-mobile-bar': Boolean(order && primaryAction) }"
  >
    <!-- 初次加载骨架 -->
    <template v-if="loading && !order && !notFound && !errorMessage">
      <div class="panel sk-block" aria-hidden="true">
        <el-skeleton animated :rows="3" />
      </div>
      <span class="sr-only" aria-live="polite">正在加载订单详情…</span>
      <div class="order-layout">
        <div class="order-main">
          <div v-for="index in 3" :key="index" class="panel sk-block" aria-hidden="true">
            <el-skeleton animated :rows="4" />
          </div>
        </div>
        <div class="panel sk-block" aria-hidden="true">
          <el-skeleton animated :rows="5" />
        </div>
      </div>
    </template>

    <!-- 订单不存在 -->
    <div v-else-if="notFound" class="panel state-panel">
      <el-empty :description="errorMessage || '没有找到这笔订单'">
        <div class="state-actions">
          <el-button type="primary" @click="goOrders">返回订单工作台</el-button>
          <el-button :icon="Refresh" @click="reloadAfterError">重试</el-button>
        </div>
      </el-empty>
    </div>

    <!-- 初始加载失败 -->
    <template v-else-if="errorMessage && !order">
      <div class="detail-topbar">
        <button type="button" class="back-link" @click="goOrders">
          <el-icon><ArrowLeft /></el-icon>
          返回订单列表
        </button>
      </div>
      <div class="panel error-panel">
        <ErrorState
          title="订单详情加载失败"
          :message="errorMessage"
          retry-label="重新加载订单"
          @retry="reloadAfterError"
        />
      </div>
    </template>

    <template v-else-if="order">
      <div class="detail-topbar">
        <button type="button" class="back-link" @click="goOrders">
          <el-icon><ArrowLeft /></el-icon>
          返回订单列表
        </button>
        <el-button
          size="small"
          :icon="Refresh"
          :loading="loading"
          @click="manualRefresh"
        >
          刷新订单
        </el-button>
      </div>

      <!-- 冲突 / 刷新失败提示（不自动消失） -->
      <el-alert
        v-if="conflictNotice"
        class="detail-alert"
        type="error"
        show-icon
        :title="conflictNotice"
        @close="conflictNotice = ''"
      />
      <ErrorState
        v-if="inlineError"
        title="刷新订单失败，当前显示的是上次获取的结果"
        :message="inlineError"
        retry-label="重试刷新"
        @retry="manualRefresh"
      />

      <!-- 订单总览 -->
      <section class="detail-hero panel" aria-label="订单总览">
        <div class="detail-hero__main">
          <p class="detail-hero__eyebrow">订单号</p>
          <div class="detail-hero__no-row">
            <h1 class="detail-hero__no mono">{{ order.orderNo }}</h1>
            <CopyButton :text="order.orderNo" label="复制订单号" message="订单号已复制" />
          </div>
          <p class="detail-hero__sub">
            <span>创建于 <span class="num">{{ formatDateTime(order.createdAt) }}</span></span>
            <span class="dot" aria-hidden="true">·</span>
            <span>{{ getChannelLabel(order.channel) }}</span>
            <span class="dot" aria-hidden="true">·</span>
            <span>{{ getFulfillmentLabel(order.fulfillment) }}</span>
          </p>
          <OrderStatusGroup :order="order" class="detail-hero__status" />
        </div>
        <div class="detail-hero__amount">
          <span class="detail-hero__amount-label">{{ amountTitle }}</span>
          <strong class="detail-hero__amount-value num">
            {{ formatMoney(order.amounts.totalCents) }}
          </strong>
        </div>
      </section>

      <div class="order-layout" :class="{ 'is-refreshing': loading }">
        <main class="order-main page-stack">
          <!-- 履约安排与联系人 -->
          <section class="panel" aria-label="履约安排与联系人">
            <div class="panel__header">
              <h2 class="panel__title">履约安排与联系人</h2>
              <span class="panel__subtitle">日期按 YYYY-MM-DD 与星期展示；时间为本地时区</span>
            </div>
            <div class="panel__body">
              <div class="info-columns">
                <div class="info-column">
                  <h3 class="subsection-title">预约与履约</h3>
                  <dl class="kv-list">
                    <div class="kv-row">
                      <dt>履约方式</dt>
                      <dd>
                        {{ getFulfillmentLabel(order.fulfillment) }}
                        <span class="sub-text">（{{ getChannelLabel(order.channel) }}）</span>
                      </dd>
                    </div>
                    <div class="kv-row">
                      <dt>{{ scheduleDateTitle }}</dt>
                      <dd class="kv-strong">{{ scheduleDateText }}</dd>
                    </div>
                    <div class="kv-row">
                      <dt>{{ scheduleTimeTitle }}</dt>
                      <dd>{{ order.fulfillmentInfo.timeLabel || '—' }}</dd>
                    </div>

                    <template v-if="order.fulfillment === 'pickup'">
                      <div v-if="order.fulfillmentInfo.storeName" class="kv-row">
                        <dt>取货门店</dt>
                        <dd>{{ order.fulfillmentInfo.storeName }}</dd>
                      </div>
                      <div v-if="order.fulfillmentInfo.storeAddress" class="kv-row">
                        <dt>门店地址</dt>
                        <dd>{{ order.fulfillmentInfo.storeAddress }}</dd>
                      </div>
                    </template>

                    <template v-else-if="order.fulfillment === 'local_delivery'">
                      <div v-if="order.fulfillmentInfo.regionName" class="kv-row">
                        <dt>配送片区</dt>
                        <dd>{{ order.fulfillmentInfo.regionName }}</dd>
                      </div>
                      <div v-if="order.fulfillmentInfo.addressText" class="kv-row">
                        <dt>配送地址</dt>
                        <dd>{{ order.fulfillmentInfo.addressText }}</dd>
                      </div>
                    </template>

                    <template v-else-if="order.fulfillment === 'express'">
                      <div v-if="order.fulfillmentInfo.addressText" class="kv-row">
                        <dt>收货地址</dt>
                        <dd>{{ order.fulfillmentInfo.addressText }}</dd>
                      </div>
                      <div v-if="order.fulfillmentInfo.shipNote" class="kv-row">
                        <dt>寄送说明</dt>
                        <dd>{{ order.fulfillmentInfo.shipNote }}</dd>
                      </div>
                      <div class="kv-row">
                        <dt>物流信息</dt>
                        <dd v-if="hasTracking" class="tracking-line">
                          <span>{{ order.trackingCompany || '未填写快递公司' }}</span>
                          <span class="dot" aria-hidden="true">·</span>
                          <span class="mono">{{ order.trackingNo || '未填写单号' }}</span>
                          <CopyButton
                            v-if="order.trackingNo"
                            :text="order.trackingNo"
                            label="复制快递单号"
                            message="快递单号已复制"
                          />
                        </dd>
                        <dd v-else class="sub-text">尚未发货，发货时需填写快递公司与快递单号</dd>
                      </div>
                      <div v-if="order.shippedAt" class="kv-row">
                        <dt>发货时间</dt>
                        <dd class="num">{{ formatDateTime(order.shippedAt) }}</dd>
                      </div>
                    </template>

                    <div v-if="order.completedAt" class="kv-row">
                      <dt>履约完成</dt>
                      <dd class="num">{{ formatDateTime(order.completedAt) }}</dd>
                    </div>
                  </dl>
                </div>

                <div class="info-column">
                  <h3 class="subsection-title">顾客与联系人</h3>
                  <dl class="kv-list">
                    <div class="kv-row">
                      <dt>联系人</dt>
                      <dd>{{ order.contact.name || '—' }}</dd>
                    </div>
                    <div class="kv-row">
                      <dt>手机号</dt>
                      <dd>
                        <template v-if="order.contact.phone">
                          <a class="link-phone num" :href="`tel:${order.contact.phone}`">
                            {{ order.contact.phone }}
                          </a>
                          <CopyButton
                            :text="order.contact.phone"
                            label="复制顾客手机号"
                            message="手机号已复制"
                          />
                        </template>
                        <span v-else>—</span>
                      </dd>
                    </div>
                    <div class="kv-row">
                      <dt>顾客编号</dt>
                      <dd>
                        <span class="mono break-anywhere">{{ order.customerId || '—' }}</span>
                        <CopyButton
                          v-if="order.customerId"
                          :text="order.customerId"
                          label="复制顾客编号"
                          message="顾客编号已复制"
                        />
                      </dd>
                    </div>
                    <div class="kv-row">
                      <dt>支付时间</dt>
                      <dd class="num">{{ formatDateTime(order.paidAt) }}</dd>
                    </div>
                    <div v-if="isUnpaid && order.reservationExpiresAt" class="kv-row">
                      <dt>预占到期</dt>
                      <dd>
                        <span class="num">{{ formatDateTime(order.reservationExpiresAt) }}</span>
                        <span v-if="reservationExpired" class="expired-chip">
                          已到期，以服务端状态为准
                        </span>
                      </dd>
                    </div>
                    <div v-if="isCancelled && order.cancelledAt" class="kv-row">
                      <dt>取消时间</dt>
                      <dd class="num">{{ formatDateTime(order.cancelledAt) }}</dd>
                    </div>
                    <div v-if="isCancelled" class="kv-row">
                      <dt>取消原因</dt>
                      <dd>{{ getCancelReasonLabel(order.cancelReason) }}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div v-if="order.cancelPolicy" class="policy-box">
                <p class="policy-box__title">取消与退款说明（下单时快照）</p>
                <p class="policy-box__text">{{ order.cancelPolicy }}</p>
              </div>
            </div>
          </section>

          <!-- 商品行快照 -->
          <section class="panel" aria-label="商品明细">
            <div class="panel__header">
              <h2 class="panel__title">商品明细</h2>
              <span class="panel__subtitle">下单时快照，后续修改商品不会影响这笔订单</span>
            </div>
            <div class="panel__body">
              <div v-if="order.items.length === 0" class="text-soft">这笔订单没有商品行记录。</div>
              <div v-else class="order-items">
                <article
                  v-for="(item, index) in order.items"
                  :key="`${item.skuId}-${index}`"
                  class="order-item"
                >
                  <div class="order-item__thumb">
                    <img
                      v-if="orderLineImage(item)"
                      :src="orderLineImage(item) || undefined"
                      :alt="item.imageUrl ? `${item.productName} 商品图` : `${item.productName} 演示插画`"
                      :class="{ 'is-illustration': !item.imageUrl }"
                      loading="lazy"
                    />
                    <span v-else aria-hidden="true">{{ item.productName.slice(0, 1) || '商' }}</span>
                  </div>

                  <div class="order-item__body">
                    <div class="order-item__head">
                      <div class="order-item__title">
                        <h3 class="order-item__name">{{ item.productName }}</h3>
                        <p class="order-item__spec">
                          <span>SKU：{{ item.skuLabel }}</span>
                          <span class="order-item__sku mono">{{ item.skuId }}</span>
                        </p>
                      </div>
                      <div class="order-item__price">
                        <span class="order-item__line-total num">
                          {{ formatMoney(item.lineTotalCents) }}
                        </span>
                        <span class="order-item__unit num">
                          {{ formatMoney(item.unitPriceCents) }} × {{ item.quantity }}
                        </span>
                      </div>
                    </div>

                    <div class="order-item__customs">
                      <div
                        v-if="item.customizations && item.customizations.length > 0"
                        class="custom-list"
                      >
                        <div
                          v-for="custom in item.customizations"
                          :key="custom.optionId"
                          class="custom-row"
                        >
                          <span class="custom-row__label">{{ custom.label }}</span>
                          <span class="custom-row__value">{{ custom.displayValue || '—' }}</span>
                          <span
                            class="custom-row__delta num"
                            :class="{ 'is-zero': custom.priceDeltaCents === 0 }"
                          >
                            {{ custom.priceDeltaCents === 0 ? '无价差' : formatSignedMoney(custom.priceDeltaCents) }}
                          </span>
                        </div>
                      </div>
                      <div
                        v-else-if="item.customSummary && item.customSummary.length > 0"
                        class="custom-list"
                      >
                        <div
                          v-for="(summary, summaryIndex) in item.customSummary"
                          :key="summaryIndex"
                          class="custom-row"
                        >
                          <span class="custom-row__value">{{ summary }}</span>
                        </div>
                      </div>
                      <p v-else class="custom-empty">无定制内容</p>
                    </div>

                    <p v-if="item.basePriceCents !== item.unitPriceCents" class="order-item__base">
                      基础价 {{ formatMoney(item.basePriceCents) }}，计入定制价差后单价
                      {{ formatMoney(item.unitPriceCents) }}，数量 {{ item.quantity }}，行小计
                      {{ formatMoney(item.lineTotalCents) }}。
                    </p>
                  </div>
                </article>
              </div>
            </div>
          </section>

          <!-- 金额明细 -->
          <section class="panel" aria-label="金额明细">
            <div class="panel__header">
              <h2 class="panel__title">金额明细</h2>
              <span class="panel__subtitle">全部为整数分，展示时格式化为人民币</span>
            </div>
            <div class="panel__body">
              <dl class="amounts">
                <div class="amounts__row">
                  <dt>
                    商品小计
                    <span class="amounts__hint">已包含定制价差与数量</span>
                  </dt>
                  <dd class="num">{{ formatMoney(order.amounts.itemsSubtotalCents) }}</dd>
                </div>
                <div class="amounts__row amounts__row--sub">
                  <dt>
                    其中：定制价差
                    <span class="amounts__hint">已计入商品小计，不重复相加</span>
                  </dt>
                  <dd class="num">{{ formatSignedMoney(order.amounts.customizationTotalCents) }}</dd>
                </div>
                <div class="amounts__row">
                  <dt>
                    运费
                    <span class="amounts__hint">{{ order.amounts.shippingLabel || '—' }}</span>
                  </dt>
                  <dd class="num">{{ formatMoney(order.amounts.shippingFeeCents) }}</dd>
                </div>
                <div class="amounts__row">
                  <dt>
                    优惠
                    <span class="amounts__hint">{{ order.amounts.discountLabel || '未使用优惠' }}</span>
                  </dt>
                  <dd class="num">{{ formatDiscount(order.amounts.discountCents) }}</dd>
                </div>
                <div class="amounts__row amounts__row--total">
                  <dt>{{ amountTitle }}</dt>
                  <dd class="num">{{ formatMoney(order.amounts.totalCents) }}</dd>
                </div>
              </dl>
              <p class="amounts__note">
                计算关系：商品小计 − 优惠 + 运费 = 合计。页面直接展示后端返回的金额字段，不在前端重新计算。
              </p>
            </div>
          </section>

          <!-- 事件时间线 -->
          <section class="panel" aria-label="订单事件">
            <div class="panel__header">
              <h2 class="panel__title">订单事件</h2>
              <span class="panel__subtitle">按发生顺序显示；时间为浏览器本地时区</span>
            </div>
            <div class="panel__body">
              <OrderEventsTimeline :events="order.events" />
            </div>
          </section>
        </main>

        <aside class="order-aside" aria-label="订单处理面板">
          <OrderActionPanel
            :order="order"
            :actions="actions"
            :submitting="submitting"
            :submitting-action-key="activeAction?.key ?? null"
            :show-dev-refund="showDevRefund"
            :dev-refunding="refundSubmitting"
            @select="openAction"
            @dev-refund="openRefundDialog"
          />
        </aside>
      </div>

      <!-- 移动端底部主操作条：与右侧处理面板使用同一套合法性规则 -->
      <div v-if="primaryAction" class="mobile-action-bar">
        <div class="mobile-action-bar__text">
          <span class="mobile-action-bar__eyebrow">下一步</span>
          <span class="mobile-action-bar__label">{{ primaryAction.label }}</span>
        </div>
        <el-button
          type="primary"
          :disabled="submitting"
          @click="openAction(primaryAction)"
        >
          {{ primaryAction.label }}
        </el-button>
      </div>
    </template>

    <!-- 状态流转确认弹窗 -->
    <OrderActionDialog
      v-model="actionDialogVisible"
      :action="activeAction"
      :submitting="submitting"
      :error-message="actionError"
      @submit="handleActionSubmit"
      @clear-error="actionError = ''"
      @closed="handleActionDialogClosed"
    />

    <!-- 开发环境模拟退款二次确认 -->
    <el-dialog
      v-model="refundDialogVisible"
      title="确认执行开发环境模拟退款？"
      width="520px"
      :close-on-click-modal="false"
      :close-on-press-escape="!refundSubmitting"
      :show-close="!refundSubmitting"
      :before-close="handleRefundBeforeClose"
      append-to-body
    >
      <template v-if="order">
        <el-alert
          type="warning"
          :closable="false"
          show-icon
          title="这是开发环境模拟退款，不是正式微信退款。"
        />
        <p class="refund-text">
          将调用后端模拟退款接口，把订单
          <span class="mono">{{ order.orderNo }}</span>
          的支付状态从「退款处理中」更新为「已退款」。该操作不会发生真实资金退回；生产构建不显示此入口。
        </p>
        <el-alert
          v-if="refundError"
          class="refund-error"
          type="error"
          :closable="false"
          show-icon
          :title="refundError"
        />
      </template>
      <template #footer>
        <div class="dialog-footer">
          <el-button :disabled="refundSubmitting" @click="refundDialogVisible = false">
            取消
          </el-button>
          <el-button
            type="warning"
            :loading="refundSubmitting"
            :disabled="refundSubmitting"
            @click="confirmMockRefund"
          >
            {{ refundSubmitting ? '正在处理…' : '确认模拟退款' }}
          </el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.order-detail-page {
  gap: 14px;
}

.detail-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 2px;
  border: 0;
  background: transparent;
  color: var(--text-soft);
  font-size: 13.5px;
  font-weight: 500;
}

.back-link:hover {
  color: var(--brand);
}

.detail-alert {
  align-items: flex-start;
}

/* 订单总览 */
.detail-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px 24px;
  flex-wrap: wrap;
  padding: 18px 20px;
  background:
    linear-gradient(105deg, #fbf6ef 0%, rgba(255, 253, 249, 0) 52%),
    var(--surface);
}

.detail-hero__main {
  min-width: 0;
  flex: 1 1 360px;
}

.detail-hero__eyebrow {
  font-size: 12px;
  color: var(--text-soft);
}

.detail-hero__no-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 4px;
  margin-top: 1px;
}

.detail-hero__no {
  font-size: clamp(18px, 2.1vw, 23px);
  font-weight: 700;
  line-height: 1.35;
  color: var(--brand-deep);
  overflow-wrap: anywhere;
}

.detail-hero__sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 7px;
  margin-top: 6px;
  font-size: 13px;
  color: var(--text-soft);
}

.dot {
  color: var(--text-faint);
}

.detail-hero__status {
  margin-top: 12px;
}

.detail-hero__amount {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  padding-left: 20px;
  border-left: 1px solid var(--line);
}

.detail-hero__amount-label {
  font-size: 12.5px;
  color: var(--text-soft);
}

.detail-hero__amount-value {
  font-size: clamp(24px, 2.6vw, 30px);
  font-weight: 700;
  line-height: 1.25;
  color: var(--text);
  white-space: nowrap;
}

/* 双栏布局：右侧处理面板 sticky，窄屏改为底部面板 + 固定主操作条 */
.order-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 356px;
  gap: 16px;
  align-items: start;
  transition: opacity 0.15s ease;
}

.order-layout.is-refreshing {
  opacity: 0.74;
}

.order-main {
  min-width: 0;
  gap: 14px;
}

.order-aside {
  position: sticky;
  top: calc(var(--topbar-h) + 16px);
  min-width: 0;
}

.info-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 18px 24px;
}

.info-column {
  min-width: 0;
}

.subsection-title {
  font-size: 13px;
  font-weight: 650;
  color: var(--brand-dark);
  padding-bottom: 7px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--line-soft);
}

.kv-list {
  display: flex;
  flex-direction: column;
}

.kv-row {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 10px;
  padding: 7px 0;
  font-size: 13.5px;
  line-height: 1.65;
  border-bottom: 1px dashed var(--line-soft);
}

.kv-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.kv-row dt {
  color: var(--text-soft);
  font-size: 13px;
}

.kv-row dd {
  margin: 0;
  min-width: 0;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.kv-strong {
  font-weight: 600;
  color: var(--text) !important;
}

.sub-text {
  color: var(--text-soft);
  font-size: 12.5px;
}

.link-phone {
  color: var(--brand-dark);
  font-weight: 600;
}

.link-phone:hover {
  text-decoration: underline;
}

.tracking-line {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 5px;
}

.expired-chip {
  display: inline-flex;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--danger-bg);
  color: var(--danger-ink);
  font-size: 11.5px;
  font-weight: 600;
  vertical-align: 1px;
}

.policy-box {
  margin-top: 16px;
  padding: 11px 13px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
}

.policy-box__title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-regular);
}

.policy-box__text {
  margin-top: 3px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--text-soft);
}

/* 商品行 */
.order-items {
  display: flex;
  flex-direction: column;
}

.order-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 0;
  border-bottom: 1px dashed var(--line-soft);
}

.order-item:first-child {
  padding-top: 4px;
}

.order-item:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.order-item__thumb {
  width: 64px;
  height: 52px;
  flex: none;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface-warm);
  display: grid;
  place-items: center;
  color: var(--brand-dark);
  font-weight: 650;
  font-size: 16px;
}

.order-item__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.order-item__thumb img.is-illustration {
  transform: scale(1.22);
}

.order-item__body {
  flex: 1;
  min-width: 0;
}

.order-item__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 16px;
  flex-wrap: wrap;
}

.order-item__title {
  min-width: 0;
  flex: 1 1 220px;
}

.order-item__name {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.45;
}

.order-item__spec {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 8px;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--text-soft);
}

.order-item__sku {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  font-size: 11.5px;
}

.order-item__price {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.4;
}

.order-item__line-total {
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
}

.order-item__unit {
  font-size: 12px;
  color: var(--text-soft);
}

.order-item__customs {
  margin-top: 9px;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
}

.custom-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.custom-row {
  display: grid;
  grid-template-columns: minmax(72px, auto) minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 4px 10px;
  font-size: 12.5px;
  line-height: 1.6;
}

.custom-row__label {
  color: var(--text-soft);
  white-space: nowrap;
}

.custom-row__value {
  color: var(--text);
  overflow-wrap: anywhere;
}

.custom-row:has(> :only-child) {
  grid-template-columns: 1fr;
}

.custom-row__delta {
  font-weight: 600;
  color: var(--brand-dark);
  white-space: nowrap;
}

.custom-row__delta.is-zero {
  font-weight: 400;
  color: var(--text-faint);
}

.custom-empty {
  font-size: 12.5px;
  color: var(--text-soft);
}

.order-item__base {
  margin-top: 7px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-soft);
}

/* 金额明细 */
.amounts {
  margin: 0;
  display: flex;
  flex-direction: column;
}

.amounts__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  font-size: 13.5px;
  border-bottom: 1px dashed var(--line-soft);
}

.amounts__row dt {
  color: var(--text-regular);
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 3px 8px;
}

.amounts__row dd {
  margin: 0;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
}

.amounts__hint {
  font-size: 12px;
  color: var(--text-soft);
  font-weight: 400;
}

.amounts__row--sub {
  padding-top: 2px;
  font-size: 12.5px;
}

.amounts__row--sub dt,
.amounts__row--sub dd {
  color: var(--text-soft);
  font-weight: 500;
}

.amounts__row--total {
  margin-top: 4px;
  padding: 12px 12px;
  border: 0;
  border-radius: 10px;
  background: var(--brand-tint);
  font-size: 15px;
}

.amounts__row--total dt {
  font-weight: 650;
  color: var(--text);
}

.amounts__row--total dd {
  font-size: 20px;
  font-weight: 700;
  color: var(--brand-deep);
}

.amounts__note {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
}

/* 错误/空状态/骨架 */
.state-panel,
.error-panel {
  padding: 20px;
}

.state-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}

.sk-block {
  padding: 20px;
}

/* 移动端底部操作条 */
.mobile-action-bar {
  display: none;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.refund-text {
  margin-top: 12px;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-regular);
}

.refund-error {
  margin-top: 12px;
}

@media (max-width: 1100px) {
  .order-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .order-aside {
    position: static;
  }
}

@media (max-width: 1024px) {
  .has-mobile-bar {
    padding-bottom: 76px;
  }
  .mobile-action-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 35;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px));
    background: rgba(255, 253, 249, 0.97);
    backdrop-filter: blur(10px);
    border-top: 1px solid var(--line);
    box-shadow: 0 -8px 24px -16px rgba(62, 40, 23, 0.4);
  }
  .mobile-action-bar__text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.3;
  }
  .mobile-action-bar__eyebrow {
    font-size: 11.5px;
    color: var(--text-soft);
  }
  .mobile-action-bar__label {
    font-size: 14px;
    font-weight: 650;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mobile-action-bar .el-button {
    flex: none;
    min-width: 118px;
    height: 40px;
    font-weight: 600;
  }
}

@media (max-width: 760px) {
  .info-columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
  .detail-hero {
    padding: 15px 14px;
    align-items: flex-start;
  }
  .detail-hero__amount {
    align-items: flex-start;
    padding-left: 0;
    border-left: 0;
    padding-top: 10px;
    border-top: 1px dashed var(--line-soft);
    width: 100%;
  }
  .kv-row {
    grid-template-columns: 78px minmax(0, 1fr);
    gap: 8px;
  }
}

@media (max-width: 480px) {
  .order-item {
    gap: 10px;
  }
  .order-item__thumb {
    width: 48px;
    height: 40px;
    border-radius: 8px;
  }
  .order-item__head {
    gap: 4px;
  }
  .order-item__price {
    flex-direction: row;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    justify-content: space-between;
  }
  .custom-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .custom-row__label {
    grid-column: 1 / -1;
  }
  .mobile-action-bar {
    padding-left: 12px;
    padding-right: 12px;
  }
  .mobile-action-bar .el-button {
    min-width: 108px;
    padding-left: 12px;
    padding-right: 12px;
  }
}
</style>

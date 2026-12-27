<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Close, Refresh } from '@element-plus/icons-vue'
import type { AdminOrder } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import OrderCard from '@/components/orders/OrderCard.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'
import { fetchAdminOrders } from '@/services/orderService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import {
  CHANNEL_OPTIONS,
  FULFILLMENT_OPTIONS,
  FULFILLMENT_STATUS_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  PRODUCTION_STATUS_OPTIONS,
} from '@/utils/labels'
import {
  DEFAULT_ORDER_LIMIT,
  ORDER_PAGE_SIZE_OPTIONS,
  QUICK_VIEWS,
  buildOrderRouteQuery,
  countActiveFilters,
  getActiveQuickViewKey,
  hasActiveFilters,
  pageRangeText,
  parseOrderListQuery,
  patchOrderFilters,
  sameOrderFilters,
  toAdminOrderQuery,
  type OrderFilters,
  type OrderListQueryState,
  type QuickView,
} from '@/utils/orderQuery'

const AUTO_REFRESH_MS = 30_000

const route = useRoute()
const router = useRouter()
const gate = createLatestGate()

const state = reactive<OrderListQueryState>({
  filters: {},
  limit: DEFAULT_ORDER_LIMIT,
  offset: 0,
})

const items = ref<AdminOrder[]>([])
const total = ref(0)
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const inlineError = ref('')

let initialized = false
let autoTimer: number | null = null

const activeQuickView = computed(() => getActiveQuickViewKey(state.filters))
const activeFilterCount = computed(() => countActiveFilters(state.filters))
const hasFilters = computed(() => hasActiveFilters(state.filters))
const currentPage = computed(() => Math.floor(state.offset / state.limit) + 1)
const pageSizeOptions = computed(() => {
  const sizes = new Set<number>([...ORDER_PAGE_SIZE_OPTIONS, state.limit])
  return [...sizes].sort((a, b) => a - b)
})
const showSkeleton = computed(() => loading.value && !loaded.value)

const activeQuickDescription = computed(() => {
  const view = QUICK_VIEWS.find((item) => item.key === activeQuickView.value)
  return view ? view.description : '自定义筛选组合'
})

const emptyDescription = computed(() =>
  hasFilters.value
    ? '当前筛选条件下没有订单。可以尝试放宽筛选条件，或清除筛选查看全部订单。'
    : '还没有任何顾客订单。新订单产生后会显示在这里。',
)

interface FilterChip {
  key: keyof OrderFilters
  label: string
  valueLabel: string
}

const filterChips = computed<FilterChip[]>(() => {
  const chips: FilterChip[] = []
  const f = state.filters
  if (f.channel) {
    chips.push({
      key: 'channel',
      label: '销售通道',
      valueLabel: CHANNEL_OPTIONS.find((o) => o.value === f.channel)?.label ?? f.channel,
    })
  }
  if (f.fulfillment) {
    chips.push({
      key: 'fulfillment',
      label: '履约方式',
      valueLabel: FULFILLMENT_OPTIONS.find((o) => o.value === f.fulfillment)?.label ?? f.fulfillment,
    })
  }
  if (f.paymentStatus) {
    chips.push({
      key: 'paymentStatus',
      label: '支付状态',
      valueLabel:
        PAYMENT_STATUS_OPTIONS.find((o) => o.value === f.paymentStatus)?.label ?? f.paymentStatus,
    })
  }
  if (f.productionStatus) {
    chips.push({
      key: 'productionStatus',
      label: '制作状态',
      valueLabel:
        PRODUCTION_STATUS_OPTIONS.find((o) => o.value === f.productionStatus)?.label ??
        f.productionStatus,
    })
  }
  if (f.fulfillmentStatus) {
    chips.push({
      key: 'fulfillmentStatus',
      label: '履约状态',
      valueLabel:
        FULFILLMENT_STATUS_OPTIONS.find((o) => o.value === f.fulfillmentStatus)?.label ??
        f.fulfillmentStatus,
    })
  }
  return chips
})

type LoadMode = 'reset' | 'refresh' | 'auto'

async function load(mode: LoadMode = 'refresh'): Promise<void> {
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    loaded.value = false
    items.value = []
    total.value = 0
    errorMessage.value = ''
    inlineError.value = ''
  }
  try {
    const result = await fetchAdminOrders(toAdminOrderQuery(state), token.signal)
    if (!token.isLatest()) return

    // URL 中的 offset 超出总页数时，回到最后一页重新获取
    if (result.items.length === 0 && result.total > 0 && state.offset >= result.total) {
      const lastOffset = Math.floor((result.total - 1) / state.limit) * state.limit
      if (lastOffset !== state.offset) {
        navigateTo(state.filters, lastOffset, state.limit)
        return
      }
    }

    items.value = result.items
    total.value = result.total
    loaded.value = true
    errorMessage.value = ''
    inlineError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '订单加载失败，请稍后重试')
    if (mode === 'reset' || !loaded.value) {
      // 初次/筛选加载失败：显示完整错误状态，不回退到任何本地模拟数据
      items.value = []
      total.value = 0
      loaded.value = false
      errorMessage.value = message
    } else {
      // 后台刷新失败：保留上次结果并明确提示刷新未成功
      inlineError.value = message
    }
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function reloadCurrent(): void {
  void load(loaded.value ? 'refresh' : 'reset')
}

function stopAutoRefresh(): void {
  if (autoTimer !== null) {
    window.clearInterval(autoTimer)
    autoTimer = null
  }
}

function startAutoRefresh(): void {
  stopAutoRefresh()
  autoTimer = window.setInterval(() => {
    // 仅当前标签页可见且没有正在进行的请求时刷新
    if (document.visibilityState !== 'visible') return
    if (loading.value) return
    void load('auto')
  }, AUTO_REFRESH_MS)
}

function navigateTo(filters: OrderFilters, offset: number, limit: number): void {
  if (
    sameOrderFilters(filters, state.filters) &&
    offset === state.offset &&
    limit === state.limit
  ) {
    return
  }
  const query = buildOrderRouteQuery({ filters, limit, offset: Math.max(0, offset) })
  void router.replace({ name: 'orders', query }).catch(() => undefined)
}

function applyQuickView(view: QuickView): void {
  navigateTo(view.filters, 0, state.limit)
}

function updateFilter(key: keyof OrderFilters, value: string | undefined | null): void {
  const next = patchOrderFilters(state.filters, { [key]: value || undefined })
  navigateTo(next, 0, state.limit)
}

function removeFilter(key: keyof OrderFilters): void {
  const next = patchOrderFilters(state.filters, { [key]: undefined })
  navigateTo(next, 0, state.limit)
}

function clearFilters(): void {
  navigateTo({}, 0, state.limit)
}

function changePage(page: number): void {
  navigateTo(state.filters, (page - 1) * state.limit, state.limit)
}

function changePageSize(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return
  navigateTo(state.filters, 0, limit)
}

function manualRefresh(): void {
  reloadCurrent()
}

watch(
  () => route.query,
  (query) => {
    if (route.name !== 'orders') return
    const parsed = parseOrderListQuery(query as Record<string, unknown>)
    const changed =
      !initialized ||
      !sameOrderFilters(parsed.filters, state.filters) ||
      parsed.limit !== state.limit ||
      parsed.offset !== state.offset
    if (!changed) return
    initialized = true
    state.filters = parsed.filters
    state.limit = parsed.limit
    state.offset = parsed.offset
    void load('reset')
  },
  { immediate: true },
)

usePageRefresh(() => load('refresh'))

onMounted(() => {
  startAutoRefresh()
})

onBeforeUnmount(() => {
  stopAutoRefresh()
  gate.cancel()
})
</script>

<template>
  <div class="page-stack orders-page">
    <PageHeader
      title="订单工作台"
      description="查看顾客订单，按支付、制作、履约三个独立状态跟进。点击订单进入详情处理下一步。"
    >
      <template #actions>
        <el-button :icon="Refresh" :loading="loading && loaded" @click="manualRefresh">
          刷新订单
        </el-button>
      </template>
    </PageHeader>

    <!-- 快捷视图：真实对应后端查询参数组合 -->
    <section class="quick-views panel" aria-label="订单快捷视图">
      <div class="quick-views__head">
        <span class="quick-views__title">快捷视图</span>
        <span class="quick-views__desc">
          {{ activeQuickDescription }}
          <span v-if="activeQuickView === null" class="quick-views__custom">自定义</span>
        </span>
      </div>
      <div class="quick-views__list" role="group" aria-label="快捷筛选">
        <button
          v-for="view in QUICK_VIEWS"
          :key="view.key"
          type="button"
          class="quick-view"
          :class="{ 'is-active': activeQuickView === view.key }"
          :aria-pressed="activeQuickView === view.key"
          :title="`${view.label}：${view.description}`"
          @click="applyQuickView(view)"
        >
          <span class="quick-view__label">{{ view.label }}</span>
          <span class="quick-view__hint">{{ view.description }}</span>
        </button>
      </div>
    </section>

    <!-- 高级筛选：仅使用后端支持的五个条件 -->
    <section class="filter-panel panel" aria-label="高级筛选">
      <div class="filter-panel__head">
        <div class="filter-panel__title">
          <span>高级筛选</span>
          <span v-if="activeFilterCount > 0" class="filter-count">{{ activeFilterCount }} 项生效</span>
        </div>
        <el-button text size="small" :disabled="!hasFilters" @click="clearFilters">
          清除筛选
        </el-button>
      </div>
      <div class="filter-grid">
        <label class="filter-field">
          <span class="filter-field__label">销售通道</span>
          <el-select
            :model-value="state.filters.channel"
            placeholder="全部通道"
            clearable
            aria-label="按销售通道筛选"
            @change="(value: string | undefined) => updateFilter('channel', value)"
          >
            <el-option
              v-for="option in CHANNEL_OPTIONS"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </label>
        <label class="filter-field">
          <span class="filter-field__label">履约方式</span>
          <el-select
            :model-value="state.filters.fulfillment"
            placeholder="全部方式"
            clearable
            aria-label="按履约方式筛选"
            @change="(value: string | undefined) => updateFilter('fulfillment', value)"
          >
            <el-option
              v-for="option in FULFILLMENT_OPTIONS"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </label>
        <label class="filter-field">
          <span class="filter-field__label">支付状态</span>
          <el-select
            :model-value="state.filters.paymentStatus"
            placeholder="全部支付状态"
            clearable
            aria-label="按支付状态筛选"
            @change="(value: string | undefined) => updateFilter('paymentStatus', value)"
          >
            <el-option
              v-for="option in PAYMENT_STATUS_OPTIONS"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </label>
        <label class="filter-field">
          <span class="filter-field__label">制作状态</span>
          <el-select
            :model-value="state.filters.productionStatus"
            placeholder="全部制作状态"
            clearable
            aria-label="按制作状态筛选"
            @change="(value: string | undefined) => updateFilter('productionStatus', value)"
          >
            <el-option
              v-for="option in PRODUCTION_STATUS_OPTIONS"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </label>
        <label class="filter-field">
          <span class="filter-field__label">履约状态</span>
          <el-select
            :model-value="state.filters.fulfillmentStatus"
            placeholder="全部履约状态"
            clearable
            aria-label="按履约状态筛选"
            @change="(value: string | undefined) => updateFilter('fulfillmentStatus', value)"
          >
            <el-option
              v-for="option in FULFILLMENT_STATUS_OPTIONS"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </label>
      </div>
      <div v-if="filterChips.length > 0" class="active-filters" aria-label="当前生效的筛选">
        <span class="active-filters__label">当前筛选</span>
        <button
          v-for="chip in filterChips"
          :key="chip.key"
          type="button"
          class="active-filter-chip"
          :aria-label="`移除筛选 ${chip.label}：${chip.valueLabel}`"
          @click="removeFilter(chip.key)"
        >
          <span class="active-filter-chip__key">{{ chip.label }}</span>
          <span>{{ chip.valueLabel }}</span>
          <el-icon :size="12"><Close /></el-icon>
        </button>
      </div>
    </section>

    <!-- 结果工具栏 -->
    <div class="results-bar">
      <div class="results-bar__summary">
        <span v-if="loaded" class="results-bar__count num">
          {{ pageRangeText(state.offset, state.limit, total) }}
        </span>
        <span v-else-if="showSkeleton" class="results-bar__count">正在加载订单…</span>
        <span class="results-bar__auto">当前标签页可见时每 30 秒自动刷新</span>
      </div>
      <span class="results-bar__legend">
        三个状态独立显示：支付 / 制作 / 履约
      </span>
    </div>

    <!-- 完整错误状态（无可用数据时） -->
    <div v-if="errorMessage && !loaded" class="panel error-panel">
      <ErrorState
        title="订单加载失败"
        :message="errorMessage"
        retry-label="重新加载订单"
        @retry="reloadCurrent"
      />
    </div>

    <template v-else>
      <!-- 刷新失败：保留上次结果，明确提示 -->
      <ErrorState
        v-if="inlineError && loaded"
        title="刷新失败，当前显示的是上次获取的结果"
        :message="inlineError"
        retry-label="重试刷新"
        @retry="reloadCurrent"
      />

      <!-- 初次/切换筛选加载骨架 -->
      <div v-if="showSkeleton" class="orders-skeleton" aria-busy="true" aria-live="polite">
        <span class="sr-only">正在加载订单列表…</span>
        <div v-for="index in 4" :key="index" class="skeleton-card panel" aria-hidden="true">
          <div class="skeleton-card__row">
            <el-skeleton-item variant="text" style="width: 34%; height: 18px" />
            <el-skeleton-item variant="text" style="width: 26%; height: 18px" />
          </div>
          <div class="skeleton-card__row">
            <el-skeleton-item variant="text" style="width: 24%" />
            <el-skeleton-item variant="text" style="width: 26%" />
            <el-skeleton-item variant="text" style="width: 30%" />
          </div>
          <el-skeleton-item variant="text" style="width: 58%" />
        </div>
      </div>

      <!-- 空状态 -->
      <div v-else-if="loaded && items.length === 0" class="panel empty-panel">
        <el-empty :description="emptyDescription">
          <div class="empty-actions">
            <el-button v-if="hasFilters" type="primary" @click="clearFilters">
              清除筛选
            </el-button>
            <el-button :icon="Refresh" :loading="loading" @click="manualRefresh">
              刷新订单
            </el-button>
          </div>
        </el-empty>
      </div>

      <!-- 订单列表 -->
      <div
        v-else-if="loaded"
        class="orders-list"
        :class="{ 'is-refreshing': loading }"
        :aria-busy="loading"
      >
        <OrderCard v-for="order in items" :key="order.orderNo" :order="order" />
      </div>

      <!-- 分页 -->
      <div v-if="loaded && total > 0" class="pagination-bar panel">
        <span class="pagination-bar__info num">
          {{ pageRangeText(state.offset, state.limit, total) }}
        </span>
        <div class="pagination-bar__controls">
          <label class="page-size">
            <span>每页</span>
            <el-select
              :model-value="state.limit"
              size="small"
              class="page-size__select"
              aria-label="每页显示数量"
              @change="changePageSize"
            >
              <el-option
                v-for="size in pageSizeOptions"
                :key="size"
                :label="`${size} 条`"
                :value="size"
              />
            </el-select>
          </label>
          <el-pagination
            background
            layout="prev, pager, next"
            :current-page="currentPage"
            :page-size="state.limit"
            :total="total"
            :pager-count="5"
            @current-change="changePage"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.orders-page {
  gap: 14px;
}

/* 快捷视图 */
.quick-views {
  padding: 12px 14px;
  display: flex;
  align-items: center;
  gap: 12px 18px;
  flex-wrap: wrap;
}

.quick-views__head {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: none;
  min-width: 108px;
}

.quick-views__title {
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}

.quick-views__desc {
  font-size: 12px;
  color: var(--text-soft);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.quick-views__custom {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--warn-bg);
  color: var(--warn-ink);
  font-size: 11px;
  font-weight: 600;
}

.quick-views__list {
  display: flex;
  align-items: stretch;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.quick-view {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  color: var(--text-regular);
  line-height: 1.45;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;
}

.quick-view:hover {
  border-color: var(--line-strong);
  background: var(--brand-tint);
}

.quick-view.is-active {
  border-color: var(--brand);
  background: var(--brand-soft);
  color: var(--brand-dark);
  box-shadow: inset 0 0 0 1px rgba(135, 82, 45, 0.14);
}

.quick-view__label {
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
}

.quick-view__hint {
  font-size: 11.5px;
  color: var(--text-soft);
  white-space: nowrap;
}

.quick-view.is-active .quick-view__hint {
  color: var(--brand-dark);
  opacity: 0.82;
}

/* 高级筛选 */
.filter-panel {
  padding: 12px 16px 14px;
}

.filter-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.filter-panel__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}

.filter-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 11.5px;
  font-weight: 600;
}

.filter-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px 12px;
}

.filter-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.filter-field__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-soft);
}

.filter-field :deep(.el-select) {
  width: 100%;
}

.active-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line-soft);
}

.active-filters__label {
  font-size: 12px;
  color: var(--text-soft);
  margin-right: 2px;
}

.active-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--accent-line);
  background: var(--accent-bg);
  color: var(--accent-ink);
  font-size: 12px;
  line-height: 1.6;
}

.active-filter-chip:hover {
  border-color: var(--brand);
}

.active-filter-chip__key {
  opacity: 0.78;
}

/* 结果栏 */
.results-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 14px;
  padding: 0 2px;
  font-size: 12.5px;
  color: var(--text-soft);
}

.results-bar__summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.results-bar__count {
  color: var(--text);
  font-weight: 600;
}

.results-bar__auto::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 5px;
  border-radius: 50%;
  background: var(--green);
  vertical-align: 1px;
}

.results-bar__legend {
  color: var(--text-faint);
}

/* 错误与骨架 */
.error-panel {
  padding: 18px;
}

.orders-skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.skeleton-card {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.skeleton-card__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
}

/* 空状态 */
.empty-panel {
  padding: 18px 16px 24px;
}

.empty-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* 列表与分页 */
.orders-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: opacity 0.15s ease;
}

.orders-list.is-refreshing {
  opacity: 0.72;
}

.pagination-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 10px 16px;
}

.pagination-bar__info {
  font-size: 13px;
  color: var(--text-soft);
}

.pagination-bar__controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.page-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-soft);
  white-space: nowrap;
}

.page-size__select {
  width: 84px;
}

@media (max-width: 1120px) {
  .filter-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 900px) {
  .quick-views__head {
    flex-direction: row;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    width: 100%;
  }
  .quick-view__hint {
    display: none;
  }
}

@media (max-width: 700px) {
  .filter-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .results-bar__legend {
    display: none;
  }
}

@media (max-width: 480px) {
  .quick-views {
    padding: 10px 10px;
    gap: 8px;
  }
  .quick-views__list {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .quick-view {
    justify-content: center;
    padding: 6px 4px;
  }
  .quick-view__label {
    font-size: 13px;
  }
  .filter-panel {
    padding: 10px 12px 12px;
  }
  .filter-grid {
    gap: 8px;
  }
  .pagination-bar {
    justify-content: center;
    padding: 10px;
  }
  .pagination-bar__info {
    width: 100%;
    text-align: center;
  }
  .pagination-bar__controls {
    justify-content: center;
  }
}
</style>

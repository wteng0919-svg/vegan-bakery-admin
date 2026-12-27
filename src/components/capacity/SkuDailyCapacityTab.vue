<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { EditPen, Refresh, RefreshLeft, Search } from '@element-plus/icons-vue'
import type { Product, SkuDailyCapacity } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import SkuDailyCapacityDialog from '@/components/capacity/SkuDailyCapacityDialog.vue'
import { fetchSkuDailyCapacities } from '@/services/capacityService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import {
  dailyRemaining,
  defaultDateRange,
  groupSkuDailyByDate,
  summarizeSkuDaily,
  validateCapacityDateRange,
} from '@/utils/capacity'
import { getFulfillmentLabel } from '@/utils/labels'

const props = defineProps<{
  products: Product[]
  productsLoading: boolean
  productsError: string
}>()

const emit = defineEmits<{
  'retry-products': []
}>()

interface SkuMeta {
  productName: string
  specLabel: string
  code: string
  isActive: boolean
}

const gate = createLatestGate()
const defaults = defaultDateRange()

const form = reactive({
  dateRange: [defaults.dateFrom, defaults.dateTo] as string[],
  skuId: '',
})
const appliedQuery = reactive({
  dateFrom: defaults.dateFrom,
  dateTo: defaults.dateTo,
  skuId: '',
})

const queryError = ref('')
const rows = ref<SkuDailyCapacity[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const inlineError = ref('')
const dialogVisible = ref(false)

const skuMetaMap = computed(() => {
  const map = new Map<string, SkuMeta>()
  for (const product of props.products) {
    for (const sku of product.skus) {
      map.set(sku.id, {
        productName: product.name,
        specLabel: sku.specLabel,
        code: sku.code,
        isActive: Boolean(sku.isActive),
      })
    }
  }
  return map
})

const skuChoices = computed(() => {
  const choices: { value: string; label: string }[] = []
  for (const product of props.products) {
    for (const sku of product.skus) {
      choices.push({
        value: sku.id,
        label: `${product.name} · ${sku.specLabel}（${sku.code}）${sku.isActive ? '' : '［已下架］'}${sku.trackInventory ? '［库存管理］' : ''}`,
      })
    }
  }
  return choices
})

const totals = computed(() => summarizeSkuDaily(rows.value))
const dayGroups = computed(() => groupSkuDailyByDate(rows.value))

function skuTitle(skuId: string): string {
  const meta = skuMetaMap.value.get(skuId)
  if (!meta) return skuId
  return `${meta.productName} · ${meta.specLabel}`
}

function skuCode(skuId: string): string {
  return skuMetaMap.value.get(skuId)?.code ?? skuId
}

async function loadRows(mode: 'reset' | 'refresh' = 'reset'): Promise<void> {
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    loaded.value = false
    rows.value = []
    errorMessage.value = ''
    inlineError.value = ''
  }
  try {
    const result = await fetchSkuDailyCapacities(
      {
        dateFrom: appliedQuery.dateFrom,
        dateTo: appliedQuery.dateTo,
        skuId: appliedQuery.skuId || undefined,
      },
      token.signal,
    )
    if (!token.isLatest()) return
    rows.value = result
    loaded.value = true
    errorMessage.value = ''
    inlineError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, 'SKU 日产能加载失败，请稍后重试')
    if (mode === 'reset' || !loaded.value) {
      rows.value = []
      loaded.value = false
      errorMessage.value = message
    } else {
      inlineError.value = message
    }
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function handleQuery(): void {
  const [from, to] = form.dateRange
  if (!from || !to) {
    queryError.value = '请选择日期范围'
    return
  }
  const message = validateCapacityDateRange(from, to)
  if (message) {
    queryError.value = message
    return
  }
  queryError.value = ''
  appliedQuery.dateFrom = from
  appliedQuery.dateTo = to
  appliedQuery.skuId = form.skuId
  void loadRows('reset')
}

function resetQuery(): void {
  const range = defaultDateRange()
  form.dateRange = [range.dateFrom, range.dateTo]
  form.skuId = ''
  queryError.value = ''
  handleQuery()
}

function manualRefresh(): void {
  void loadRows(rows.value.length > 0 ? 'refresh' : 'reset')
}

function openDialog(): void {
  if (!loaded.value || skuChoices.value.length === 0) return
  dialogVisible.value = true
}

function handleDialogSaved(updated: number): void {
  ElMessage.success(`已更新 ${updated} 条 SKU 日产能，正在重新获取最新数据`)
  // 成功后重新获取数据，不在本地推算结果
  void loadRows('refresh')
}

function refresh(): Promise<void> {
  return loadRows(rows.value.length > 0 ? 'refresh' : 'reset')
}

defineExpose({ refresh })

void loadRows('reset')

onBeforeUnmount(() => {
  gate.cancel()
})
</script>

<template>
  <div class="tab-stack">
    <section class="query-panel panel" aria-label="SKU 日产能查询">
      <div class="query-grid">
        <div class="query-field query-field--range">
          <span class="query-field__label">日期范围（YYYY-MM-DD，含首尾）</span>
          <el-date-picker
            v-model="form.dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            :clearable="false"
            style="width: 100%"
            @change="queryError = ''"
          />
        </div>
        <div class="query-field">
          <span class="query-field__label">SKU</span>
          <el-select
            v-model="form.skuId"
            filterable
            placeholder="全部 SKU"
            aria-label="按 SKU 查询日产能"
            style="width: 100%"
            @change="queryError = ''"
          >
            <el-option label="全部 SKU" value="" />
            <el-option
              v-for="choice in skuChoices"
              :key="choice.value"
              :label="choice.label"
              :value="choice.value"
            />
          </el-select>
        </div>
        <div class="query-actions">
          <el-button
            type="primary"
            :icon="Search"
            :loading="loading && loaded"
            @click="handleQuery"
          >
            查询
          </el-button>
          <el-button :icon="RefreshLeft" @click="resetQuery">重置为未来 7 天</el-button>
          <el-button
            type="primary"
            plain
            :icon="EditPen"
            :disabled="!loaded || skuChoices.length === 0"
            :title="skuChoices.length === 0 ? 'SKU 选项尚未加载，请先重新加载商品' : '批量调整 SKU 日产能'"
            @click="openDialog"
          >
            批量调整 SKU 日产能
          </el-button>
        </div>
      </div>
      <p v-if="queryError" class="query-error" role="alert">{{ queryError }}</p>

      <ErrorState
        v-if="productsError"
        class="products-error"
        title="商品列表加载失败，SKU 名称与选择功能暂时不可用"
        :message="productsError"
        retry-label="重新加载商品"
        @retry="emit('retry-products')"
      />
      <p v-else-if="productsLoading && skuChoices.length === 0" class="products-hint">
        正在加载商品与 SKU 列表，用于显示 SKU 名称和批量调整选择…
      </p>

      <p class="query-note">
        展示每个营业日、SKU、履约方式的总产能（totalQuantity）、已预占、已确认与剩余可售。剩余可售 = 未关闭时 max(0, 总产能 − 已预占 − 已确认)，关闭时为 0；已预占与已确认不可直接编辑。
      </p>
    </section>

    <div v-if="loading && !loaded" class="day-grid" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载 SKU 日产能…</span>
      <div v-for="index in 4" :key="index" class="panel skeleton-card" aria-hidden="true">
        <el-skeleton animated :rows="5" />
      </div>
    </div>

    <div v-else-if="errorMessage && !loaded" class="panel error-panel">
      <ErrorState
        title="SKU 日产能加载失败"
        :message="errorMessage"
        retry-label="重新加载日产能"
        @retry="manualRefresh"
      />
    </div>

    <template v-else>
      <ErrorState
        v-if="inlineError"
        title="刷新日产能失败，当前显示的是上次获取的结果"
        :message="inlineError"
        retry-label="重试刷新"
        @retry="manualRefresh"
      />

      <div v-if="loaded" class="summary-strip panel" aria-label="SKU 日产能汇总">
        <div class="summary-cell">
          <span class="summary-cell__key">记录数</span>
          <strong class="summary-cell__val num">{{ totals.count }}</strong>
        </div>
        <div class="summary-cell">
          <span class="summary-cell__key">总产能合计</span>
          <strong class="summary-cell__val num">{{ totals.totalQuantity }}</strong>
        </div>
        <div class="summary-cell">
          <span class="summary-cell__key">已预占</span>
          <strong class="summary-cell__val num">{{ totals.reserved }}</strong>
        </div>
        <div class="summary-cell">
          <span class="summary-cell__key">已确认</span>
          <strong class="summary-cell__val num">{{ totals.confirmed }}</strong>
        </div>
        <div class="summary-cell summary-cell--remaining">
          <span class="summary-cell__key">剩余可售</span>
          <strong class="summary-cell__val num">{{ totals.remaining }}</strong>
        </div>
        <div class="summary-cell">
          <span class="summary-cell__key">已关闭日产能</span>
          <strong class="summary-cell__val num">{{ totals.closed }}</strong>
        </div>
      </div>

      <div v-if="loaded && rows.length === 0" class="panel empty-panel">
        <el-empty description="所选日期范围与 SKU 下没有日产能记录。可以放宽筛选条件，或重置为未来 7 天。">
          <div class="empty-actions">
            <el-button type="primary" @click="resetQuery">重置为未来 7 天</el-button>
            <el-button :icon="Refresh" :loading="loading" @click="manualRefresh">刷新</el-button>
          </div>
        </el-empty>
      </div>

      <div v-else-if="loaded" class="day-grid" :class="{ 'is-refreshing': loading }">
        <article
          v-for="group in dayGroups"
          :key="group.date"
          class="day-card panel"
          :aria-label="`${group.date} SKU 日产能`"
        >
          <header class="day-card__head">
            <div>
              <h3 class="day-card__title num">{{ group.title }}</h3>
              <p class="day-card__sub">
                {{ group.items.length }} 条日产能 · 剩余可售
                <strong class="num">{{ group.totals.remaining }}</strong>
              </p>
            </div>
            <span v-if="group.totals.closed > 0" class="day-card__closed">
              {{ group.totals.closed }} 条已关闭
            </span>
          </header>

          <ul class="cap-rows">
            <li
              v-for="row in group.items"
              :key="row.id"
              class="cap-row"
              :class="{ 'is-closed': row.isClosed }"
            >
              <div class="cap-row__identity">
                <span class="ful-tag" :class="`ful-tag--${row.fulfillment}`">
                  {{ getFulfillmentLabel(row.fulfillment) }}
                </span>
                <span class="cap-row__sku">{{ skuTitle(row.skuId) }}</span>
                <span class="cap-row__code mono">{{ skuCode(row.skuId) }}</span>
                <span v-if="row.isClosed" class="closed-flag">已关闭</span>
              </div>
              <div class="cap-row__metrics">
                <span class="metric">
                  <span class="metric__key">总产能</span>
                  <span class="metric__val num">{{ row.totalQuantity }}</span>
                </span>
                <span class="metric">
                  <span class="metric__key">已预占</span>
                  <span class="metric__val num">{{ row.reservedQuantity }}</span>
                </span>
                <span class="metric">
                  <span class="metric__key">已确认</span>
                  <span class="metric__val num">{{ row.confirmedQuantity }}</span>
                </span>
                <span class="metric metric--remaining">
                  <span class="metric__key">剩余可售</span>
                  <span class="metric__val num">{{ dailyRemaining(row) }}</span>
                </span>
              </div>
              <p v-if="row.reason" class="cap-row__reason">原因：{{ row.reason }}</p>
            </li>
          </ul>
        </article>
      </div>
    </template>

    <SkuDailyCapacityDialog
      v-model="dialogVisible"
      :products="products"
      :default-date-from="appliedQuery.dateFrom"
      :default-date-to="appliedQuery.dateTo"
      :initial-sku-id="appliedQuery.skuId"
      @saved="handleDialogSaved"
    />
  </div>
</template>

<style scoped>
.tab-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.query-panel {
  padding: 14px 16px 12px;
}

.query-grid {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px 12px;
}

.query-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 0 1 240px;
}

.query-field--range {
  flex: 1 1 300px;
  max-width: 380px;
}

.query-field__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-soft);
}

.query-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

.query-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.query-error {
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  background: var(--danger-bg);
  border: 1px solid var(--danger-line);
  color: var(--danger-ink);
  font-size: 12.5px;
  line-height: 1.55;
}

.products-error {
  margin-top: 10px;
}

.products-hint {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-soft);
}

.query-note {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
}

.error-panel {
  padding: 18px;
}

.empty-panel {
  padding: 18px 14px 24px;
}

.empty-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.skeleton-card {
  padding: 18px;
}

.summary-strip {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  padding: 4px 0;
}

.summary-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 10px 14px;
  border-right: 1px solid var(--line-soft);
  min-width: 0;
}

.summary-cell:last-child {
  border-right: 0;
}

.summary-cell__key {
  font-size: 12px;
  color: var(--text-soft);
  white-space: nowrap;
}

.summary-cell__val {
  font-size: 19px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--text);
}

.summary-cell--remaining .summary-cell__val {
  color: var(--green-ink);
}

.day-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
  transition: opacity 0.15s ease;
}

.day-grid.is-refreshing {
  opacity: 0.72;
}

.day-card {
  overflow: hidden;
}

.day-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--line-soft);
  background: linear-gradient(180deg, #fbf7f1 0%, var(--surface) 100%);
}

.day-card__title {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.4;
}

.day-card__sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-soft);
}

.day-card__sub strong {
  color: var(--text-regular);
}

.day-card__closed {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--muted-bg);
  color: var(--muted-ink);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.cap-rows {
  display: flex;
  flex-direction: column;
}

.cap-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 5px 10px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--line-soft);
}

.cap-row:last-child {
  border-bottom: 0;
}

.cap-row.is-closed {
  background: #fbf7f2;
}

.cap-row__identity {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  min-width: 0;
}

.ful-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  color: var(--text-regular);
}

.ful-tag--pickup {
  background: var(--green-soft);
  border-color: var(--green-line);
  color: var(--green-ink);
}

.ful-tag--local_delivery {
  background: var(--warn-bg);
  border-color: var(--warn-line);
  color: var(--warn-ink);
}

.ful-tag--express {
  background: var(--brand-soft);
  border-color: var(--accent-line);
  color: var(--brand-dark);
}

.cap-row__sku {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  overflow-wrap: anywhere;
}

.cap-row__code {
  font-size: 11.5px;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

.closed-flag {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--danger-bg);
  border: 1px solid var(--danger-line);
  color: var(--danger-ink);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
}

.cap-row__metrics {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 10px;
}

.metric {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  white-space: nowrap;
}

.metric__key {
  font-size: 11.5px;
  color: var(--text-soft);
}

.metric__val {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-regular);
}

.metric--remaining .metric__val {
  color: var(--green-ink);
}

.cap-row.is-closed .metric--remaining .metric__val {
  color: var(--muted-ink);
}

.cap-row__reason {
  flex: 1 0 100%;
  padding-top: 2px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

@media (max-width: 1020px) {
  .day-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 760px) {
  .summary-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .summary-cell:nth-child(3) {
    border-right: 0;
  }
  .summary-cell:nth-child(-n + 3) {
    border-bottom: 1px solid var(--line-soft);
  }
  .query-actions {
    margin-left: 0;
    width: 100%;
  }
  .query-field--range {
    max-width: none;
  }
}

@media (max-width: 520px) {
  .query-panel {
    padding: 12px;
  }
  .query-field {
    flex: 1 1 100%;
  }
  .query-actions .el-button {
    flex: 1 1 auto;
  }
  .cap-row {
    align-items: flex-start;
    flex-direction: column;
  }
  .cap-row__metrics {
    width: 100%;
    justify-content: space-between;
    gap: 2px 6px;
  }
  .summary-cell {
    padding: 9px 10px;
  }
  .summary-cell__val {
    font-size: 17px;
  }
}
</style>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Box, Calendar, Clock, Timer } from '@element-plus/icons-vue'
import type { Product } from '@/types'
import PageHeader from '@/components/common/PageHeader.vue'
import InventoryTab from '@/components/capacity/InventoryTab.vue'
import SkuDailyCapacityTab from '@/components/capacity/SkuDailyCapacityTab.vue'
import SlotCapacityTab from '@/components/capacity/SlotCapacityTab.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'
import { fetchAdminProducts } from '@/services/catalogService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'

type TabKey = 'slots' | 'sku-daily' | 'inventory'
type RefreshableTab = { refresh: () => Promise<void> }

const productGate = createLatestGate()

const activeTab = ref<TabKey>('slots')
const products = ref<Product[]>([])
const productsLoading = ref(false)
const productsError = ref('')

const slotTabRef = ref<RefreshableTab | null>(null)
const skuDailyTabRef = ref<RefreshableTab | null>(null)
const inventoryTabRef = ref<RefreshableTab | null>(null)

async function loadProducts(): Promise<void> {
  const token = productGate.begin()
  productsLoading.value = true
  productsError.value = ''
  try {
    const result = await fetchAdminProducts(token.signal)
    if (!token.isLatest()) return
    // 替换为新的数组引用，让库存页签在商品重试成功后自动重新读取库存
    products.value = [...result]
    productsError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    if (products.value.length === 0) {
      productsError.value = getAdminErrorMessage(error, '商品列表加载失败，请稍后重试')
    }
  } finally {
    if (token.isLatest()) productsLoading.value = false
  }
}

function retryProducts(): void {
  void loadProducts()
}

async function handlePageRefresh(): Promise<void> {
  if (productsError.value) {
    await loadProducts()
  }
  if (activeTab.value === 'slots') {
    await slotTabRef.value?.refresh()
  } else if (activeTab.value === 'sku-daily') {
    await skuDailyTabRef.value?.refresh()
  } else {
    await inventoryTabRef.value?.refresh()
  }
}

usePageRefresh(() => handlePageRefresh())

void loadProducts()

onBeforeUnmount(() => {
  productGate.cancel()
})
</script>

<template>
  <div class="page-stack capacity-page">
    <PageHeader
      title="产能与库存"
      description="维护履约时段容量、SKU 每日制作能力与可售库存。所有修改会直接影响顾客端可预约名额和可购买数量，请先核对影响范围再确认。"
    >
      <template #actions>
        <span class="tz-chip">
          <el-icon :size="14"><Clock /></el-icon>
          业务日期按 Asia/Shanghai 计算
        </span>
      </template>
    </PageHeader>

    <el-tabs v-model="activeTab" class="capacity-tabs">
      <el-tab-pane name="slots">
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Calendar /></el-icon>
            履约时段容量
          </span>
        </template>
        <SlotCapacityTab ref="slotTabRef" />
      </el-tab-pane>

      <el-tab-pane name="sku-daily" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Timer /></el-icon>
            SKU 每日制作能力
          </span>
        </template>
        <SkuDailyCapacityTab
          ref="skuDailyTabRef"
          :products="products"
          :products-loading="productsLoading"
          :products-error="productsError"
          @retry-products="retryProducts"
        />
      </el-tab-pane>

      <el-tab-pane name="inventory" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Box /></el-icon>
            可售库存
          </span>
        </template>
        <InventoryTab
          ref="inventoryTabRef"
          :products="products"
          :products-loading="productsLoading"
          :products-error="productsError"
          @retry-products="retryProducts"
        />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.tz-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-soft);
  font-size: 12.5px;
  line-height: 1.5;
  white-space: nowrap;
}

.capacity-tabs :deep(.el-tabs__header) {
  margin: 0;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  padding: 0 12px;
}

.capacity-tabs :deep(.el-tabs__nav-wrap::after) {
  display: none;
}

.capacity-tabs :deep(.el-tabs__item) {
  height: 50px;
  line-height: 50px;
  font-size: 14px;
  color: var(--text-soft);
}

.capacity-tabs :deep(.el-tabs__item.is-active) {
  color: var(--brand-dark);
  font-weight: 650;
}

.capacity-tabs :deep(.el-tabs__active-bar) {
  height: 3px;
  border-radius: 3px 3px 0 0;
  background-color: var(--brand);
}

.capacity-tabs :deep(.el-tabs__content) {
  padding-top: 12px;
  overflow: visible;
}

.tab-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

@media (max-width: 640px) {
  .capacity-tabs :deep(.el-tabs__header) {
    padding: 0 4px;
    overflow-x: auto;
  }
  .capacity-tabs :deep(.el-tabs__nav-wrap) {
    min-width: max-content;
  }
  .capacity-tabs :deep(.el-tabs__item) {
    height: 46px;
    line-height: 46px;
    padding: 0 10px;
    font-size: 13px;
  }
}
</style>

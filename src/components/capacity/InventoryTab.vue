<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Box, EditPen, Refresh } from '@element-plus/icons-vue'
import type { Inventory, Product } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import InventoryDialog from '@/components/capacity/InventoryDialog.vue'
import { fetchInventory } from '@/services/capacityService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import {
  inventoryOccupied,
  inventoryRemaining,
  type InventorySkuInfo,
} from '@/utils/capacity'

const props = defineProps<{
  products: Product[]
  productsLoading: boolean
  productsError: string
}>()

const emit = defineEmits<{
  'retry-products': []
}>()

interface TrackedEntry {
  info: InventorySkuInfo
  inventory: Inventory
}

const gate = createLatestGate()

const tracked = ref<TrackedEntry[]>([])
const untracked = ref<InventorySkuInfo[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const inlineError = ref('')

const dialogVisible = ref(false)
const editingInfo = ref<InventorySkuInfo | null>(null)
const editingInventory = ref<Inventory | null>(null)

const skuInfos = computed<InventorySkuInfo[]>(() => {
  const list: InventorySkuInfo[] = []
  for (const product of props.products) {
    for (const sku of product.skus) {
      list.push({
        skuId: sku.id,
        productName: product.name,
        specLabel: sku.specLabel,
        code: sku.code,
        trackInventory:
          typeof sku.trackInventory === 'boolean' ? sku.trackInventory : undefined,
      })
    }
  }
  return list
})

const busy = computed(() => loading.value || (props.productsLoading && !loaded.value))

function applyInventory(inventory: Inventory): void {
  tracked.value = tracked.value.map((entry) =>
    entry.info.skuId === inventory.skuId ? { ...entry, inventory } : entry,
  )
}

async function loadInventories(mode: 'reset' | 'refresh' = 'reset'): Promise<void> {
  if (props.productsError) {
    // 商品列表加载失败时不猜测哪些 SKU 有库存，显示商品错误与重试入口
    if (mode === 'reset') {
      tracked.value = []
      untracked.value = []
      loaded.value = false
      errorMessage.value = ''
    }
    return
  }
  if (skuInfos.value.length === 0) {
    if (!props.productsLoading) {
      tracked.value = []
      untracked.value = []
      loaded.value = true
      errorMessage.value = ''
      inlineError.value = ''
    }
    return
  }

  const infos = skuInfos.value
  // 后端商品接口已返回 trackInventory：明确未启用库存管理的 SKU 直接归入“使用制作产能”，
  // 不再逐个请求库存接口产生无意义的 404；旧接口未返回该字段时仍按原方式探测兜底。
  const knownUntracked = infos.filter((info) => info.trackInventory === false)
  const probeInfos = infos.filter((info) => info.trackInventory !== false)
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    loaded.value = false
    tracked.value = []
    untracked.value = []
    errorMessage.value = ''
    inlineError.value = ''
  }

  if (probeInfos.length === 0) {
    tracked.value = []
    untracked.value = knownUntracked
    loaded.value = true
    errorMessage.value = ''
    inlineError.value = ''
    if (token.isLatest()) loading.value = false
    return
  }

  try {
    const results = await Promise.allSettled(
      probeInfos.map(async (info) => ({
        info,
        inventory: await fetchInventory(info.skuId, token.signal),
      })),
    )
    if (!token.isLatest()) return

    const ok: TrackedEntry[] = []
    const notTracked: InventorySkuInfo[] = [...knownUntracked]
    const failures: string[] = []

    results.forEach((result, index) => {
      const info = probeInfos[index]!
      if (result.status === 'fulfilled') {
        ok.push({ info, inventory: result.value.inventory })
        return
      }
      const reason: unknown = result.reason
      if (isAbortedError(reason)) return
      if (isAdminApiError(reason) && reason.code === 'NOT_FOUND') {
        if (info.trackInventory === true) {
          // 明确启用库存管理却没有库存记录：提示异常而不是悄悄归类为制作产能
          failures.push(
            `${info.productName} · ${info.specLabel}：已启用库存管理但未返回库存记录，请在商品页重新保存该 SKU 或刷新后重试`,
          )
        } else {
          // 旧接口未返回 trackInventory 时：404 视为不跟踪库存，不作为整页故障
          notTracked.push(info)
        }
        return
      }
      if (isAdminApiError(reason) && reason.code === 'UNAUTHORIZED') return
      failures.push(
        `${info.productName} · ${info.specLabel}：${getAdminErrorMessage(reason, '读取库存失败')}`,
      )
    })

    if (failures.length > 0 && ok.length === 0 && notTracked.length === 0) {
      if (mode === 'reset' || !loaded.value) {
        tracked.value = []
        untracked.value = []
        loaded.value = false
        errorMessage.value = failures[0]!
      } else {
        inlineError.value = `刷新库存失败：${failures[0]}`
      }
      return
    }

    tracked.value = ok
    untracked.value = notTracked
    loaded.value = true
    errorMessage.value = ''
    inlineError.value =
      failures.length > 0 ? `部分 SKU 库存读取失败：${failures.join('；')}` : ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '库存加载失败，请稍后重试')
    if (mode === 'reset' || !loaded.value) {
      tracked.value = []
      untracked.value = []
      loaded.value = false
      errorMessage.value = message
    } else {
      inlineError.value = message
    }
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function retryProducts(): void {
  emit('retry-products')
}

function manualRefresh(): void {
  if (props.productsError) {
    emit('retry-products')
    return
  }
  if (props.productsLoading && props.products.length === 0) return
  void loadInventories(loaded.value ? 'refresh' : 'reset')
}

function openDialog(entry: TrackedEntry): void {
  editingInfo.value = entry.info
  editingInventory.value = entry.inventory
  dialogVisible.value = true
}

function handleRefreshed(inventory: Inventory): void {
  applyInventory(inventory)
  if (editingInfo.value?.skuId === inventory.skuId) {
    editingInventory.value = inventory
  }
}

function handleSaved(updated: Inventory): void {
  applyInventory(updated)
  ElMessage.success('库存已更新，正在重新获取最新数据')
  // 成功后重新读取 GET /admin/inventory/{skuId}，不使用本地减法推算
  void loadInventories('refresh')
}

function refresh(): Promise<void> {
  if (props.productsError) {
    emit('retry-products')
    return Promise.resolve()
  }
  return loadInventories(loaded.value ? 'refresh' : 'reset')
}

defineExpose({ refresh })

// 商品列表加载/重试成功后读取库存；父页面重试商品会替换 products 引用
watch(
  () => props.products,
  (list) => {
    if (props.productsError) return
    if (list.length > 0 && !loading.value) {
      void loadInventories(loaded.value ? 'refresh' : 'reset')
    } else if (list.length === 0 && !props.productsLoading) {
      void loadInventories('reset')
    }
  },
  { immediate: true },
)

watch(
  () => props.productsError,
  (message) => {
    if (message) {
      gate.cancel()
      loading.value = false
      tracked.value = []
      untracked.value = []
      loaded.value = false
    }
  },
)

onBeforeUnmount(() => {
  gate.cancel()
})
</script>

<template>
  <div class="tab-stack">
    <div class="inv-toolbar">
      <p class="inv-toolbar__hint">
        库存数据实时读取自 GET /admin/inventory/{skuId}。后台商品接口已返回 trackInventory：启用库存管理的 SKU 显示库存卡片；未启用库存管理的 SKU 归入「使用制作产能」，不逐个发起库存探测；旧接口未返回该字段时仍逐个读取并按 404 业务提示兜底。
      </p>
      <el-button
        :icon="Refresh"
        :loading="loading && loaded"
        :disabled="busy && !loaded"
        @click="manualRefresh"
      >
        刷新库存
      </el-button>
    </div>

    <!-- 商品列表本身加载失败 -->
    <div v-if="productsError && !loaded" class="panel error-panel">
      <ErrorState
        title="商品列表加载失败，暂时无法读取 SKU 库存"
        :message="productsError"
        retry-label="重新加载商品"
        @retry="retryProducts"
      />
    </div>

    <!-- 加载骨架 -->
    <div
      v-else-if="busy && !loaded"
      class="inv-grid"
      aria-busy="true"
      aria-live="polite"
    >
      <span class="sr-only">正在读取 SKU 库存…</span>
      <div v-for="index in 2" :key="index" class="panel skeleton-card" aria-hidden="true">
        <el-skeleton animated :rows="4" />
      </div>
    </div>

    <!-- 加载失败 -->
    <div v-else-if="errorMessage && !loaded" class="panel error-panel">
      <ErrorState
        title="库存读取失败"
        :message="errorMessage"
        retry-label="重新读取库存"
        @retry="manualRefresh"
      />
    </div>

    <template v-else>
      <ErrorState
        v-if="inlineError"
        title="刷新库存未完全成功，当前显示的是可用数据"
        :message="inlineError"
        retry-label="重试刷新"
        @retry="manualRefresh"
      />

      <template v-if="loaded">
        <!-- 使用库存管理的 SKU 卡片 -->
        <section v-if="tracked.length > 0" class="tracked-section" aria-label="使用库存管理的 SKU">
          <div class="section-head">
            <h3 class="section-head__title">
              使用库存管理的 SKU
              <span class="count-chip">{{ tracked.length }}</span>
            </h3>
            <span class="section-head__hint">调低库存不得低于「已预占 + 已售出」；提交前需二次确认</span>
          </div>

          <div class="inv-grid">
            <article
              v-for="entry in tracked"
              :key="entry.info.skuId"
              class="inv-card panel"
              :aria-label="`${entry.info.productName} ${entry.info.specLabel} 库存`"
            >
              <header class="inv-card__head">
                <div class="inv-card__icon" aria-hidden="true">
                  <el-icon :size="20"><Box /></el-icon>
                </div>
                <div class="inv-card__title">
                  <h4>{{ entry.info.productName }} · {{ entry.info.specLabel }}</h4>
                  <p class="mono">{{ entry.info.code }} · {{ entry.info.skuId }}</p>
                </div>
                <el-button
                  type="primary"
                  plain
                  size="small"
                  :icon="EditPen"
                  @click="openDialog(entry)"
                >
                  调整库存
                </el-button>
              </header>

              <div class="inv-stats">
                <div class="inv-stat">
                  <span class="inv-stat__key">库存总量</span>
                  <strong class="inv-stat__val num">{{ entry.inventory.stockQuantity }}</strong>
                </div>
                <div class="inv-stat">
                  <span class="inv-stat__key">已预占</span>
                  <strong class="inv-stat__val num">{{ entry.inventory.reservedQuantity }}</strong>
                </div>
                <div class="inv-stat">
                  <span class="inv-stat__key">已售出</span>
                  <strong class="inv-stat__val num">{{ entry.inventory.soldQuantity }}</strong>
                </div>
                <div class="inv-stat inv-stat--remaining">
                  <span class="inv-stat__key">剩余可售</span>
                  <strong class="inv-stat__val num">
                    {{ inventoryRemaining(entry.inventory) }}
                  </strong>
                </div>
              </div>

              <p class="inv-card__note">
                剩余可售 = max(0, 库存总量 − 已预占 − 已售出)。当前已预占 + 已售出 =
                <strong class="num">{{ inventoryOccupied(entry.inventory) }}</strong>，库存总量不能低于该值。
              </p>
            </article>
          </div>
        </section>

        <!-- 不跟踪库存的 SKU -->
        <section
          v-if="untracked.length > 0 || tracked.length === 0"
          class="panel untracked-panel"
          aria-label="使用制作产能的 SKU"
        >
          <div class="untracked-panel__head">
            <h3 class="untracked-panel__title">使用制作产能而非库存的 SKU</h3>
            <span class="untracked-panel__hint">trackInventory 未启用或后端未返回库存记录，并非页面故障</span>
          </div>
          <p class="untracked-panel__lead">
            <template v-if="tracked.length === 0">
              当前没有使用库存管理的 SKU。以下 SKU 均使用制作产能而非库存，请到「SKU 日产能」维护制作上限。
            </template>
            <template v-else>
              以下 SKU 使用制作产能而非库存，不提供库存调整卡片；请到「SKU 日产能」维护制作上限。
            </template>
          </p>
          <ul v-if="untracked.length > 0" class="untracked-list">
            <li v-for="info in untracked" :key="info.skuId" class="untracked-item">
              <span class="untracked-item__name">{{ info.productName }} · {{ info.specLabel }}</span>
              <span class="untracked-item__code mono">{{ info.code }} · {{ info.skuId }}</span>
              <span class="untracked-item__tag">使用制作产能而非库存</span>
            </li>
          </ul>
          <p v-if="skuInfos.length === 0" class="untracked-panel__lead">
            后台商品列表中没有 SKU 记录，暂时无法读取库存。
          </p>
        </section>
      </template>
    </template>

    <InventoryDialog
      v-model="dialogVisible"
      :sku-info="editingInfo"
      :inventory="editingInventory"
      @saved="handleSaved"
      @refreshed="handleRefreshed"
    />
  </div>
</template>

<style scoped>
.tab-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.inv-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
}

.inv-toolbar__hint {
  flex: 1 1 320px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.error-panel {
  padding: 18px;
}

.skeleton-card {
  padding: 18px;
}

.tracked-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 0 2px;
}

.section-head__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14.5px;
  font-weight: 650;
  color: var(--text);
}

.count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--green-soft);
  color: var(--green-ink);
  font-size: 12px;
  font-weight: 650;
}

.section-head__hint {
  font-size: 12px;
  color: var(--text-soft);
}

.inv-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
}

.inv-card {
  padding: 14px 16px 13px;
}

.inv-card__head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.inv-card__icon {
  width: 40px;
  height: 40px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--green-soft);
  color: var(--green-ink);
  border: 1px solid var(--green-line);
}

.inv-card__title {
  flex: 1;
  min-width: 0;
}

.inv-card__title h4 {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.inv-card__title p {
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

.inv-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
}

.inv-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 10px;
  border-radius: 9px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  min-width: 0;
}

.inv-stat__key {
  font-size: 11.5px;
  color: var(--text-soft);
  white-space: nowrap;
}

.inv-stat__val {
  font-size: 19px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--text);
}

.inv-stat--remaining {
  background: var(--green-soft);
  border-color: var(--green-line);
}

.inv-stat--remaining .inv-stat__val {
  color: var(--green-ink);
}

.inv-card__note {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
}

.inv-card__note strong {
  color: var(--text-regular);
}

.untracked-panel {
  padding: 14px 16px 15px;
  background: var(--surface-muted);
}

.untracked-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.untracked-panel__title {
  font-size: 14px;
  font-weight: 650;
  color: var(--text-regular);
}

.untracked-panel__hint {
  font-size: 12px;
  color: var(--text-soft);
}

.untracked-panel__lead {
  margin-top: 5px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.untracked-list {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.untracked-item {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--line-soft);
  font-size: 12.5px;
  line-height: 1.55;
}

.untracked-item__name {
  font-weight: 600;
  color: var(--text-regular);
}

.untracked-item__code {
  font-size: 11.5px;
  color: var(--text-soft);
}

.untracked-item__tag {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--info-bg);
  border: 1px solid var(--info-line);
  color: var(--info-ink);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

@media (max-width: 1000px) {
  .inv-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 520px) {
  .inv-card {
    padding: 12px;
  }
  .inv-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .inv-card__head {
    flex-wrap: wrap;
  }
  .inv-card__head .el-button {
    margin-left: 50px;
  }
  .untracked-item__tag {
    margin-left: 0;
  }
}
</style>

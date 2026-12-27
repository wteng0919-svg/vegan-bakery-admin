<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import type { Product, ProductSku } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import ProductCard from '@/components/products/ProductCard.vue'
import ProductEditDialog from '@/components/products/ProductEditDialog.vue'
import SkuEditDialog from '@/components/products/SkuEditDialog.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'
import {
  fetchAdminProducts,
  updateAdminProduct,
  updateAdminSku,
} from '@/services/catalogService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { showErrorToast } from '@/utils/feedback'

const gate = createLatestGate()

const products = ref<Product[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const inlineError = ref('')

const busyProductId = ref<string | null>(null)
const busySkuId = ref<string | null>(null)

const productDialogVisible = ref(false)
const editingProduct = ref<Product | null>(null)

const skuDialogVisible = ref(false)
const editingSkuProduct = ref<Product | null>(null)
const editingSku = ref<ProductSku | null>(null)

const productCount = computed(() => products.value.length)
const activeProductCount = computed(
  () => products.value.filter((product) => Boolean(product.isActive)).length,
)
const skuCount = computed(() =>
  products.value.reduce((sum, product) => sum + product.skus.length, 0),
)
const activeSkuCount = computed(() =>
  products.value.reduce(
    (sum, product) => sum + product.skus.filter((sku) => Boolean(sku.isActive)).length,
    0,
  ),
)

type LoadMode = 'reset' | 'refresh'

async function loadProducts(mode: LoadMode = 'refresh'): Promise<void> {
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    loaded.value = false
    products.value = []
    errorMessage.value = ''
    inlineError.value = ''
  }
  try {
    const result = await fetchAdminProducts(token.signal)
    if (!token.isLatest()) return
    products.value = result
    loaded.value = true
    errorMessage.value = ''
    inlineError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '商品列表加载失败，请稍后重试')
    if (mode === 'reset' || !loaded.value) {
      products.value = []
      loaded.value = false
      errorMessage.value = message
    } else {
      inlineError.value = message
    }
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function manualRefresh(): void {
  void loadProducts(products.value.length > 0 ? 'refresh' : 'reset')
}

function replaceProduct(updated: Product): void {
  const exists = products.value.some((product) => product.id === updated.id)
  if (!exists) {
    void loadProducts('refresh')
    return
  }
  products.value = products.value.map((product) =>
    product.id === updated.id ? updated : product,
  )
}

function openProductDialog(product: Product): void {
  editingProduct.value = product
  productDialogVisible.value = true
}

function openSkuDialog(product: Product, sku: ProductSku): void {
  editingSkuProduct.value = product
  editingSku.value = sku
  skuDialogVisible.value = true
}

function handleProductSaved(updated: Product): void {
  replaceProduct(updated)
  ElMessage.success(`「${updated.name}」商品信息已更新`)
}

function handleSkuSaved(updated: Product): void {
  replaceProduct(updated)
  ElMessage.success('SKU 已更新')
}

async function handleToggleProduct(product: Product, nextActive: boolean): Promise<void> {
  if (busyProductId.value) return
  const turningOn = nextActive
  try {
    await ElMessageBox.confirm(
      turningOn
        ? `重新上架「${product.name}」后，商品会在已配置的销售通道中重新展示。各 SKU 是否可售仍由它们各自的上下架状态决定；若全部 SKU 已下架，顾客端仍无法购买。`
        : `下架「${product.name}」后，该商品及其全部 SKU 将在顾客端列表与详情中不可见、不可购买。商品和 SKU 记录不会被删除，历史订单快照也不受影响；各 SKU 的上下架状态保持不变。`,
      turningOn ? `确认重新上架「${product.name}」？` : `确认下架「${product.name}」？`,
      {
        confirmButtonText: turningOn ? '确认重新上架' : '确认下架商品',
        cancelButtonText: '取消',
        type: turningOn ? 'info' : 'warning',
        distinguishCancelAndClose: true,
      },
    )
  } catch {
    return
  }

  busyProductId.value = product.id
  try {
    // 成功后直接使用后端返回的 ProductOut 替换列表项
    const updated = await updateAdminProduct(product.id, { isActive: nextActive })
    replaceProduct(updated)
    const isNowActive = Boolean(updated.isActive)
    ElMessage.success(isNowActive ? `「${updated.name}」已重新上架` : `「${updated.name}」已下架`)
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(
        getAdminErrorMessage(error, '商品上下架没有成功，状态未改变，请稍后重试'),
      )
    }
  } finally {
    busyProductId.value = null
  }
}

async function handleToggleSku(
  product: Product,
  sku: ProductSku,
  nextActive: boolean,
): Promise<void> {
  if (busySkuId.value) return
  const turningOn = nextActive
  try {
    await ElMessageBox.confirm(
      turningOn
        ? `重新上架后，在商品处于上架状态且销售通道、履约方式匹配时，顾客可以重新选择并购买「${product.name} · ${sku.specLabel}」。商品本身与其他 SKU 不受影响。`
        : `下架后，顾客端将无法选择「${product.name} · ${sku.specLabel}」。商品本身和其他 SKU 不受影响，记录不会被删除，历史订单快照保持不变。`,
      turningOn
        ? `确认重新上架 SKU「${sku.specLabel}」？`
        : `确认下架 SKU「${sku.specLabel}」？`,
      {
        confirmButtonText: turningOn ? '确认上架 SKU' : '确认下架 SKU',
        cancelButtonText: '取消',
        type: turningOn ? 'info' : 'warning',
        distinguishCancelAndClose: true,
      },
    )
  } catch {
    return
  }

  busySkuId.value = sku.id
  try {
    const updated = await updateAdminSku(sku.id, { isActive: nextActive })
    replaceProduct(updated)
    const updatedSku = updated.skus.find((item) => item.id === sku.id)
    const isNowActive = updatedSku ? Boolean(updatedSku.isActive) : nextActive
    ElMessage.success(
      isNowActive
        ? `SKU「${sku.specLabel}」已重新上架`
        : `SKU「${sku.specLabel}」已下架`,
    )
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(
        getAdminErrorMessage(error, 'SKU 上下架没有成功，状态未改变，请稍后重试'),
      )
    }
  } finally {
    busySkuId.value = null
  }
}

usePageRefresh(() => loadProducts(products.value.length > 0 ? 'refresh' : 'reset'))

void loadProducts('reset')

onBeforeUnmount(() => {
  gate.cancel()
})
</script>

<template>
  <div class="page-stack products-page">
    <PageHeader
      title="商品与 SKU 管理"
      description="查看已有商品与 SKU，维护基础信息、上下架、价格、限购、履约方式与销售通道。"
    >
      <template #actions>
        <el-button :icon="Refresh" :loading="loading && loaded" @click="manualRefresh">
          刷新商品
        </el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon>
      <template #title>
        当前版本支持已有商品和 SKU 的编辑与上下架，新增商品及图片上传待后端扩展。
      </template>
      商品图使用本地演示插画；配料、过敏原、亮点与定制项为只读展示。所有保存操作调用真实 PATCH 接口，并以后端返回值为准。
    </el-alert>

    <!-- 初次加载骨架 -->
    <div v-if="loading && !loaded" class="products-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载商品与 SKU…</span>
      <div v-for="index in 3" :key="index" class="panel skeleton-card" aria-hidden="true">
        <el-skeleton animated :rows="4" />
      </div>
    </div>

    <!-- 加载失败 -->
    <div v-else-if="errorMessage && !loaded" class="panel error-panel">
      <ErrorState
        title="商品列表加载失败"
        :message="errorMessage"
        retry-label="重新加载商品"
        @retry="manualRefresh"
      />
    </div>

    <template v-else>
      <ErrorState
        v-if="inlineError"
        title="刷新商品失败，当前显示的是上次获取的结果"
        :message="inlineError"
        retry-label="重试刷新"
        @retry="manualRefresh"
      />

      <div v-if="loaded" class="summary-bar">
        <span class="summary-bar__text num">
          共 {{ productCount }} 个商品（{{ activeProductCount }} 个上架）· {{ skuCount }} 个 SKU（{{ activeSkuCount }} 个销售中）
        </span>
        <span class="summary-bar__hint">下架只影响顾客端可售状态，不删除任何记录</span>
      </div>

      <div v-if="loaded && products.length === 0" class="panel empty-panel">
        <el-empty description="后台暂时没有商品记录。新增商品待后端扩展，可先刷新列表确认。">
          <el-button :icon="Refresh" :loading="loading" @click="manualRefresh">刷新商品</el-button>
        </el-empty>
      </div>

      <div v-else-if="loaded" class="products-list" :class="{ 'is-refreshing': loading }">
        <ProductCard
          v-for="product in products"
          :key="product.id"
          :product="product"
          :busy-product="busyProductId === product.id"
          :busy-sku-id="busySkuId"
          @edit-product="openProductDialog"
          @edit-sku="openSkuDialog"
          @toggle-product="handleToggleProduct"
          @toggle-sku="handleToggleSku"
        />
      </div>
    </template>

    <ProductEditDialog
      v-model="productDialogVisible"
      :product="editingProduct"
      @saved="handleProductSaved"
    />
    <SkuEditDialog
      v-model="skuDialogVisible"
      :product="editingSkuProduct"
      :sku="editingSku"
      @saved="handleSkuSaved"
    />
  </div>
</template>

<style scoped>
.products-page {
  gap: 14px;
}

.products-skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skeleton-card {
  padding: 20px;
}

.error-panel {
  padding: 18px;
}

.summary-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 14px;
  padding: 0 2px;
  font-size: 12.5px;
  color: var(--text-soft);
}

.summary-bar__text {
  color: var(--text-regular);
  font-weight: 600;
}

.products-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  transition: opacity 0.15s ease;
}

.products-list.is-refreshing {
  opacity: 0.72;
}

.empty-panel {
  padding: 20px 16px 26px;
}

@media (max-width: 640px) {
  .summary-bar__hint {
    display: none;
  }
}
</style>

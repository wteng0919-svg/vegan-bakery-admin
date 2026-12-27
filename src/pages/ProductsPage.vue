<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh } from '@element-plus/icons-vue'
import type {
  AdminCategory,
  AdminProductImage,
  CustomizationOption,
  Product,
  ProductSku,
} from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import CustomizationEditorDialog from '@/components/products/CustomizationEditorDialog.vue'
import ProductCard from '@/components/products/ProductCard.vue'
import ProductCreateDialog from '@/components/products/ProductCreateDialog.vue'
import ProductEditDialog from '@/components/products/ProductEditDialog.vue'
import ProductImagesDialog from '@/components/products/ProductImagesDialog.vue'
import SkuCreateDialog from '@/components/products/SkuCreateDialog.vue'
import SkuEditDialog from '@/components/products/SkuEditDialog.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'
import {
  fetchAdminCategories,
  fetchAdminProducts,
  updateAdminProduct,
  updateAdminSku,
} from '@/services/catalogService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { buildProductReadiness, buildSkuNextStepHint } from '@/utils/catalog'
import { showErrorToast } from '@/utils/feedback'

const productGate = createLatestGate()
const categoryGate = createLatestGate()

const products = ref<Product[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const inlineError = ref('')

const categories = ref<AdminCategory[]>([])
const categoriesLoading = ref(false)
const categoriesLoaded = ref(false)
const categoriesError = ref('')

const busyProductId = ref<string | null>(null)
const busySkuId = ref<string | null>(null)
const nextStepHint = ref('')

const createDialogVisible = ref(false)

const productDialogVisible = ref(false)
const editingProduct = ref<Product | null>(null)

const skuCreateVisible = ref(false)
const creatingSkuProduct = ref<Product | null>(null)

const skuDialogVisible = ref(false)
const editingSkuProduct = ref<Product | null>(null)
const editingSku = ref<ProductSku | null>(null)

const customizationVisible = ref(false)
const customizationProduct = ref<Product | null>(null)
const customizationSku = ref<ProductSku | null>(null)

const imagesVisible = ref(false)
const imageProduct = ref<Product | null>(null)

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

function sortProducts(list: Product[]): Product[] {
  return [...list].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id),
  )
}

function sortCategories(list: AdminCategory[]): AdminCategory[] {
  return [...list].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  )
}

type LoadMode = 'reset' | 'refresh'

async function loadProducts(mode: LoadMode = 'refresh'): Promise<void> {
  const token = productGate.begin()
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
    products.value = sortProducts(result)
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

async function loadCategories(options: { silent?: boolean } = {}): Promise<void> {
  const token = categoryGate.begin()
  categoriesLoading.value = true
  if (!options.silent) categoriesError.value = ''
  try {
    const result = await fetchAdminCategories(token.signal)
    if (!token.isLatest()) return
    categories.value = sortCategories(result)
    categoriesLoaded.value = true
    categoriesError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '分类列表加载失败，请稍后重试')
    if (!options.silent || categories.value.length === 0) {
      categoriesError.value = message
    } else {
      showErrorToast(`刷新分类失败：${message}`)
    }
  } finally {
    if (token.isLatest()) categoriesLoading.value = false
  }
}

function retryCategories(): void {
  void loadCategories()
}

function ensureCategoriesLoaded(): void {
  if (!categoriesLoaded.value || categoriesError.value) {
    void loadCategories()
  }
}

function manualRefresh(): void {
  void loadProducts(products.value.length > 0 ? 'refresh' : 'reset')
  void loadCategories(categoriesLoaded.value && !categoriesError.value ? { silent: true } : {})
}

/** 以后端返回的完整商品为准，替换或加入列表，并同步当前打开的弹窗引用 */
function upsertProduct(updated: Product): void {
  const exists = products.value.some((product) => product.id === updated.id)
  products.value = sortProducts(
    exists
      ? products.value.map((product) => (product.id === updated.id ? updated : product))
      : [...products.value, updated],
  )
  if (editingProduct.value?.id === updated.id) editingProduct.value = updated
  if (creatingSkuProduct.value?.id === updated.id) creatingSkuProduct.value = updated
  if (editingSkuProduct.value?.id === updated.id) editingSkuProduct.value = updated
  if (customizationProduct.value?.id === updated.id) customizationProduct.value = updated
  if (imageProduct.value?.id === updated.id) imageProduct.value = updated
  if (editingSku.value) {
    const latestSku = updated.skus.find((sku) => sku.id === editingSku.value?.id)
    if (latestSku) editingSku.value = latestSku
  }
  if (customizationSku.value) {
    const latestSku = updated.skus.find((sku) => sku.id === customizationSku.value?.id)
    if (latestSku) customizationSku.value = latestSku
  }
}

/** 图片上传 / 改主图 / 排序后，用后端最新图片列表同步商品卡与弹窗数据 */
function applyImagesToProduct(productId: string, images: AdminProductImage[]): void {
  const primary = images.find((image) => image.isPrimary) ?? images[0] ?? null
  const primaryUrl = primary?.url ?? null
  const apply = (product: Product): Product => ({
    ...product,
    images: images.map((image) => ({ ...image })),
    imageUrl: primaryUrl,
    skus: product.skus.map((sku) => ({ ...sku, imageUrl: primaryUrl })),
  })
  const target = products.value.find((product) => product.id === productId)
  if (target) {
    products.value = sortProducts(
      products.value.map((product) => (product.id === productId ? apply(product) : product)),
    )
  }
  if (imageProduct.value?.id === productId) imageProduct.value = apply(imageProduct.value)
  if (editingProduct.value?.id === productId) editingProduct.value = apply(editingProduct.value)
}

function latestProductById(productId: string): Product | null {
  return products.value.find((product) => product.id === productId) ?? null
}

/* ----------------------------- 打开弹窗 ----------------------------- */

function openCreateProductDialog(): void {
  ensureCategoriesLoaded()
  createDialogVisible.value = true
}

function openProductDialog(product: Product): void {
  ensureCategoriesLoaded()
  editingProduct.value = product
  productDialogVisible.value = true
}

function openSkuCreateDialog(product: Product): void {
  creatingSkuProduct.value = product
  skuCreateVisible.value = true
}

function openSkuDialog(product: Product, sku: ProductSku): void {
  editingSkuProduct.value = product
  editingSku.value = sku
  skuDialogVisible.value = true
}

function openCustomizationDialog(product: Product, sku: ProductSku): void {
  customizationProduct.value = product
  customizationSku.value = sku
  customizationVisible.value = true
}

function openImagesDialog(product: Product): void {
  imageProduct.value = product
  imagesVisible.value = true
}

/* ----------------------------- 保存回调 ----------------------------- */

function handleProductCreated(created: Product): void {
  upsertProduct(created)
  void loadCategories({ silent: true })
  nextStepHint.value =
    created.skus.length > 0
      ? `商品「${created.name}」已保存为下架草稿（含首个 SKU）。请在同一张商品卡继续检查定制项与图片，准备好后再明确上架。`
      : `商品「${created.name}」已保存为无 SKU 草稿。请在同一张商品卡点击「新增 SKU」「定制项」「管理图片」，准备好后再明确上架。`
  ElMessage.success(`商品草稿「${created.name}」已保存`)
}

function handleProductSaved(updated: Product): void {
  upsertProduct(updated)
  void loadCategories({ silent: true })
  ElMessage.success(`「${updated.name}」商品信息已更新`)
}

function handleEditManageImages(product: Product): void {
  productDialogVisible.value = false
  const latest = latestProductById(product.id) ?? product
  openImagesDialog(latest)
}

function handleSkuCreated(updated: Product, createdSku: ProductSku | null): void {
  upsertProduct(updated)
  if (createdSku) {
    nextStepHint.value = buildSkuNextStepHint(updated, createdSku)
    ElMessage.success(`SKU「${createdSku.specLabel}」已新增`)
  } else {
    ElMessage.success('SKU 已新增')
  }
}

function handleSkuSaved(
  updated: Product,
  skuId: string,
  trackInventoryChanged: boolean,
): void {
  upsertProduct(updated)
  const sku = updated.skus.find((item) => item.id === skuId)
  if (trackInventoryChanged && sku) {
    nextStepHint.value = buildSkuNextStepHint(updated, sku)
    ElMessage.success(`SKU「${sku.specLabel}」已更新，库存管理方式已变更`)
  } else {
    ElMessage.success('SKU 已更新')
  }
}

function handleSkuEditToCustomizations(product: Product, sku: ProductSku): void {
  skuDialogVisible.value = false
  const latestProduct = latestProductById(product.id) ?? product
  const latestSku = latestProduct.skus.find((item) => item.id === sku.id) ?? sku
  openCustomizationDialog(latestProduct, latestSku)
}

function handleCustomizationSaved(skuId: string, options: CustomizationOption[]): void {
  const target = products.value.find((product) =>
    product.skus.some((sku) => sku.id === skuId),
  )
  if (!target) {
    void loadProducts('refresh')
    ElMessage.success('定制模板已保存')
    return
  }
  const copied = options.map((option) => ({
    ...option,
    choices: option.choices ? option.choices.map((choice) => ({ ...choice })) : option.choices,
  }))
  const next: Product = {
    ...target,
    skus: target.skus.map((sku) =>
      sku.id === skuId ? { ...sku, customizations: copied } : sku,
    ),
  }
  upsertProduct(next)
  ElMessage.success('定制模板已保存，新规则将用于顾客端后续试算/新报价，不影响历史订单快照')
}

function handleImagesChanged(images: AdminProductImage[]): void {
  const productId = imageProduct.value?.id
  if (!productId) return
  applyImagesToProduct(productId, images)
}

function handleImageProductUpdated(updated: Product): void {
  upsertProduct(updated)
}

/* ----------------------------- 上下架 ----------------------------- */

async function handleToggleProduct(product: Product, nextActive: boolean): Promise<void> {
  if (busyProductId.value) return
  const turningOn = nextActive
  const latest = latestProductById(product.id) ?? product
  const readiness = buildProductReadiness(latest, categories.value)

  let confirmMessage = ''
  if (turningOn) {
    const checks = readiness.items
      .map(
        (item) =>
          `${item.ok ? '✓' : item.blocking ? '✗' : '!'} ${item.detail}`,
      )
      .join('；')
    const blockerPart =
      readiness.blockers.length > 0
        ? `。前端检查发现阻塞项：${readiness.blockers.join('；')}。仍可提交由后端做最终校验；若后端拒绝，会显示真实原因且开关状态保持不变`
        : '。前端准备检查通过，最终以后端校验为准'
    confirmMessage = `即将上架「${latest.name}」。上架后商品会在已配置的销售通道中展示；各 SKU 是否可售仍由它们各自的上下架状态决定。上架准备检查：${checks}${blockerPart}。`
  } else {
    confirmMessage = `下架「${latest.name}」后，该商品及其全部 SKU 将在顾客端列表与详情中不可见、不可购买。商品和 SKU 记录不会被删除，历史订单快照也不受影响；各 SKU 的上下架状态保持不变。`
  }

  try {
    await ElMessageBox.confirm(
      confirmMessage,
      turningOn ? `确认上架「${latest.name}」？` : `确认下架「${latest.name}」？`,
      {
        confirmButtonText: turningOn ? '确认提交上架' : '确认下架商品',
        cancelButtonText: '取消',
        type: turningOn ? (readiness.ready ? 'info' : 'warning') : 'warning',
        distinguishCancelAndClose: true,
      },
    )
  } catch {
    return
  }

  busyProductId.value = product.id
  try {
    // 成功后直接使用后端返回的 ProductOut 替换列表项；不做乐观更新
    const updated = await updateAdminProduct(product.id, { isActive: nextActive })
    upsertProduct(updated)
    const isNowActive = Boolean(updated.isActive)
    ElMessage.success(isNowActive ? `「${updated.name}」已上架` : `「${updated.name}」已下架`)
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
    upsertProduct(updated)
    const updatedSku = updated.skus.find((item) => item.id === sku.id)
    const isNowActive = updatedSku ? Boolean(updatedSku.isActive) : nextActive
    if (turningOn && updatedSku) {
      nextStepHint.value = buildSkuNextStepHint(updated, updatedSku)
    }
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

usePageRefresh(async () => {
  await Promise.all([
    loadProducts(products.value.length > 0 ? 'refresh' : 'reset'),
    loadCategories(categoriesLoaded.value && !categoriesError.value ? { silent: true } : {}),
  ])
})

void loadProducts('reset')
void loadCategories()

onBeforeUnmount(() => {
  productGate.cancel()
  categoryGate.cancel()
})
</script>

<template>
  <div class="page-stack products-page">
    <PageHeader
      title="商品与 SKU 管理"
      description="新建与编辑商品、维护 SKU、定制项和真实商品图片。新商品默认下架草稿，至少有一个启用的匹配 SKU 且分类启用后才能上架。"
    >
      <template #actions>
        <el-button :icon="Refresh" :loading="loading && loaded" @click="manualRefresh">
          刷新商品
        </el-button>
        <el-button type="primary" :icon="Plus" @click="openCreateProductDialog">
          新建商品
        </el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon>
      <template #title>
        新商品默认保存为下架草稿（允许暂时没有 SKU）；至少有一个启用的匹配 SKU 且所属分类启用后才能上架。
      </template>
      商品图片通过真实后端上传（开发与预览环境由 Vite 代理 <span class="mono">/media</span> 访问），未上传时使用品牌占位图；配料、过敏原、亮点、定制项与图片均可在对应入口维护，所有写操作以后端返回值为准。
    </el-alert>

    <el-alert
      v-if="nextStepHint"
      class="next-step-alert"
      type="success"
      show-icon
      closable
      @close="nextStepHint = ''"
    >
      <template #title>下一步</template>
      {{ nextStepHint }}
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
        <span class="summary-bar__hint">下架与草稿不删除任何记录；上架前请完成卡片上的准备检查</span>
      </div>

      <div v-if="loaded && products.length === 0" class="panel empty-panel">
        <el-empty description="后台暂时没有商品记录。点击「新建商品」保存第一个下架草稿，再逐步完善 SKU、定制项与图片。">
          <el-button type="primary" :icon="Plus" @click="openCreateProductDialog">新建商品</el-button>
          <el-button :icon="Refresh" :loading="loading" @click="manualRefresh">刷新商品</el-button>
        </el-empty>
      </div>

      <div v-else-if="loaded" class="products-list" :class="{ 'is-refreshing': loading }">
        <ProductCard
          v-for="product in products"
          :key="product.id"
          :product="product"
          :categories="categories"
          :busy-product="busyProductId === product.id"
          :busy-sku-id="busySkuId"
          @edit-product="openProductDialog"
          @create-sku="openSkuCreateDialog"
          @edit-sku="openSkuDialog"
          @edit-customizations="openCustomizationDialog"
          @manage-images="openImagesDialog"
          @toggle-product="handleToggleProduct"
          @toggle-sku="handleToggleSku"
        />
      </div>
    </template>

    <ProductCreateDialog
      v-model="createDialogVisible"
      :categories="categories"
      :categories-loading="categoriesLoading"
      :categories-error="categoriesError"
      @retry-categories="retryCategories"
      @created="handleProductCreated"
    />

    <ProductEditDialog
      v-model="productDialogVisible"
      :product="editingProduct"
      :categories="categories"
      :categories-loading="categoriesLoading"
      :categories-error="categoriesError"
      @retry-categories="retryCategories"
      @saved="handleProductSaved"
      @manage-images="handleEditManageImages"
    />

    <SkuCreateDialog
      v-model="skuCreateVisible"
      :product="creatingSkuProduct"
      @saved="handleSkuCreated"
    />

    <SkuEditDialog
      v-model="skuDialogVisible"
      :product="editingSkuProduct"
      :sku="editingSku"
      @saved="handleSkuSaved"
      @edit-customizations="handleSkuEditToCustomizations"
    />

    <CustomizationEditorDialog
      v-model="customizationVisible"
      :product="customizationProduct"
      :sku="customizationSku"
      @saved="handleCustomizationSaved"
    />

    <ProductImagesDialog
      v-model="imagesVisible"
      :product="imageProduct"
      @images-changed="handleImagesChanged"
      @product-updated="handleImageProductUpdated"
    />
  </div>
</template>

<style scoped>
.products-page {
  gap: 14px;
}

.next-step-alert :deep(.el-alert__description) {
  line-height: 1.65;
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

.empty-panel :deep(.el-empty__bottom) {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 640px) {
  .summary-bar__hint {
    display: none;
  }
}
</style>

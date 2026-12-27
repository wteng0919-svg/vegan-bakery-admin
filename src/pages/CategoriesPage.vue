<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { EditPen, Plus, Refresh } from '@element-plus/icons-vue'
import type { AdminCategory } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import StatusTag from '@/components/common/StatusTag.vue'
import CategoryFormDialog from '@/components/products/CategoryFormDialog.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'
import { fetchAdminCategories, updateAdminCategory } from '@/services/catalogService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { showErrorToast } from '@/utils/feedback'

const gate = createLatestGate()

const categories = ref<AdminCategory[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const inlineError = ref('')
const busyCategoryId = ref<string | null>(null)

const dialogVisible = ref(false)
const editingCategory = ref<AdminCategory | null>(null)

const activeCount = computed(() => categories.value.filter((category) => category.isActive).length)
const totalProductCount = computed(() =>
  categories.value.reduce((sum, category) => sum + (category.productCount ?? 0), 0),
)

function sortCategories(list: AdminCategory[]): AdminCategory[] {
  return [...list].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  )
}

type LoadMode = 'reset' | 'refresh'

async function loadCategories(mode: LoadMode = 'refresh'): Promise<void> {
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    loaded.value = false
    categories.value = []
    errorMessage.value = ''
    inlineError.value = ''
  }
  try {
    const result = await fetchAdminCategories(token.signal)
    if (!token.isLatest()) return
    categories.value = sortCategories(result)
    loaded.value = true
    errorMessage.value = ''
    inlineError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '分类列表加载失败，请稍后重试')
    if (mode === 'reset' || !loaded.value) {
      categories.value = []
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
  void loadCategories(categories.value.length > 0 ? 'refresh' : 'reset')
}

function openCreateDialog(): void {
  editingCategory.value = null
  dialogVisible.value = true
}

function openEditDialog(category: AdminCategory): void {
  editingCategory.value = category
  dialogVisible.value = true
}

function replaceCategory(updated: AdminCategory): void {
  const exists = categories.value.some((category) => category.id === updated.id)
  categories.value = sortCategories(
    exists
      ? categories.value.map((category) => (category.id === updated.id ? updated : category))
      : [...categories.value, updated],
  )
}

function handleSaved(category: AdminCategory, mode: 'create' | 'edit'): void {
  replaceCategory(category)
  ElMessage.success(
    mode === 'create' ? `分类「${category.name}」已创建` : `分类「${category.name}」已更新`,
  )
}

async function confirmDisable(category: AdminCategory): Promise<boolean> {
  try {
    await ElMessageBox.confirm(
      `停用分类「${category.name}」后：公共导航将不再展示该分类，该分类下的 ${category.productCount} 个商品也不会向顾客销售；分类记录、商品记录及历史订单数据都会保留，可随时重新启用。`,
      `确认停用分类「${category.name}」？`,
      {
        confirmButtonText: '确认停用分类',
        cancelButtonText: '取消',
        type: 'warning',
        distinguishCancelAndClose: true,
      },
    )
    return true
  } catch {
    return false
  }
}

async function handleToggle(category: AdminCategory, nextActive: boolean): Promise<void> {
  if (busyCategoryId.value) return
  if (!nextActive && !(await confirmDisable(category))) return

  busyCategoryId.value = category.id
  try {
    // 以后端返回的分类对象为准更新列表
    const updated = await updateAdminCategory(category.id, { isActive: nextActive })
    replaceCategory(updated)
    ElMessage.success(
      updated.isActive
        ? `分类「${updated.name}」已启用，公共导航将重新展示`
        : `分类「${updated.name}」已停用，其下 ${updated.productCount} 个商品不会向顾客销售`,
    )
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(
        getAdminErrorMessage(error, '分类启停没有成功，状态未改变，请稍后重试'),
      )
    }
  } finally {
    busyCategoryId.value = null
  }
}

function categoryStatusMeta(category: AdminCategory) {
  return category.isActive
    ? ({ label: '启用中', tone: 'success' } as const)
    : ({ label: '已停用', tone: 'muted' } as const)
}

usePageRefresh(() => loadCategories(categories.value.length > 0 ? 'refresh' : 'reset'))

void loadCategories('reset')

onBeforeUnmount(() => {
  gate.cancel()
})
</script>

<template>
  <div class="page-stack categories-page">
    <PageHeader
      title="商品分类"
      description="维护顾客端分类导航与后台商品归类。分类不支持物理删除；停用后后台记录、商品记录与历史订单数据都会保留。"
    >
      <template #actions>
        <el-button :icon="Refresh" :loading="loading && loaded" @click="manualRefresh">
          刷新分类
        </el-button>
        <el-button type="primary" :icon="Plus" @click="openCreateDialog">新建分类</el-button>
      </template>
    </PageHeader>

    <el-alert type="info" :closable="false" show-icon>
      <template #title>
        启用的分类会出现在顾客端商品分类导航中；停用分类后，公共导航不再展示该分类，其下商品也不会向顾客销售。
      </template>
      分类、商品与历史订单记录不会删除，可随时重新启用。新建、修改与启停均调用真实后端接口，以后端返回值为准。
    </el-alert>

    <!-- 初次加载骨架 -->
    <div v-if="loading && !loaded" class="categories-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载商品分类…</span>
      <div v-for="index in 3" :key="index" class="panel skeleton-card" aria-hidden="true">
        <el-skeleton animated :rows="2" />
      </div>
    </div>

    <!-- 加载失败 -->
    <div v-else-if="errorMessage && !loaded" class="panel error-panel">
      <ErrorState
        title="分类列表加载失败"
        :message="errorMessage"
        retry-label="重新加载分类"
        @retry="manualRefresh"
      />
    </div>

    <template v-else>
      <ErrorState
        v-if="inlineError"
        title="刷新分类失败，当前显示的是上次获取的结果"
        :message="inlineError"
        retry-label="重试刷新"
        @retry="manualRefresh"
      />

      <div v-if="loaded" class="summary-bar">
        <span class="summary-bar__text num">
          共 {{ categories.length }} 个分类（{{ activeCount }} 个启用）· {{ totalProductCount }} 个商品归类
        </span>
        <span class="summary-bar__hint">分类无物理删除；停用只影响顾客端可售与导航展示</span>
      </div>

      <div v-if="loaded && categories.length === 0" class="panel empty-panel">
        <el-empty description="后台暂时没有分类记录。新建分类后即可在创建或编辑商品时选择。">
          <el-button type="primary" :icon="Plus" @click="openCreateDialog">新建分类</el-button>
        </el-empty>
      </div>

      <div v-else-if="loaded" class="category-list" :class="{ 'is-refreshing': loading }">
        <article
          v-for="category in categories"
          :key="category.id"
          class="category-card panel"
          :class="{ 'is-inactive': !category.isActive }"
          :aria-label="`分类 ${category.name}`"
        >
          <div class="category-card__main">
            <div class="category-card__title-row">
              <h2 class="category-card__name">{{ category.name }}</h2>
              <StatusTag :meta="categoryStatusMeta(category)" />
              <span v-if="!category.isActive" class="inactive-chip">公开展示已隐藏</span>
            </div>
            <p class="category-card__desc">
              {{ category.description || '暂无分类描述' }}
            </p>
            <div class="category-card__meta">
              <span class="meta-chip">
                id <span class="mono">{{ category.id }}</span>
              </span>
              <span class="meta-chip">排序 <span class="num">{{ category.sortOrder }}</span></span>
              <span class="meta-chip">
                商品数 <span class="num">{{ category.productCount }}</span>
              </span>
            </div>
            <p v-if="!category.isActive && category.productCount > 0" class="category-card__warning">
              该分类已停用：其下 {{ category.productCount }} 个商品不会出现在顾客端，也不能作为启用分类上架商品；重新启用后恢复展示。
            </p>
          </div>

          <div class="category-card__actions">
            <el-button
              :icon="EditPen"
              :disabled="busyCategoryId === category.id"
              @click="openEditDialog(category)"
            >
              编辑
            </el-button>
            <el-button
              v-if="category.isActive"
              type="warning"
              plain
              :loading="busyCategoryId === category.id"
              :disabled="busyCategoryId === category.id"
              @click="handleToggle(category, false)"
            >
              停用分类
            </el-button>
            <el-button
              v-else
              type="primary"
              plain
              :loading="busyCategoryId === category.id"
              :disabled="busyCategoryId === category.id"
              @click="handleToggle(category, true)"
            >
              重新启用
            </el-button>
          </div>
        </article>
      </div>
    </template>

    <CategoryFormDialog
      v-model="dialogVisible"
      :category="editingCategory"
      @saved="handleSaved"
    />
  </div>
</template>

<style scoped>
.categories-page {
  gap: 14px;
}

.categories-skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skeleton-card {
  padding: 18px 20px;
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

.empty-panel {
  padding: 20px 16px 26px;
}

.category-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: opacity 0.15s ease;
}

.category-list.is-refreshing {
  opacity: 0.72;
}

.category-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 15px 18px 14px;
  background:
    linear-gradient(110deg, #fbf6ef 0%, rgba(255, 253, 249, 0) 46%),
    var(--surface);
}

.category-card.is-inactive {
  background: var(--surface-muted);
}

.category-card__main {
  flex: 1;
  min-width: 0;
}

.category-card__title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
}

.category-card__name {
  font-size: 16px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.4;
}

.inactive-chip {
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--warn-bg);
  border: 1px solid var(--warn-line);
  color: var(--warn-ink);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.6;
}

.category-card__desc {
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.category-card__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  margin-top: 8px;
}

.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.meta-chip .mono,
.meta-chip .num {
  color: var(--text-regular);
}

.category-card__warning {
  margin-top: 7px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--warn-ink);
}

.category-card__actions {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  min-width: 112px;
}

.category-card__actions .el-button {
  margin-left: 0;
}

@media (max-width: 640px) {
  .summary-bar__hint {
    display: none;
  }
  .category-card {
    flex-direction: column;
    padding: 13px 12px 12px;
    gap: 10px;
  }
  .category-card__actions {
    width: 100%;
    flex-direction: row;
    flex-wrap: wrap;
  }
  .category-card__actions .el-button {
    flex: 1 1 110px;
  }
}
</style>

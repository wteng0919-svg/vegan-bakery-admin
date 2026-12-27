<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { EditPen, Plus } from '@element-plus/icons-vue'
import type { DeliveryRegionSettings } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import StatusTag from '@/components/common/StatusTag.vue'
import RegionFormDialog from '@/components/settings/RegionFormDialog.vue'
import {
  fetchDeliveryRegions,
  updateDeliveryRegion,
} from '@/services/settingsService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { showErrorToast } from '@/utils/feedback'
import { formatMoney } from '@/utils/money'

const emit = defineEmits<{
  'dirty-change': [value: boolean]
}>()

const gate = createLatestGate()

const regions = ref<DeliveryRegionSettings[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const busyRegionId = ref<string | null>(null)

const dialogVisible = ref(false)
const editingRegion = ref<DeliveryRegionSettings | null>(null)
const dialogDirty = ref(false)

const dirty = computed(() => dialogVisible.value && dialogDirty.value)
const activeCount = computed(() => regions.value.filter((region) => region.isActive).length)

watch(
  dirty,
  (value) => {
    emit('dirty-change', value)
  },
  { immediate: true },
)

watch(dialogVisible, (open) => {
  if (!open) {
    dialogDirty.value = false
    editingRegion.value = null
  }
})

function sortRegions(list: DeliveryRegionSettings[]): DeliveryRegionSettings[] {
  return [...list].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  )
}

function regionStatusMeta(region: DeliveryRegionSettings) {
  return region.isActive
    ? ({ label: '启用中', tone: 'success' } as const)
    : ({ label: '已停用', tone: 'muted' } as const)
}

async function loadData(): Promise<void> {
  const token = gate.begin()
  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  try {
    const result = await fetchDeliveryRegions(token.signal)
    if (!token.isLatest()) return
    regions.value = sortRegions(result)
    loaded.value = true
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    errorMessage.value = getAdminErrorMessage(error, '配送片区加载失败，请稍后重试')
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function retryLoad(): void {
  void loadData()
}

function replaceRegion(updated: DeliveryRegionSettings): void {
  const exists = regions.value.some((region) => region.id === updated.id)
  regions.value = sortRegions(
    exists
      ? regions.value.map((region) => (region.id === updated.id ? updated : region))
      : [...regions.value, updated],
  )
}

function openCreateDialog(): void {
  editingRegion.value = null
  dialogVisible.value = true
}

function openEditDialog(region: DeliveryRegionSettings): void {
  editingRegion.value = { ...region }
  dialogVisible.value = true
}

function handleSaved(region: DeliveryRegionSettings, mode: 'create' | 'edit'): void {
  replaceRegion(region)
  dialogVisible.value = false
  dialogDirty.value = false
  ElMessage.success(
    mode === 'create'
      ? `配送片区「${region.name}」已创建`
      : `配送片区「${region.name}」已更新`,
  )
}

function handleDialogDirty(value: boolean): void {
  dialogDirty.value = value
}

async function confirmToggle(region: DeliveryRegionSettings, nextActive: boolean): Promise<boolean> {
  try {
    if (nextActive) {
      await ElMessageBox.confirm(
        `重新启用片区「${region.name}」后：该片区会重新对顾客开放，并重新出现在顾客端 /checkout/options，可被顾客选择用于新报价与新订单（实际可预约时段与容量以后端 availability 为准）。`,
        `确认启用片区「${region.name}」？`,
        {
          confirmButtonText: '确认启用片区',
          cancelButtonText: '取消',
          type: 'info',
          distinguishCancelAndClose: true,
        },
      )
    } else {
      await ElMessageBox.confirm(
        `停用片区「${region.name}」后：顾客端 /checkout/options 不再返回该片区，顾客无法选择；新试算（Quote）会返回 REGION_INVALID，新订单会被拒绝。历史订单保留下单时的片区快照，片区记录不会被删除，可随时重新启用。`,
        `确认停用片区「${region.name}」？`,
        {
          confirmButtonText: '确认停用片区',
          cancelButtonText: '取消',
          type: 'warning',
          distinguishCancelAndClose: true,
        },
      )
    }
    return true
  } catch {
    return false
  }
}

async function handleToggle(region: DeliveryRegionSettings, nextActive: boolean): Promise<void> {
  if (busyRegionId.value) return
  if (!(await confirmToggle(region, nextActive))) return

  busyRegionId.value = region.id
  try {
    // 以后端返回的片区对象为准，不做乐观更新
    const updated = await updateDeliveryRegion(region.id, { isActive: nextActive })
    replaceRegion(updated)
    ElMessage.success(
      updated.isActive
        ? `配送片区「${updated.name}」已启用，重新对顾客开放`
        : `配送片区「${updated.name}」已停用，不再对顾客开放`,
    )
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(
        getAdminErrorMessage(error, '片区启停没有成功，状态未改变，请稍后重试'),
      )
    }
  } finally {
    busyRegionId.value = null
  }
}

function discardChanges(): void {
  if (dialogVisible.value) {
    dialogVisible.value = false
  }
  editingRegion.value = null
  dialogDirty.value = false
}

async function refresh(): Promise<void> {
  if (busyRegionId.value) return
  await loadData()
}

void loadData()

onBeforeUnmount(() => {
  gate.cancel()
})

defineExpose({ refresh, discardChanges })
</script>

<template>
  <section class="panel settings-panel" aria-label="配送片区">
    <div class="settings-panel__header">
      <div class="settings-panel__titles">
        <h2 class="settings-panel__title">配送片区</h2>
        <p class="settings-panel__subtitle">
          维护同城配送片区、配送费与时段容量扣减。启用片区会出现在顾客端 /checkout/options 并可用于新报价；停用后不再对顾客开放但记录与历史订单快照保留。
        </p>
      </div>
      <div class="settings-panel__state">
        <span v-if="dirty" class="settings-state-chip is-dirty">编辑弹窗有未保存修改</span>
        <el-button
          type="primary"
          :icon="Plus"
          :disabled="!loaded || loading || Boolean(busyRegionId)"
          @click="openCreateDialog"
        >
          新建片区
        </el-button>
      </div>
    </div>
    <div class="settings-panel__divider" />

    <div v-if="loading && !loaded" class="settings-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载配送片区…</span>
      <el-skeleton animated :rows="5" />
    </div>
    <div v-else-if="errorMessage && !loaded" class="settings-error">
      <ErrorState
        title="配送片区加载失败"
        :message="errorMessage"
        retry-label="重新加载配送片区"
        @retry="retryLoad"
      />
    </div>

    <div v-else-if="loaded" class="settings-panel__body">
      <div class="regions-summary">
        <span class="regions-summary__text num">
          共 {{ regions.length }} 个片区（{{ activeCount }} 个启用）
        </span>
        <span class="regions-summary__hint">
          停用记录在后台保留并可随时重新启用；列表按「排序值, id」展示，无物理删除
        </span>
      </div>

      <div v-if="regions.length === 0" class="regions-empty">
        <el-empty description="后台暂时没有配送片区记录。新建片区后顾客端结算页才能选择同城配送片区。">
          <el-button type="primary" :icon="Plus" @click="openCreateDialog">新建片区</el-button>
        </el-empty>
      </div>

      <div v-else class="region-list">
        <article
          v-for="region in regions"
          :key="region.id"
          class="region-card panel"
          :class="{ 'is-inactive': !region.isActive }"
          :aria-label="`配送片区 ${region.name}`"
        >
          <div class="region-card__main">
            <div class="region-card__title-row">
              <h3 class="region-card__name">{{ region.name }}</h3>
              <StatusTag :meta="regionStatusMeta(region)" />
              <span class="region-card__short">{{ region.shortName }}</span>
            </div>
            <p class="region-card__desc">{{ region.description || '暂无片区描述' }}</p>
            <div class="region-card__meta">
              <span class="meta-chip">
                id <span class="mono">{{ region.id }}</span>
              </span>
              <span class="meta-chip">
                配送费 <strong class="num">{{ formatMoney(region.feeCents) }}</strong>
                <span class="num">（{{ region.feeCents }} 分）</span>
              </span>
              <span class="meta-chip">
                容量扣减 <span class="num">{{ region.capacityReduction }}</span>（影响时段容量）
              </span>
              <span class="meta-chip">
                排序 <span class="num">{{ region.sortOrder }}</span>
              </span>
            </div>
            <p v-if="!region.isActive" class="region-card__warning">
              已停用：/checkout/options 不返回该片区，新试算返回 REGION_INVALID、新订单被拒绝；历史订单片区快照保留，可重新启用。
            </p>
          </div>

          <div class="region-card__actions">
            <el-button
              :icon="EditPen"
              :disabled="Boolean(busyRegionId)"
              @click="openEditDialog(region)"
            >
              编辑
            </el-button>
            <el-button
              v-if="region.isActive"
              type="warning"
              plain
              :loading="busyRegionId === region.id"
              :disabled="Boolean(busyRegionId)"
              @click="handleToggle(region, false)"
            >
              停用片区
            </el-button>
            <el-button
              v-else
              type="primary"
              plain
              :loading="busyRegionId === region.id"
              :disabled="Boolean(busyRegionId)"
              @click="handleToggle(region, true)"
            >
              重新启用
            </el-button>
          </div>
        </article>
      </div>

      <p class="settings-form-note regions-note">
        片区不支持物理删除；启用状态、配送费与容量扣减均通过真实 PATCH 接口保存并以后端返回对象更新列表。capacityReduction
        是真实容量参数，修改后会减少该片区可预约时段的余量，最终可预约数仍以后端 availability 为准。
      </p>
    </div>

    <RegionFormDialog
      v-model="dialogVisible"
      :region="editingRegion"
      @saved="handleSaved"
      @dirty-change="handleDialogDirty"
    />
  </section>
</template>

<style scoped>
.regions-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-bottom: 10px;
  font-size: 12.5px;
  color: var(--text-soft);
}

.regions-summary__text {
  color: var(--text-regular);
  font-weight: 600;
}

.regions-empty {
  padding: 12px 10px 20px;
}

.region-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.region-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px 13px;
  background:
    linear-gradient(110deg, #fbf6ef 0%, rgba(255, 253, 249, 0) 46%),
    var(--surface);
}

.region-card.is-inactive {
  background: var(--surface-muted);
}

.region-card__main {
  flex: 1;
  min-width: 0;
}

.region-card__title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
}

.region-card__name {
  font-size: 15.5px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.4;
}

.region-card__short {
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.6;
}

.region-card__desc {
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.region-card__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  margin-top: 8px;
}

.meta-chip {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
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

.meta-chip strong,
.meta-chip .num,
.meta-chip .mono {
  color: var(--text-regular);
}

.region-card__warning {
  margin-top: 7px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--warn-ink);
  overflow-wrap: anywhere;
}

.region-card__actions {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  min-width: 112px;
}

.region-card__actions .el-button {
  margin-left: 0;
}

.regions-note {
  margin-top: 12px;
}

@media (max-width: 640px) {
  .region-card {
    flex-direction: column;
    padding: 12px 12px 11px;
    gap: 10px;
  }
  .region-card__actions {
    width: 100%;
    flex-direction: row;
    flex-wrap: wrap;
  }
  .region-card__actions .el-button {
    flex: 1 1 110px;
  }
  .regions-summary__hint {
    display: none;
  }
}
</style>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { Inventory, InventoryUpsertPayload } from '@/types'
import {
  fetchInventory,
  updateInventory,
} from '@/services/capacityService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import {
  inventoryOccupied,
  inventoryRemaining,
  type InventorySkuInfo,
} from '@/utils/capacity'
import {
  MAX_SAFE_DB_INT,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

interface PreviewData {
  newStock: number
  current: Inventory
  occupied: number
  remainingAfter: number
  belowOccupied: boolean
  lowered: boolean
}

const props = defineProps<{
  modelValue: boolean
  skuInfo: InventorySkuInfo | null
  inventory: Inventory | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [inventory: Inventory]
  refreshed: [inventory: Inventory]
}>()

const step = ref<1 | 2>(1)
const previewLoading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const preview = ref<PreviewData | null>(null)
const live = ref<Inventory | null>(null)

const form = reactive({
  stockQuantity: '',
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const dialogTitle = computed(() =>
  step.value === 1 ? '调整可售库存' : '确认库存调整',
)

const finalButtonType = computed<'warning' | 'primary'>(() =>
  preview.value?.belowOccupied || preview.value?.lowered ? 'warning' : 'primary',
)

function initialize(): void {
  step.value = 1
  preview.value = null
  errorMessage.value = ''
  previewLoading.value = false
  saving.value = false
  form.stockQuantity = ''
  live.value = props.inventory ? { ...props.inventory } : null
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) initialize()
  },
)

function handleBeforeClose(done: () => void): void {
  if (saving.value || previewLoading.value) return
  done()
}

function onFieldInput(): void {
  if (errorMessage.value) errorMessage.value = ''
}

function makePreview(current: Inventory, newStock: number): PreviewData {
  const occupied = inventoryOccupied(current)
  return {
    newStock,
    current: { ...current },
    occupied,
    remainingAfter: Math.max(0, newStock - occupied),
    belowOccupied: newStock < occupied,
    lowered: newStock < current.stockQuantity,
  }
}

async function goNext(): Promise<void> {
  if (previewLoading.value || saving.value || !props.skuInfo) return
  const result = parseIntegerInput(form.stockQuantity, { min: 0, max: MAX_SAFE_DB_INT })
  if (!result.ok) {
    errorMessage.value = integerErrorText(result, '新的库存总量', '不小于 0 的整数')
    return
  }
  errorMessage.value = ''
  previewLoading.value = true
  try {
    // 确认前重新读取最新库存与占用，避免用过期数字做确认
    const fresh = await fetchInventory(props.skuInfo.skuId)
    live.value = fresh
    emit('refreshed', fresh)
    preview.value = makePreview(fresh, result.value)
    step.value = 2
  } catch (error) {
    if (isAbortedError(error)) return
    errorMessage.value = `无法读取最新库存与占用：${getAdminErrorMessage(error, '读取库存失败，请稍后重试')}`
  } finally {
    previewLoading.value = false
  }
}

function backToEdit(): void {
  if (saving.value) return
  step.value = 1
  errorMessage.value = ''
}

async function refreshLiveAfterError(skuId: string): Promise<void> {
  try {
    const fresh = await fetchInventory(skuId)
    live.value = fresh
    emit('refreshed', fresh)
    if (preview.value) {
      preview.value = makePreview(fresh, preview.value.newStock)
    }
  } catch {
    // 重新读取失败时保留后端错误提示，不伪造最新值
  }
}

async function confirmSubmit(): Promise<void> {
  if (saving.value || previewLoading.value || !preview.value || !props.skuInfo) return
  const skuId = props.skuInfo.skuId
  const payload: InventoryUpsertPayload = { stockQuantity: preview.value.newStock }
  saving.value = true
  errorMessage.value = ''
  try {
    const updated = await updateInventory(skuId, payload)
    emit('saved', updated)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    // 后端拒绝（如低于已预占+已售出）时展示原因，并重新读取当前库存
    errorMessage.value = getAdminErrorMessage(error, '库存保存失败，请稍后重试')
    await refreshLiveAfterError(skuId)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    width="580px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving && !previewLoading"
    :show-close="!saving && !previewLoading"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <div class="step-bar" aria-label="调整步骤">
      <span class="step-bar__item" :class="{ 'is-active': step === 1 }">
        <span class="step-bar__no">1</span>填写新的库存总量
      </span>
      <span class="step-bar__line" aria-hidden="true" />
      <span class="step-bar__item" :class="{ 'is-active': step === 2 }">
        <span class="step-bar__no">2</span>确认库存变化
      </span>
    </div>

    <el-alert
      v-if="errorMessage"
      class="dialog-alert"
      type="error"
      show-icon
      :title="errorMessage"
      @close="errorMessage = ''"
    />

    <template v-if="skuInfo">
      <div class="sku-strip">
        <span class="sku-strip__name">{{ skuInfo.productName }} · {{ skuInfo.specLabel }}</span>
        <span class="sku-strip__meta mono">{{ skuInfo.code }} · {{ skuInfo.skuId }}</span>
      </div>

      <!-- 第一步 -->
      <template v-if="step === 1">
        <div v-if="live" class="stats-grid" aria-label="当前库存快照">
          <div class="stat-cell">
            <span class="stat-cell__key">当前库存</span>
            <strong class="stat-cell__val num">{{ live.stockQuantity }}</strong>
          </div>
          <div class="stat-cell">
            <span class="stat-cell__key">已预占</span>
            <strong class="stat-cell__val num">{{ live.reservedQuantity }}</strong>
          </div>
          <div class="stat-cell">
            <span class="stat-cell__key">已售出</span>
            <strong class="stat-cell__val num">{{ live.soldQuantity }}</strong>
          </div>
          <div class="stat-cell stat-cell--remaining">
            <span class="stat-cell__key">当前剩余可售</span>
            <strong class="stat-cell__val num">{{ inventoryRemaining(live) }}</strong>
          </div>
        </div>

        <el-form label-position="top" class="inventory-form" @submit.prevent="goNext">
          <el-form-item label="新的库存总量（stockQuantity）">
            <el-input
              v-model="form.stockQuantity"
              inputmode="numeric"
              maxlength="12"
              :placeholder="live ? `当前为 ${live.stockQuantity}，请输入新的库存总量` : '请输入不小于 0 的整数'"
              autocomplete="off"
              aria-label="新的库存总量"
              size="large"
              @input="onFieldInput"
            >
              <template #suffix>件</template>
            </el-input>
            <p class="field-hint">
              对应后端 stockQuantity，必须为不小于 0 的整数，且不能低于「已预占 + 已售出」= {{ live ? inventoryOccupied(live) : '—' }}。输入值会原样提交，由后端校验；不会自动改写。
            </p>
          </el-form-item>
          <button type="submit" class="sr-only" tabindex="-1" :disabled="previewLoading">
            查看影响并确认
          </button>
        </el-form>
      </template>

      <!-- 第二步 -->
      <template v-else-if="preview">
        <p class="preview-lead">
          请核对库存变化。确认后将直接覆盖该 SKU 的库存总量，影响顾客端可购买数量。
        </p>

        <div class="stats-grid" aria-label="调整前后对比">
          <div class="stat-cell">
            <span class="stat-cell__key">当前库存</span>
            <strong class="stat-cell__val num">{{ preview.current.stockQuantity }}</strong>
          </div>
          <div class="stat-cell">
            <span class="stat-cell__key">已预占 + 已售出</span>
            <strong class="stat-cell__val num">{{ preview.occupied }}</strong>
          </div>
          <div class="stat-cell stat-cell--new">
            <span class="stat-cell__key">调整为</span>
            <strong class="stat-cell__val num">{{ preview.newStock }}</strong>
          </div>
          <div class="stat-cell stat-cell--remaining">
            <span class="stat-cell__key">调整后剩余可售</span>
            <strong class="stat-cell__val num">{{ preview.remainingAfter }}</strong>
          </div>
        </div>

        <p class="preview-sub">
          已预占 {{ preview.current.reservedQuantity }}，已售出 {{ preview.current.soldQuantity }}；调整后剩余可售按「新库存 − 已预占 − 已售出」计算，仅用于确认预览，最终以后端返回与重新读取为准。
        </p>

        <el-alert
          v-if="preview.belowOccupied"
          class="dialog-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="`新库存 ${preview.newStock} 低于已预占 + 已售出 = ${preview.occupied}。提交后后端会拒绝，并自动重新读取当前库存；建议返回修改。`"
        />
        <el-alert
          v-else-if="preview.lowered"
          class="dialog-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="`新库存低于当前库存（${preview.current.stockQuantity} → ${preview.newStock}），会减少顾客可购买数量。`"
        />
        <el-alert
          v-else-if="preview.newStock === preview.current.stockQuantity"
          class="dialog-alert"
          type="info"
          :closable="false"
          show-icon
          title="新库存与当前库存相同，提交不会改变数值。"
        />
      </template>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <template v-if="step === 1">
          <el-button :disabled="previewLoading" @click="visible = false">取消</el-button>
          <el-button
            type="primary"
            :loading="previewLoading"
            :disabled="previewLoading || !skuInfo"
            @click="goNext"
          >
            {{ previewLoading ? '正在读取最新库存…' : '查看影响并确认' }}
          </el-button>
        </template>
        <template v-else>
          <el-button :disabled="saving" @click="backToEdit">返回修改</el-button>
          <el-button
            :type="finalButtonType"
            :loading="saving"
            :disabled="saving || previewLoading"
            @click="confirmSubmit"
          >
            {{ saving ? '正在提交…' : '确认更新库存' }}
          </el-button>
        </template>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.step-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  font-size: 12.5px;
  color: var(--text-soft);
  flex-wrap: wrap;
}

.step-bar__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
}

.step-bar__item.is-active {
  color: var(--brand-dark);
  font-weight: 650;
}

.step-bar__no {
  width: 20px;
  height: 20px;
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  background: var(--muted-bg);
  color: var(--muted-ink);
  font-size: 11.5px;
  font-weight: 650;
}

.step-bar__item.is-active .step-bar__no {
  background: var(--brand);
  color: #fff8ef;
}

.step-bar__line {
  flex: 1;
  min-width: 18px;
  height: 1px;
  background: var(--line);
}

.dialog-alert {
  margin-bottom: 12px;
}

.sku-strip {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-bottom: 12px;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
}

.sku-strip__name {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text);
}

.sku-strip__meta {
  font-size: 11.5px;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 14px;
}

.stat-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 10px;
  border-radius: 9px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  min-width: 0;
}

.stat-cell__key {
  font-size: 11.5px;
  color: var(--text-soft);
  white-space: nowrap;
}

.stat-cell__val {
  font-size: 18px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.3;
}

.stat-cell--remaining {
  background: var(--green-soft);
  border-color: var(--green-line);
}

.stat-cell--remaining .stat-cell__val {
  color: var(--green-ink);
}

.stat-cell--new {
  background: var(--brand-tint);
  border-color: var(--accent-line);
}

.stat-cell--new .stat-cell__val {
  color: var(--brand-dark);
}

.inventory-form :deep(.el-form-item) {
  margin-bottom: 6px;
}

.field-hint {
  margin-top: 4px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.preview-lead {
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-regular);
}

.preview-sub {
  margin: -4px 0 12px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 560px) {
  .stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dialog-footer {
    flex-direction: row-reverse;
  }
  .dialog-footer .el-button {
    flex: 1;
    margin-left: 0;
  }
}
</style>

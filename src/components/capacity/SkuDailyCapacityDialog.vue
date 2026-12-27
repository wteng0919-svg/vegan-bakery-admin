<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type {
  Fulfillment,
  Product,
  ProductSku,
  SkuDailyCapacity,
  SkuDailyCapacityUpsertPayload,
} from '@/types'
import {
  fetchSkuDailyCapacities,
  updateSkuDailyCapacities,
} from '@/services/capacityService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import {
  buildSkuDailyImpact,
  defaultDateRange,
  validateCapacityDateRange,
  type CapacityImpact,
} from '@/utils/capacity'
import { getFulfillmentLabel } from '@/utils/labels'
import {
  MAX_SAFE_DB_INT,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

interface SkuChoice {
  value: string
  label: string
  sku: ProductSku
  product: Product
}

interface PreviewData {
  dateFrom: string
  dateTo: string
  skuId: string
  skuTitle: string
  fulfillment: Fulfillment
  newValue: number
  isClosed: boolean
  reason: string | null
  impact: CapacityImpact
}

const props = defineProps<{
  modelValue: boolean
  products: Product[]
  defaultDateFrom: string
  defaultDateTo: string
  initialSkuId?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [updated: number]
}>()

const step = ref<1 | 2>(1)
const previewLoading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const preview = ref<PreviewData | null>(null)

const form = reactive({
  dateRange: [] as string[],
  skuId: '',
  fulfillment: '' as '' | Fulfillment,
  totalQuantity: '',
  isClosed: false,
  reason: '',
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const skuChoices = computed<SkuChoice[]>(() => {
  const choices: SkuChoice[] = []
  for (const product of props.products) {
    for (const sku of product.skus) {
      choices.push({
        value: sku.id,
        label: `${product.name} · ${sku.specLabel}（${sku.code}）${sku.isActive ? '' : '［已下架］'}`,
        sku,
        product,
      })
    }
  }
  return choices
})

const selectedChoice = computed<SkuChoice | null>(
  () => skuChoices.value.find((choice) => choice.value === form.skuId) ?? null,
)

const allowedFulfillments = computed<Fulfillment[]>(
  () => selectedChoice.value?.sku.fulfillments ?? [],
)

const dialogTitle = computed(() =>
  step.value === 1 ? '批量调整 SKU 日产能' : '确认 SKU 日产能调整',
)

const currentQuantityText = computed(() => {
  const impact = preview.value?.impact
  if (!impact || impact.currentCapacityMin === null || impact.currentCapacityMax === null) {
    return '暂无记录'
  }
  return impact.currentCapacityMin === impact.currentCapacityMax
    ? String(impact.currentCapacityMin)
    : `${impact.currentCapacityMin}–${impact.currentCapacityMax}`
})

const finalButtonText = computed(() =>
  preview.value?.isClosed ? '确认关闭日产能' : '确认调整日产能',
)
const finalButtonType = computed<'danger' | 'warning' | 'primary'>(() => {
  const p = preview.value
  if (!p) return 'primary'
  if (p.isClosed) return 'danger'
  if (p.impact.belowOccupied || p.impact.lowered) return 'warning'
  return 'primary'
})

function initialize(): void {
  step.value = 1
  preview.value = null
  errorMessage.value = ''
  previewLoading.value = false
  saving.value = false

  const fallback = defaultDateRange()
  const fromOk =
    Boolean(props.defaultDateFrom) &&
    !validateCapacityDateRange(props.defaultDateFrom, props.defaultDateFrom)
  const toOk =
    Boolean(props.defaultDateTo) && !validateCapacityDateRange(props.defaultDateTo, props.defaultDateTo)
  const rangeOk =
    fromOk && toOk && !validateCapacityDateRange(props.defaultDateFrom, props.defaultDateTo)
  form.dateRange = rangeOk
    ? [props.defaultDateFrom, props.defaultDateTo]
    : [fallback.dateFrom, fallback.dateTo]

  const preferred = skuChoices.value.find((choice) => choice.value === props.initialSkuId)
  const choice = preferred ?? skuChoices.value[0] ?? null
  form.skuId = choice?.value ?? ''
  form.fulfillment = choice?.sku.fulfillments[0] ?? ''
  form.totalQuantity = ''
  form.isClosed = false
  form.reason = ''
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) initialize()
  },
)

function handleSkuChange(): void {
  const choice = selectedChoice.value
  const allowed = choice?.sku.fulfillments ?? []
  if (!form.fulfillment || !allowed.includes(form.fulfillment)) {
    form.fulfillment = allowed[0] ?? ''
  }
  errorMessage.value = ''
}

function handleBeforeClose(done: () => void): void {
  if (saving.value || previewLoading.value) return
  done()
}

function onFieldInput(): void {
  if (errorMessage.value) errorMessage.value = ''
}

function validateStep1(): string {
  const [from, to] = form.dateRange
  if (!from || !to) return '请选择调整的日期范围'
  const rangeError = validateCapacityDateRange(from, to)
  if (rangeError) return rangeError
  if (!selectedChoice.value) return '请选择一个 SKU'
  if (allowedFulfillments.value.length === 0) return '该 SKU 没有支持的履约方式，无法设置日产能'
  if (!form.fulfillment || !allowedFulfillments.value.includes(form.fulfillment)) {
    return '请选择该 SKU 支持的履约方式'
  }
  const quantity = parseIntegerInput(form.totalQuantity, { min: 0, max: MAX_SAFE_DB_INT })
  if (!quantity.ok) return integerErrorText(quantity, '每日产能总数', '不小于 0 的整数')
  if (form.reason.trim().length > 128) return '原因最多 128 个字符'
  return ''
}

async function goNext(): Promise<void> {
  if (previewLoading.value || saving.value) return
  const message = validateStep1()
  if (message) {
    errorMessage.value = message
    return
  }
  const choice = selectedChoice.value
  const quantity = parseIntegerInput(form.totalQuantity, { min: 0, max: MAX_SAFE_DB_INT })
  if (!choice || !quantity.ok || !form.fulfillment) return
  const fulfillment = form.fulfillment

  const dateFrom = form.dateRange[0]!
  const dateTo = form.dateRange[1]!
  const skuId = choice.value

  errorMessage.value = ''
  previewLoading.value = true
  try {
    // 进入确认前重新读取该 SKU 的真实日产能记录，用最新占用计算影响
    const rows: SkuDailyCapacity[] = await fetchSkuDailyCapacities({
      dateFrom,
      dateTo,
      skuId,
    })
    const impact = buildSkuDailyImpact(rows, {
      dateFrom,
      dateTo,
      skuId,
      fulfillment,
      newValue: quantity.value,
      isClosed: form.isClosed,
    })
    preview.value = {
      dateFrom,
      dateTo,
      skuId,
      skuTitle: `${choice.product.name} · ${choice.sku.specLabel}（${choice.sku.code}）`,
      fulfillment,
      newValue: quantity.value,
      isClosed: form.isClosed,
      reason: form.reason.trim() || null,
      impact,
    }
    step.value = 2
  } catch (error) {
    if (isAbortedError(error)) return
    errorMessage.value = `无法读取影响范围：${getAdminErrorMessage(error, '读取当前日产能与占用失败，请稍后重试')}`
  } finally {
    previewLoading.value = false
  }
}

function backToEdit(): void {
  if (saving.value) return
  step.value = 1
  errorMessage.value = ''
}

async function confirmSubmit(): Promise<void> {
  if (saving.value || previewLoading.value || !preview.value) return
  const p = preview.value
  const payload: SkuDailyCapacityUpsertPayload = {
    dateFrom: p.dateFrom,
    dateTo: p.dateTo,
    skuId: p.skuId,
    fulfillment: p.fulfillment,
    totalQuantity: p.newValue,
    isClosed: p.isClosed,
    reason: p.reason,
  }
  saving.value = true
  errorMessage.value = ''
  try {
    const result = await updateSkuDailyCapacities(payload)
    emit('saved', result.updated)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    // 后端拒绝时原样展示后端 message，不绕过检查
    errorMessage.value = getAdminErrorMessage(error, 'SKU 日产能保存失败，请稍后重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    width="660px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving && !previewLoading"
    :show-close="!saving && !previewLoading"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <div class="step-bar" aria-label="调整步骤">
      <span class="step-bar__item" :class="{ 'is-active': step === 1 }">
        <span class="step-bar__no">1</span>填写调整内容
      </span>
      <span class="step-bar__line" aria-hidden="true" />
      <span class="step-bar__item" :class="{ 'is-active': step === 2 }">
        <span class="step-bar__no">2</span>确认影响范围与当前占用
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

    <template v-if="step === 1">
      <el-alert
        v-if="skuChoices.length === 0"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        title="后台商品列表中没有可选的 SKU。请先确认商品数据已加载。"
      />

      <el-form label-position="top" class="daily-form" @submit.prevent="goNext">
        <div class="form-grid">
          <el-form-item label="日期范围（含首尾，最多 91 天）">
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
              @change="onFieldInput"
            />
          </el-form-item>
          <el-form-item label="履约方式（仅列出该 SKU 支持的方式）">
            <el-select
              v-model="form.fulfillment"
              placeholder="请选择履约方式"
              style="width: 100%"
              :disabled="allowedFulfillments.length === 0"
              aria-label="选择履约方式"
              @change="onFieldInput"
            >
              <el-option
                v-for="fulfillment in allowedFulfillments"
                :key="fulfillment"
                :label="getFulfillmentLabel(fulfillment)"
                :value="fulfillment"
              />
            </el-select>
            <p class="field-hint">
              只允许选择该 SKU 支持的履约方式：{{ allowedFulfillments.length ? allowedFulfillments.map((f) => getFulfillmentLabel(f)).join('、') : '无' }}。
            </p>
          </el-form-item>
        </div>

        <el-form-item label="SKU（来自后台商品列表）">
          <el-select
            v-model="form.skuId"
            filterable
            placeholder="请选择 SKU"
            style="width: 100%"
            :disabled="skuChoices.length === 0"
            aria-label="选择 SKU"
            @change="handleSkuChange"
          >
            <el-option
              v-for="choice in skuChoices"
              :key="choice.value"
              :label="choice.label"
              :value="choice.value"
            />
          </el-select>
        </el-form-item>

        <div class="form-grid">
          <el-form-item label="每日总产能（totalQuantity）">
            <el-input
              v-model="form.totalQuantity"
              inputmode="numeric"
              maxlength="12"
              placeholder="不小于 0 的整数"
              autocomplete="off"
              aria-label="每日总产能"
              @input="onFieldInput"
            >
              <template #suffix>份/日</template>
            </el-input>
            <p class="field-hint">
              每个营业日、该 SKU、该履约方式下的制作或发货上限，必须为不小于 0 的整数，不能低于已预占 + 已确认。
            </p>
          </el-form-item>
          <el-form-item label="是否关闭该日产能">
            <div class="switch-field">
              <el-switch
                v-model="form.isClosed"
                active-text="关闭日产能"
                inactive-text="保持开放"
                @change="onFieldInput"
              />
              <p class="field-hint">
                关闭后该 SKU 在这些日期不可通过该履约方式预约；总额仍需填写，后端仍校验不低于占用。
              </p>
            </div>
          </el-form-item>
        </div>

        <el-form-item label="原因（选填）">
          <el-input
            v-model="form.reason"
            type="textarea"
            :rows="2"
            maxlength="128"
            show-word-limit
            placeholder="例如：原料补货、产能上调、设备维护（最多 128 字）"
            @input="onFieldInput"
          />
        </el-form-item>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="previewLoading">
          查看影响并确认
        </button>
      </el-form>
    </template>

    <template v-else-if="preview">
      <p class="preview-lead">
        请核对以下影响范围与当前占用。确认后将调用后端批量接口，直接改变鲜作产能或常温发货能力。
      </p>

      <dl class="preview-list">
        <div class="preview-row">
          <dt>日期范围</dt>
          <dd class="num">
            {{ preview.dateFrom }} 至 {{ preview.dateTo }}（共 {{ preview.impact.totalDays }} 天）
          </dd>
        </div>
        <div class="preview-row">
          <dt>SKU</dt>
          <dd>{{ preview.skuTitle }}</dd>
        </div>
        <div class="preview-row">
          <dt>履约方式</dt>
          <dd>{{ getFulfillmentLabel(preview.fulfillment) }} · 每日总产能（totalQuantity）</dd>
        </div>
        <div class="preview-row">
          <dt>调整内容</dt>
          <dd>
            <template v-if="preview.isClosed">
              <strong class="text-danger">关闭该日产能（isClosed = true）</strong>
            </template>
            <template v-else>
              每日总产能设为 <strong>{{ preview.newValue }}</strong> 份/日
            </template>
            <span class="preview-muted">（当前：{{ currentQuantityText }}）</span>
          </dd>
        </div>
        <div class="preview-row">
          <dt>当前占用</dt>
          <dd>
            已预占合计 <strong class="num">{{ preview.impact.reservedTotal }}</strong>，已确认合计
            <strong class="num">{{ preview.impact.confirmedTotal }}</strong>；单日最高占用
            <strong class="num">{{ preview.impact.maxOccupied }}</strong>（已预占 + 已确认）
          </dd>
        </div>
        <div class="preview-row">
          <dt>影响记录</dt>
          <dd>
            已有 <strong class="num">{{ preview.impact.existingRows }}</strong> 条日产能记录将被更新<span
              v-if="preview.impact.closedExisting > 0"
            >（其中已关闭 {{ preview.impact.closedExisting }} 条）</span>。
            <template v-if="preview.impact.missingDays > 0">
              另有 {{ preview.impact.missingDays }} 天暂无记录，将由后端新建日产能记录。
            </template>
          </dd>
        </div>
        <div class="preview-row">
          <dt>原因</dt>
          <dd>{{ preview.reason || '未填写' }}</dd>
        </div>
      </dl>

      <el-alert
        v-if="preview.isClosed"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        :title="`关闭后，这 ${preview.impact.totalDays} 天内该 SKU 通过「${getFulfillmentLabel(preview.fulfillment)}」的预约将不可选；已有预占与确认不会被取消或释放。`"
      />
      <el-alert
        v-if="preview.impact.belowOccupied"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        :title="`每日总产能 ${preview.newValue} 低于单日最高占用 ${preview.impact.maxOccupied}（已预占 + 已确认）。提交后后端会拒绝本次修改，不会绕过检查；建议返回修改。`"
      />
      <el-alert
        v-else-if="preview.impact.lowered && !preview.isClosed"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        title="新的每日总产能低于部分现有产能，会减少顾客可预约数量，请确认确有必要。"
      />

      <p class="preview-note">
        提交后以后端结果为准；成功后会重新获取当前查询范围的 SKU 日产能，不使用本地减法推算。若后端因占用或规则拒绝，会在本弹窗原样显示原因。
      </p>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <template v-if="step === 1">
          <el-button :disabled="previewLoading" @click="visible = false">取消</el-button>
          <el-button
            type="primary"
            :loading="previewLoading"
            :disabled="previewLoading || skuChoices.length === 0"
            @click="goNext"
          >
            {{ previewLoading ? '正在核对影响与占用…' : '查看影响并确认' }}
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
            {{ saving ? '正在提交…' : finalButtonText }}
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

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;
}

.daily-form :deep(.el-form-item) {
  margin-bottom: 15px;
}

.field-hint {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-soft);
}

.switch-field {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding-top: 4px;
}

.switch-field :deep(.el-switch__label) {
  font-size: 13px;
}

.switch-field :deep(.el-switch__label.is-active) {
  color: var(--danger-ink);
  font-weight: 600;
}

.preview-lead {
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-regular);
}

.preview-list {
  margin: 12px 0 4px;
  padding: 4px 14px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
}

.preview-row {
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px dashed var(--line-soft);
  font-size: 13.5px;
  line-height: 1.65;
}

.preview-row:last-child {
  border-bottom: 0;
}

.preview-row dt {
  color: var(--text-soft);
  font-size: 13px;
}

.preview-row dd {
  margin: 0;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.preview-row strong {
  color: var(--text);
}

.preview-muted {
  color: var(--text-soft);
  font-size: 12.5px;
}

.preview-note {
  margin-top: 10px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--text-soft);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 620px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
  .preview-row {
    grid-template-columns: 1fr;
    gap: 1px;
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

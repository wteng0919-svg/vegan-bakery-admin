<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { Fulfillment, SlotCapacity, SlotCapacityUpsertPayload } from '@/types'
import { FULFILLMENTS } from '@/types'
import {
  fetchSlotCapacities,
  updateSlotCapacities,
} from '@/services/capacityService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { FULFILLMENT_OPTIONS, getFulfillmentLabel } from '@/utils/labels'
import {
  buildSlotImpact,
  defaultDateRange,
  slotTemplateKey,
  validateCapacityDateRange,
  type CapacityImpact,
  type SlotTemplateCatalog,
  type SlotTemplateOption,
} from '@/utils/capacity'
import {
  MAX_SAFE_DB_INT,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

interface PreviewData {
  dateFrom: string
  dateTo: string
  fulfillment: Fulfillment
  template: SlotTemplateOption
  newValue: number
  isClosed: boolean
  reason: string | null
  impact: CapacityImpact
}

const props = defineProps<{
  modelValue: boolean
  templateCatalog: SlotTemplateCatalog
  defaultDateFrom: string
  defaultDateTo: string
  initialFulfillment?: Fulfillment | ''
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
  fulfillment: 'pickup' as Fulfillment,
  templateKey: '',
  capacity: '',
  isClosed: false,
  reason: '',
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

function optionsFor(fulfillment: Fulfillment): SlotTemplateOption[] {
  return props.templateCatalog[fulfillment] ?? []
}

function hasOptions(fulfillment: Fulfillment): boolean {
  return optionsFor(fulfillment).length > 0
}

const options = computed(() => optionsFor(form.fulfillment))
const hasAnyTemplate = computed(() => FULFILLMENTS.some((f) => hasOptions(f)))
const selectedTemplate = computed<SlotTemplateOption | null>(
  () => options.value.find((option) => slotTemplateKey(option) === form.templateKey) ?? null,
)

const dialogTitle = computed(() =>
  step.value === 1 ? '批量调整时段容量' : '确认时段容量调整',
)

const currentCapacityText = computed(() => {
  const impact = preview.value?.impact
  if (!impact || impact.currentCapacityMin === null || impact.currentCapacityMax === null) {
    return '暂无记录'
  }
  return impact.currentCapacityMin === impact.currentCapacityMax
    ? String(impact.currentCapacityMin)
    : `${impact.currentCapacityMin}–${impact.currentCapacityMax}`
})

const finalButtonText = computed(() =>
  preview.value?.isClosed ? '确认关闭时段' : '确认调整容量',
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
  const fromValid = props.defaultDateFrom && !validateCapacityDateRange(props.defaultDateFrom, props.defaultDateFrom)
  const toValid = props.defaultDateTo && !validateCapacityDateRange(props.defaultDateTo, props.defaultDateTo)
  const rangeOk =
    fromValid &&
    toValid &&
    !validateCapacityDateRange(props.defaultDateFrom, props.defaultDateTo)
  form.dateRange = rangeOk ? [props.defaultDateFrom, props.defaultDateTo] : [fallback.dateFrom, fallback.dateTo]

  const preferred = props.initialFulfillment
  const firstAvailable = FULFILLMENTS.find((item) => hasOptions(item))
  const chosen: Fulfillment =
    preferred && hasOptions(preferred) ? preferred : (firstAvailable ?? 'pickup')
  form.fulfillment = chosen
  const firstOption = optionsFor(chosen)[0]
  form.templateKey = firstOption ? slotTemplateKey(firstOption) : ''
  form.capacity = ''
  form.isClosed = false
  form.reason = ''
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      initialize()
      void nextTick(() => {
        errorMessage.value = ''
      })
    }
  },
)

function handleFulfillmentChange(value: Fulfillment): void {
  const list = optionsFor(value)
  form.templateKey = list[0] ? slotTemplateKey(list[0]) : ''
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
  if (!hasOptions(form.fulfillment)) return '当前没有可选的时段规则，请先查询包含该履约方式的容量记录'
  if (!selectedTemplate.value) return '请选择一个已有规则中的时段'
  const capacity = parseIntegerInput(form.capacity, { min: 0, max: MAX_SAFE_DB_INT })
  if (!capacity.ok) return integerErrorText(capacity, '新容量', '不小于 0 的整数')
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
  const template = selectedTemplate.value
  const capacity = parseIntegerInput(form.capacity, { min: 0, max: MAX_SAFE_DB_INT })
  if (!template || !capacity.ok) return

  const dateFrom = form.dateRange[0]!
  const dateTo = form.dateRange[1]!
  const fulfillment = form.fulfillment

  errorMessage.value = ''
  previewLoading.value = true
  try {
    // 进入确认前重新读取所选范围的真实容量，用最新占用计算影响（只读请求，不修改数据）
    const rows: SlotCapacity[] = await fetchSlotCapacities({
      dateFrom,
      dateTo,
      fulfillment,
    })
    const impact = buildSlotImpact(rows, {
      dateFrom,
      dateTo,
      fulfillment,
      startTime: template.startTime,
      endTime: template.endTime,
      newValue: capacity.value,
      isClosed: form.isClosed,
    })
    preview.value = {
      dateFrom,
      dateTo,
      fulfillment,
      template,
      newValue: capacity.value,
      isClosed: form.isClosed,
      reason: form.reason.trim() || null,
      impact,
    }
    step.value = 2
  } catch (error) {
    if (isAbortedError(error)) return
    errorMessage.value = `无法读取影响范围：${getAdminErrorMessage(error, '读取当前容量与占用失败，请稍后重试')}`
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
  const payload: SlotCapacityUpsertPayload = {
    dateFrom: p.dateFrom,
    dateTo: p.dateTo,
    fulfillment: p.fulfillment,
    startTime: p.template.startTime,
    endTime: p.template.endTime,
    capacity: p.newValue,
    isClosed: p.isClosed,
    reason: p.reason,
  }
  saving.value = true
  errorMessage.value = ''
  try {
    const result = await updateSlotCapacities(payload)
    emit('saved', result.updated)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    // 后端拒绝（如容量低于已预占+已确认）时原样展示后端 message，不绕过、不本地猜测结果
    errorMessage.value = getAdminErrorMessage(error, '时段容量保存失败，请稍后重试')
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

    <!-- 第一步：表单 -->
    <template v-if="step === 1">
      <el-alert
        v-if="!hasAnyTemplate"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        title="当前查询结果中还没有归纳出任何时段规则。请先查询包含目标履约方式的时段容量（例如重置为未来 7 天并选择全部履约方式），再回来调整。"
      />

      <el-form label-position="top" class="slot-form" @submit.prevent="goNext">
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
          <el-form-item label="履约方式">
            <el-select
              v-model="form.fulfillment"
              style="width: 100%"
              aria-label="选择履约方式"
              @change="handleFulfillmentChange"
            >
              <el-option
                v-for="option in FULFILLMENT_OPTIONS"
                :key="option.value"
                :label="option.label"
                :value="option.value"
                :disabled="!hasOptions(option.value)"
              />
            </el-select>
          </el-form-item>
        </div>

        <el-form-item label="时段规则（只能选择已有规则）">
          <el-select
            v-model="form.templateKey"
            placeholder="请选择已有规则中的时段"
            style="width: 100%"
            :disabled="options.length === 0"
            aria-label="选择已有规则中的时段"
            @change="onFieldInput"
          >
            <el-option
              v-for="option in options"
              :key="slotTemplateKey(option)"
              :label="option.label"
              :value="slotTemplateKey(option)"
            />
          </el-select>
          <p class="field-hint">
            时段选项归纳自后端已有容量记录，开始与结束时间必须与已有规则一致；不能输入任意新时段，也不会创建新的时段规则。
          </p>
        </el-form-item>

        <div class="form-grid">
          <el-form-item label="新容量（人/时段）">
            <el-input
              v-model="form.capacity"
              inputmode="numeric"
              maxlength="12"
              placeholder="不小于 0 的整数"
              autocomplete="off"
              aria-label="新容量"
              @input="onFieldInput"
            >
              <template #suffix>人/时段</template>
            </el-input>
            <p class="field-hint">
              必须为不小于 0 的整数，且不能低于已预占 + 已确认；输入值原样提交，由后端校验。
            </p>
          </el-form-item>
          <el-form-item label="是否关闭该时段">
            <div class="switch-field">
              <el-switch
                v-model="form.isClosed"
                active-text="关闭该时段"
                inactive-text="保持开放"
                @change="onFieldInput"
              />
              <p class="field-hint">
                关闭后顾客端不可预约该时段，已有订单占用不受影响。关闭时仍需填写容量，后端仍校验不低于占用。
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
            placeholder="例如：设备检修、人手不足、节假日调整（最多 128 字）"
            @input="onFieldInput"
          />
        </el-form-item>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="previewLoading">
          查看影响并确认
        </button>
      </el-form>
    </template>

    <!-- 第二步：确认影响范围与当前占用 -->
    <template v-else-if="preview">
      <p class="preview-lead">
        请核对以下影响范围与当前占用。确认后将调用后端批量接口，直接改变顾客可预约的时段名额。
      </p>

      <dl class="preview-list">
        <div class="preview-row">
          <dt>日期范围</dt>
          <dd class="num">
            {{ preview.dateFrom }} 至 {{ preview.dateTo }}（共 {{ preview.impact.totalDays }} 天）
          </dd>
        </div>
        <div class="preview-row">
          <dt>履约方式与时段</dt>
          <dd>{{ getFulfillmentLabel(preview.fulfillment) }} · {{ preview.template.label }}</dd>
        </div>
        <div class="preview-row">
          <dt>调整内容</dt>
          <dd>
            <template v-if="preview.isClosed">
              <strong class="text-danger">关闭该时段（isClosed = true）</strong>
            </template>
            <template v-else>
              容量设为 <strong>{{ preview.newValue }}</strong> 人/时段
            </template>
            <span class="preview-muted">（当前容量：{{ currentCapacityText }}）</span>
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
            已有 <strong class="num">{{ preview.impact.existingRows }}</strong> 条记录将被更新<span
              v-if="preview.impact.closedExisting > 0"
            >（其中已关闭 {{ preview.impact.closedExisting }} 条）</span>。
            <template v-if="preview.impact.missingDays > 0">
              另有 {{ preview.impact.missingDays }} 天暂无记录，若时段规则存在将由后端新建容量记录。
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
        :title="`关闭后，这 ${preview.impact.totalDays} 天内该时段的顾客可预约名额将不可选；已有预占与确认不会被取消或释放。`"
      />
      <el-alert
        v-if="preview.impact.belowOccupied"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        :title="`新容量 ${preview.newValue} 低于单日最高占用 ${preview.impact.maxOccupied}（已预占 + 已确认）。提交后后端会拒绝本次修改，不会绕过检查；建议返回修改。`"
      />
      <el-alert
        v-else-if="preview.impact.lowered && !preview.isClosed"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        title="新容量低于部分现有容量，会减少顾客可预约名额，请确认确有必要。"
      />

      <p class="preview-note">
        提交后以后端结果为准；成功后会重新获取当前查询范围的时段容量，不使用本地减法推算。若后端因占用或规则拒绝，会在本弹窗原样显示原因。
      </p>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <template v-if="step === 1">
          <el-button :disabled="previewLoading" @click="visible = false">取消</el-button>
          <el-button
            type="primary"
            :loading="previewLoading"
            :disabled="previewLoading || !hasAnyTemplate"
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

.slot-form :deep(.el-form-item) {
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

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { ArrowDown, ArrowUp, Delete } from '@element-plus/icons-vue'
import type { ExpressSettings } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import {
  fetchExpressSettings,
  updateExpressSettings,
} from '@/services/settingsService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { centsToYuanInput } from '@/utils/money'
import {
  buildExpressUpdatePayload,
  formatCentsDetail,
  isMoneyInputDirty,
  parseSettingsMoney,
  type ExpressFormValues,
} from '@/utils/settings'
import { sameStringArray } from '@/utils/validators'

const emit = defineEmits<{
  'dirty-change': [value: boolean]
}>()

const FIELD_LABELS: Record<string, string> = {
  shippingFeeCents: '全国快递运费',
  shippingLabel: '运费展示名称',
  feeNote: '运费说明 feeNote',
  shipNote: '寄送提示 shipNote',
  provinces: '启用省份',
}

const gate = createLatestGate()
const formRef = ref<FormInstance>()

const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const saving = ref(false)
const baseline = ref<ExpressSettings | null>(null)
const submitErrorMessage = ref('')
const submitErrorField = ref('')
const noChanges = ref(false)

const form = reactive<ExpressFormValues>({
  shippingFeeYuan: '',
  shippingLabel: '',
  feeNote: '',
  shipNote: '',
  provinces: [],
})

const availableProvinces = computed(() => baseline.value?.availableProvinces ?? [])

const dirty = computed(() => {
  const source = baseline.value
  if (!source) return false
  return (
    isMoneyInputDirty(form.shippingFeeYuan, source.shippingFeeCents) ||
    form.shippingLabel.trim() !== (source.shippingLabel ?? '') ||
    form.feeNote.trim() !== (source.feeNote ?? '') ||
    form.shipNote.trim() !== (source.shipNote ?? '') ||
    !sameStringArray(form.provinces, source.provinces ?? [])
  )
})

const submitErrorText = computed(() => {
  if (!submitErrorMessage.value) return ''
  const label = FIELD_LABELS[submitErrorField.value]
  return label ? `${submitErrorMessage.value}（字段：${label}）` : submitErrorMessage.value
})

watch(
  dirty,
  (value) => {
    emit('dirty-change', value)
  },
  { immediate: true },
)

function serverFieldError(field: string): string | undefined {
  if (!submitErrorMessage.value || submitErrorField.value !== field) return undefined
  return submitErrorMessage.value
}

function clearFeedback(): void {
  if (submitErrorMessage.value) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
  }
  if (noChanges.value) noChanges.value = false
}

const feeRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseSettingsMoney(value ?? '', '全国快递运费')
    if (!result.ok) {
      callback(new Error(result.message))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const labelRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const text = (value ?? '').trim()
    if (!text) {
      callback(new Error('请填写运费展示名称'))
      return
    }
    if (text.length > 128) {
      callback(new Error('运费展示名称最多 128 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const feeNoteRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if ((value ?? '').trim().length > 128) {
      callback(new Error('运费说明 feeNote 最多 128 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const shipNoteRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if ((value ?? '').trim().length > 255) {
      callback(new Error('寄送提示 shipNote 最多 255 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const rules: FormRules = {
  shippingFeeYuan: [feeRule],
  shippingLabel: [labelRule],
  feeNote: [feeNoteRule],
  shipNote: [shipNoteRule],
}

function applyForm(source: ExpressSettings): void {
  form.shippingFeeYuan = centsToYuanInput(source.shippingFeeCents)
  form.shippingLabel = source.shippingLabel ?? ''
  form.feeNote = source.feeNote ?? ''
  form.shipNote = source.shipNote ?? ''
  form.provinces = [...(source.provinces ?? [])]
}

async function loadData(): Promise<void> {
  const token = gate.begin()
  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  try {
    const result = await fetchExpressSettings(token.signal)
    if (!token.isLatest()) return
    baseline.value = {
      ...result,
      provinces: [...(result.provinces ?? [])],
      availableProvinces: [...(result.availableProvinces ?? [])],
    }
    applyForm(result)
    clearFeedback()
    loaded.value = true
    void nextTick(() => formRef.value?.clearValidate())
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    errorMessage.value = getAdminErrorMessage(error, '全国快递设置加载失败，请稍后重试')
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function retryLoad(): void {
  void loadData()
}

function discardChanges(): void {
  if (!baseline.value || saving.value) return
  applyForm(baseline.value)
  clearFeedback()
  void nextTick(() => formRef.value?.clearValidate())
}

async function refresh(): Promise<void> {
  if (saving.value) return
  await loadData()
}

function toggleProvince(name: string, checked: boolean): void {
  if (saving.value) return
  clearFeedback()
  if (checked) {
    if (!availableProvinces.value.includes(name)) return
    if (!form.provinces.includes(name)) {
      form.provinces = [...form.provinces, name]
    }
  } else {
    form.provinces = form.provinces.filter((item) => item !== name)
  }
}

function selectAllProvinces(): void {
  if (saving.value) return
  clearFeedback()
  form.provinces = [...availableProvinces.value]
}

function clearProvinces(): void {
  if (saving.value) return
  clearFeedback()
  form.provinces = []
}

function moveProvince(index: number, delta: number): void {
  if (saving.value) return
  const target = index + delta
  if (target < 0 || target >= form.provinces.length) return
  clearFeedback()
  const list = [...form.provinces]
  const current = list[index]!
  list[index] = list[target]!
  list[target] = current
  form.provinces = list
}

function removeProvince(index: number): void {
  if (saving.value) return
  clearFeedback()
  form.provinces = form.provinces.filter((_, itemIndex) => itemIndex !== index)
}

function provincesAreValid(provinces: string[]): boolean {
  const allowed = new Set(availableProvinces.value)
  const seen = new Set<string>()
  for (const name of provinces) {
    if (!allowed.has(name) || seen.has(name)) return false
    seen.add(name)
  }
  return true
}

async function confirmEmptyProvincesIfNeeded(provinces: string[] | undefined): Promise<boolean> {
  if (!provinces || provinces.length > 0) return true
  try {
    await ElMessageBox.confirm(
      '保存后将停用全部省份：顾客端 /checkout/options 的全国寄送省份列表为空，没有任何省份可以新下全国快递订单（新试算也会被拒绝）。历史订单保留快照，省份配置在后台保留并可随时重新启用。是否确认保存？',
      '确认移空全部启用省份？',
      {
        confirmButtonText: '确认移空并保存',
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

async function handleSave(): Promise<void> {
  if (saving.value || !baseline.value || !formRef.value) return
  let valid = false
  try {
    valid = await formRef.value.validate()
  } catch {
    valid = false
  }
  if (!valid) {
    noChanges.value = false
    return
  }

  const fee = parseSettingsMoney(form.shippingFeeYuan, '全国快递运费')
  if (!fee.ok) {
    submitErrorMessage.value = fee.message
    submitErrorField.value = 'shippingFeeCents'
    return
  }
  if (!provincesAreValid(form.provinces)) {
    submitErrorMessage.value = '启用省份包含不支持或重复的省份，请从后端提供的候选省份中重新选择。'
    submitErrorField.value = 'provinces'
    return
  }

  const payload = buildExpressUpdatePayload(baseline.value, {
    shippingFeeCents: fee.cents,
    shippingLabel: form.shippingLabel.trim(),
    feeNote: form.feeNote.trim(),
    shipNote: form.shipNote.trim(),
    provinces: [...form.provinces],
  })
  if (Object.keys(payload).length === 0) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
    noChanges.value = true
    return
  }

  if (!(await confirmEmptyProvincesIfNeeded(payload.provinces))) return

  saving.value = true
  submitErrorMessage.value = ''
  submitErrorField.value = ''
  noChanges.value = false
  try {
    const updated = await updateExpressSettings(payload)
    baseline.value = {
      ...updated,
      provinces: [...(updated.provinces ?? [])],
      availableProvinces: [...(updated.availableProvinces ?? [])],
    }
    applyForm(updated)
    ElMessage.success('全国快递设置已保存，公共结算配置将使用新值')
  } catch (error) {
    if (isAbortedError(error)) return
    submitErrorMessage.value = getAdminErrorMessage(error, '全国快递设置保存失败，请稍后重试')
    submitErrorField.value = isAdminApiError(error) ? error.field ?? '' : ''
  } finally {
    saving.value = false
  }
}

void loadData()

onBeforeUnmount(() => {
  gate.cancel()
})

defineExpose({ refresh, discardChanges })
</script>

<template>
  <section class="panel settings-panel" aria-label="全国快递">
    <div class="settings-panel__header">
      <div class="settings-panel__titles">
        <h2 class="settings-panel__title">全国快递</h2>
        <p class="settings-panel__subtitle">
          维护全国寄送运费、展示文案与启用省份。省份顺序即顾客端展示顺序；保存后新的公共配置、新报价与新订单立即使用，历史订单保持原快照。
        </p>
      </div>
      <div class="settings-panel__state">
        <span v-if="loaded && dirty" class="settings-state-chip is-dirty">有未保存修改</span>
        <span v-else-if="loaded" class="settings-state-chip is-saved">已同步后端</span>
      </div>
    </div>
    <div class="settings-panel__divider" />

    <div v-if="loading && !loaded" class="settings-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载全国快递设置…</span>
      <el-skeleton animated :rows="6" />
    </div>
    <div v-else-if="errorMessage && !loaded" class="settings-error">
      <ErrorState
        title="全国快递设置加载失败"
        :message="errorMessage"
        retry-label="重新加载全国快递设置"
        @retry="retryLoad"
      />
    </div>

    <template v-else-if="loaded && baseline">
      <div class="settings-panel__body">
        <el-alert
          v-if="submitErrorText"
          class="settings-alert"
          type="error"
          show-icon
          :title="submitErrorText"
          @close="clearFeedback"
        />
        <el-alert
          v-if="noChanges"
          class="settings-alert"
          type="info"
          :closable="false"
          show-icon
          title="没有需要保存的修改。调整任意字段后再保存，只会提交发生变化的字段。"
        />
        <el-alert
          v-if="form.provinces.length === 0"
          class="settings-alert"
          type="warning"
          :closable="false"
          show-icon
          title="当前未启用任何省份：保存后顾客端 /checkout/options 的全国寄送省份为空，没有省份可以新下全国快递订单（历史订单不受影响，可随时重新启用省份）。"
        />

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          :disabled="saving"
          class="settings-form"
          @submit.prevent="handleSave"
        >
          <h3 class="settings-section-title">运费与展示文案</h3>
          <div class="settings-form-grid">
            <el-form-item
              label="全国快递运费（元）"
              prop="shippingFeeYuan"
              :error="serverFieldError('shippingFeeCents')"
            >
              <el-input
                v-model="form.shippingFeeYuan"
                inputmode="decimal"
                maxlength="16"
                placeholder="例如 12.00"
                autocomplete="off"
                aria-label="全国快递运费（元）"
                @input="clearFeedback"
              >
                <template #suffix>元</template>
              </el-input>
              <p class="settings-field-hint">
                对应 express.shippingFeeCents；按元输入，最多两位小数，精确转整数分（0 元合法）。当前后端值：{{ formatCentsDetail(baseline.shippingFeeCents) }}。
              </p>
            </el-form-item>

            <el-form-item
              label="运费展示名称 shippingLabel（必填）"
              prop="shippingLabel"
              :error="serverFieldError('shippingLabel')"
            >
              <el-input
                v-model="form.shippingLabel"
                maxlength="128"
                show-word-limit
                placeholder="例如：全国快递运费"
                autocomplete="off"
                aria-label="运费展示名称"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">
                对应 express.shippingLabel，展示在顾客端全国寄送区域的运费名称；必填，最多 128 字。
              </p>
            </el-form-item>

            <el-form-item label="运费说明 feeNote（后台字段，选填）" prop="feeNote" :error="serverFieldError('feeNote')">
              <el-input
                v-model="form.feeNote"
                maxlength="128"
                show-word-limit
                placeholder="后台内部运费说明（可为空）"
                autocomplete="off"
                aria-label="运费说明 feeNote"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">
                对应后台字段 feeNote；当前公共 /checkout/options 的 express 未返回该字段，仅保存到后台设置，不代表顾客端已展示，请勿与下方 shipNote 混淆。
              </p>
            </el-form-item>

            <el-form-item
              label="寄送提示 shipNote（对外展示，选填）"
              prop="shipNote"
              :error="serverFieldError('shipNote')"
            >
              <el-input
                v-model="form.shipNote"
                type="textarea"
                :rows="2"
                maxlength="255"
                show-word-limit
                placeholder="例如：所选日期为预计发货日，不是到达日期"
                aria-label="寄送提示 shipNote"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">
                对应 express.shipNote，展示在顾客端全国寄送区域；请由管理员按实际规则维护，可清空，最多 255 字。
              </p>
            </el-form-item>
          </div>

          <h3 class="settings-section-title">启用省份（顺序即公共展示顺序）</h3>
          <div class="province-toolbar">
            <span class="province-toolbar__count">
              已启用 <strong class="num">{{ form.provinces.length }}</strong> /
              <span class="num">{{ availableProvinces.length }}</span> 个省份
            </span>
            <div class="province-toolbar__actions">
              <el-button
                size="small"
                :disabled="
                  saving ||
                  availableProvinces.length === 0 ||
                  form.provinces.length === availableProvinces.length
                "
                @click="selectAllProvinces"
              >
                全选候选
              </el-button>
              <el-button
                size="small"
                :disabled="saving || form.provinces.length === 0"
                @click="clearProvinces"
              >
                清空已选
              </el-button>
            </div>
          </div>

          <p v-if="serverFieldError('provinces')" class="province-error" role="alert">
            {{ serverFieldError('provinces') }}
          </p>

          <div class="province-grid">
            <div class="province-panel" aria-label="候选省份">
              <div class="province-panel__head">
                <span class="province-panel__title">候选省份</span>
                <span class="province-panel__hint">只读，来自 availableProvinces</span>
                <span class="count-chip">{{ availableProvinces.length }}</span>
              </div>
              <div v-if="availableProvinces.length === 0" class="province-panel__empty">
                后端暂未返回可用省份候选。
              </div>
              <div v-else class="province-scroll">
                <el-checkbox
                  v-for="name in availableProvinces"
                  :key="name"
                  :model-value="form.provinces.includes(name)"
                  :disabled="saving"
                  class="province-check"
                  @change="(checked: string | number | boolean) => toggleProvince(name, Boolean(checked))"
                >
                  {{ name }}
                </el-checkbox>
              </div>
            </div>

            <div class="province-panel" aria-label="已启用省份">
              <div class="province-panel__head">
                <span class="province-panel__title">已启用省份</span>
                <span class="province-panel__hint">按此外观顺序提交与展示</span>
                <span class="count-chip">{{ form.provinces.length }}</span>
              </div>
              <div v-if="form.provinces.length === 0" class="province-panel__empty">
                尚未启用任何省份。从左侧勾选或点击「全选候选」添加；移空后没有省份可以新下全国快递订单。
              </div>
              <div v-else class="province-scroll">
                <ol class="province-order-list">
                  <li v-for="(name, index) in form.provinces" :key="name" class="province-order-item">
                    <span class="province-order-index num">{{ index + 1 }}</span>
                    <span class="province-order-name">{{ name }}</span>
                    <span class="province-order-actions">
                      <el-button
                        size="small"
                        :icon="ArrowUp"
                        :disabled="saving || index === 0"
                        :aria-label="`上移省份 ${name}`"
                        title="上移"
                        @click="moveProvince(index, -1)"
                      />
                      <el-button
                        size="small"
                        :icon="ArrowDown"
                        :disabled="saving || index === form.provinces.length - 1"
                        :aria-label="`下移省份 ${name}`"
                        title="下移"
                        @click="moveProvince(index, 1)"
                      />
                      <el-button
                        size="small"
                        type="danger"
                        plain
                        :icon="Delete"
                        :disabled="saving"
                        :aria-label="`移除省份 ${name}`"
                        @click="removeProvince(index)"
                      >
                        移除
                      </el-button>
                    </span>
                  </li>
                </ol>
              </div>
            </div>
          </div>
          <p class="settings-field-hint province-foot-hint">
            勾选候选省份会追加到已启用列表末尾；已启用列表顺序就是提交的 provinces 数组与公共展示顺序，可用上移/下移调整。候选只来自后端 availableProvinces，提交数组不重复且不含候选之外的省份。
          </p>

          <p class="settings-form-note">
            保存时只提交发生变化的字段：shippingFeeCents、shippingLabel、feeNote、shipNote、provinces；availableProvinces
            只读不回写。仅调整省份顺序（集合不变）也会提交 provinces 数组。保存后 /checkout/options 的 express
            运费、shippingLabel、shipNote 与启用省份立即反映，feeNote 仅保存在后台设置中。
          </p>
        </el-form>
      </div>

      <div class="settings-panel__footer">
        <span class="settings-panel__footer-hint">修改仅影响保存后的新配置、新报价与新订单</span>
        <el-button :disabled="saving || !dirty" @click="discardChanges">放弃修改</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSave">
          {{ saving ? '正在保存…' : '保存修改' }}
        </el-button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.settings-section-title {
  margin: 4px 0 10px;
  padding-bottom: 5px;
  border-bottom: 1px dashed var(--line);
  font-size: 13px;
  font-weight: 650;
  color: var(--text-regular);
}

.province-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 8px;
}

.province-toolbar__count {
  font-size: 13px;
  color: var(--text-regular);
}

.province-toolbar__count strong {
  color: var(--brand-dark);
  font-size: 14px;
}

.province-toolbar__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.province-toolbar__actions .el-button {
  margin-left: 0;
}

.province-error {
  margin-bottom: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--danger-ink);
}

.province-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.province-panel {
  min-width: 0;
  border-radius: 10px;
  border: 1px solid var(--line-soft);
  background: var(--surface-muted);
  overflow: hidden;
}

.province-panel__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 9px 11px;
  border-bottom: 1px solid var(--line-soft);
  background: var(--surface);
}

.province-panel__title {
  font-size: 13px;
  font-weight: 650;
  color: var(--text-regular);
}

.province-panel__hint {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--text-soft);
}

.count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12px;
  font-weight: 650;
}

.province-panel__empty {
  padding: 16px 12px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.province-scroll {
  max-height: 310px;
  overflow-y: auto;
  padding: 8px 10px;
  -webkit-overflow-scrolling: touch;
}

.province-check {
  display: flex;
  align-items: center;
  height: 32px;
  margin-right: 0;
  width: 100%;
}

.province-check :deep(.el-checkbox__label) {
  color: var(--text-regular);
  font-size: 13px;
  white-space: normal;
  line-height: 1.4;
}

.province-order-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.province-order-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 6px 4px 8px;
  border-radius: 8px;
  border: 1px solid var(--line-soft);
  background: var(--surface);
  font-size: 12.5px;
  line-height: 1.5;
}

.province-order-index {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 11px;
  font-weight: 650;
}

.province-order-name {
  flex: 1;
  min-width: 0;
  color: var(--text-regular);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.province-order-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  flex: none;
}

.province-order-actions .el-button {
  margin-left: 0;
  padding: 4px 6px;
}

.province-foot-hint {
  margin-top: 7px;
}

@media (max-width: 760px) {
  .province-grid {
    grid-template-columns: 1fr;
  }
  .province-scroll {
    max-height: 240px;
  }
  .province-order-item {
    flex-wrap: wrap;
  }
  .province-order-actions {
    width: 100%;
    justify-content: flex-end;
    padding-left: 27px;
  }
}
</style>

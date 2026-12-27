<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import type { DeliveryRegionSettings } from '@/types'
import { createDeliveryRegion, updateDeliveryRegion } from '@/services/settingsService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { centsToYuanInput } from '@/utils/money'
import {
  buildRegionCreatePayload,
  buildRegionUpdatePayload,
  formatCentsDetail,
  parseSettingsMoney,
  regionFormComparable,
  type RegionFormValues,
  type RegionParsedValues,
} from '@/utils/settings'
import {
  REGION_ID_PATTERN,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  region: DeliveryRegionSettings | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [region: DeliveryRegionSettings, mode: 'create' | 'edit']
  'dirty-change': [value: boolean]
}>()

const FIELD_LABELS: Record<string, string> = {
  id: '片区 id',
  name: '片区名称',
  shortName: '片区简称',
  description: '片区描述',
  feeCents: '配送费',
  capacityReduction: '容量扣减',
  sortOrder: '排序值',
  isActive: '启用状态',
}

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitErrorMessage = ref('')
const submitErrorField = ref('')
const noChanges = ref(false)
const snapshot = ref('')

const form = reactive<RegionFormValues>({
  id: '',
  name: '',
  shortName: '',
  description: '',
  feeYuan: '0.00',
  capacityReduction: '0',
  sortOrder: '0',
  isActive: true,
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const isEdit = computed(() => props.region !== null)

const dirty = computed(() => Boolean(snapshot.value) && regionFormComparable(form) !== snapshot.value)

const submitErrorText = computed(() => {
  if (!submitErrorMessage.value) return ''
  const label = FIELD_LABELS[submitErrorField.value]
  return label ? `${submitErrorMessage.value}（字段：${label}）` : submitErrorMessage.value
})

watch(
  dirty,
  (value) => {
    emit('dirty-change', value && visible.value)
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

const idRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if (isEdit.value) {
      callback()
      return
    }
    const text = (value ?? '').trim()
    if (!text) {
      callback(new Error('请填写片区 id'))
      return
    }
    if (!REGION_ID_PATTERN.test(text)) {
      callback(
        new Error(
          '片区 id 只能使用小写字母、数字、下划线、连字符，且以字母或数字开头，最长 32 位',
        ),
      )
      return
    }
    callback()
  },
  trigger: 'blur',
}

function requiredRule(label: string, maxLength: number) {
  return {
    validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
      const text = (value ?? '').trim()
      if (!text) {
        callback(new Error(`请填写${label}`))
        return
      }
      if (text.length > maxLength) {
        callback(new Error(`${label}最多 ${maxLength} 个字符`))
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const descriptionRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if ((value ?? '').trim().length > 255) {
      callback(new Error('片区描述最多 255 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const feeRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseSettingsMoney(value ?? '', '配送费')
    if (!result.ok) {
      callback(new Error(result.message))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const capacityRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseIntegerInput(value ?? '', { min: 0, max: 1000 })
    if (!result.ok) {
      callback(new Error(integerErrorText(result, '容量扣减', ' 0–1000 的整数')))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const sortOrderRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseIntegerInput(value ?? '', { min: 0, max: 100_000 })
    if (!result.ok) {
      callback(new Error(integerErrorText(result, '排序值', ' 0–100000 的整数')))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const rules: FormRules = {
  id: [idRule],
  name: [requiredRule('片区名称', 128)],
  shortName: [requiredRule('片区简称', 64)],
  description: [descriptionRule],
  feeYuan: [feeRule],
  capacityReduction: [capacityRule],
  sortOrder: [sortOrderRule],
}

function regionToForm(region: DeliveryRegionSettings): void {
  form.id = region.id
  form.name = region.name
  form.shortName = region.shortName
  form.description = region.description ?? ''
  form.feeYuan = centsToYuanInput(region.feeCents)
  form.capacityReduction = String(region.capacityReduction)
  form.sortOrder = String(region.sortOrder)
  form.isActive = region.isActive
}

function resetToDefaults(): void {
  form.id = ''
  form.name = ''
  form.shortName = ''
  form.description = ''
  form.feeYuan = '0.00'
  form.capacityReduction = '0'
  form.sortOrder = '0'
  form.isActive = true
}

function initDialog(): void {
  if (props.region) regionToForm(props.region)
  else resetToDefaults()
  snapshot.value = regionFormComparable(form)
  submitErrorMessage.value = ''
  submitErrorField.value = ''
  noChanges.value = false
  void nextTick(() => formRef.value?.clearValidate())
  emit('dirty-change', false)
}

watch(
  [() => props.modelValue, () => props.region?.id],
  ([open]) => {
    if (open) initDialog()
    else {
      emit('dirty-change', false)
      submitErrorMessage.value = ''
      submitErrorField.value = ''
      noChanges.value = false
    }
  },
)

function handleBeforeClose(done: () => void): void {
  if (saving.value) return
  done()
}

function parseFormValues(): RegionParsedValues | null {
  const fee = parseSettingsMoney(form.feeYuan, '配送费')
  const capacity = parseIntegerInput(form.capacityReduction, { min: 0, max: 1000 })
  const sortOrder = parseIntegerInput(form.sortOrder, { min: 0, max: 100_000 })
  if (!fee.ok || !capacity.ok || !sortOrder.ok) return null
  return {
    id: form.id.trim(),
    name: form.name.trim(),
    shortName: form.shortName.trim(),
    description: form.description.trim(),
    feeCents: fee.cents,
    capacityReduction: capacity.value,
    sortOrder: sortOrder.value,
    isActive: form.isActive,
  }
}

async function confirmDisableIfNeeded(region: DeliveryRegionSettings): Promise<boolean> {
  if (!region.isActive || form.isActive) return true
  try {
    await ElMessageBox.confirm(
      `停用片区「${region.name}」后：顾客端 /checkout/options 不再返回该片区，新试算（Quote）会返回 REGION_INVALID，新订单会被拒绝；历史订单保留片区快照，片区记录不会被删除，可随时重新启用。`,
      `确认停用片区「${region.name}」？`,
      {
        confirmButtonText: '确认停用片区',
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

async function handleSubmit(): Promise<void> {
  if (saving.value) return
  if (!formRef.value) return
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
  const parsed = parseFormValues()
  if (!parsed) {
    submitErrorMessage.value = '表单内容尚未通过校验，请检查金额与整数输入。'
    submitErrorField.value = ''
    return
  }

  if (props.region) {
    const payload = buildRegionUpdatePayload(props.region, parsed)
    if (Object.keys(payload).length === 0) {
      submitErrorMessage.value = ''
      submitErrorField.value = ''
      noChanges.value = true
      return
    }
    if (!(await confirmDisableIfNeeded(props.region))) return

    saving.value = true
    submitErrorMessage.value = ''
    submitErrorField.value = ''
    noChanges.value = false
    try {
      const updated = await updateDeliveryRegion(props.region.id, payload)
      emit('saved', updated, 'edit')
      visible.value = false
    } catch (error) {
      if (isAbortedError(error)) return
      submitErrorMessage.value = getAdminErrorMessage(error, '片区保存失败，请稍后重试')
      submitErrorField.value = isAdminApiError(error) ? error.field ?? '' : ''
    } finally {
      saving.value = false
    }
    return
  }

  saving.value = true
  submitErrorMessage.value = ''
  submitErrorField.value = ''
  noChanges.value = false
  try {
    const created = await createDeliveryRegion(buildRegionCreatePayload(parsed))
    emit('saved', created, 'create')
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    submitErrorMessage.value = getAdminErrorMessage(error, '片区创建失败，请稍后重试')
    submitErrorField.value = isAdminApiError(error) ? error.field ?? '' : ''
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="isEdit && region ? `编辑配送片区 · ${region.name}` : '新建配送片区'"
    width="720px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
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

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="top"
      :disabled="saving"
      class="settings-form"
      @submit.prevent="handleSubmit"
    >
      <div class="settings-form-grid">
        <el-form-item
          :label="isEdit ? '片区 id（创建后不可修改）' : '片区 id（必填，创建后不可修改）'"
          prop="id"
          :error="serverFieldError('id')"
        >
          <el-input
            v-model="form.id"
            :disabled="isEdit || saving"
            maxlength="32"
            placeholder="例如 near-store、south-area"
            autocomplete="off"
            class="mono-input"
            aria-label="片区 id"
            @input="clearFeedback"
          />
          <p class="settings-field-hint">
            正则 <span class="mono">^[a-z0-9][a-z0-9_-]{0,31}$</span>。请使用有意义的小写短横线名称，创建后不可修改；重复 id 会返回 409 并在此弹窗显示原因。
          </p>
        </el-form-item>

        <el-form-item label="排序值 sortOrder" prop="sortOrder" :error="serverFieldError('sortOrder')">
          <el-input
            v-model="form.sortOrder"
            inputmode="numeric"
            maxlength="6"
            placeholder="非负整数，越小越靠前"
            autocomplete="off"
            aria-label="片区排序值"
            @input="clearFeedback"
          />
          <p class="settings-field-hint">0–100000 的整数；列表与公共配置按「排序值, id」升序排列。</p>
        </el-form-item>

        <el-form-item label="片区名称（必填）" prop="name" :error="serverFieldError('name')">
          <el-input
            v-model="form.name"
            maxlength="128"
            show-word-limit
            placeholder="展示在顾客端的片区名称"
            autocomplete="off"
            aria-label="片区名称"
            @input="clearFeedback"
          />
          <p class="settings-field-hint">对应 /checkout/options 的 deliveryRegions[].name，最多 128 字。</p>
        </el-form-item>

        <el-form-item label="片区简称 shortName（必填）" prop="shortName" :error="serverFieldError('shortName')">
          <el-input
            v-model="form.shortName"
            maxlength="64"
            show-word-limit
            placeholder="用于较窄位置的简短名称"
            autocomplete="off"
            aria-label="片区简称"
            @input="clearFeedback"
          />
          <p class="settings-field-hint">对应 deliveryRegions[].shortName，最多 64 字。</p>
        </el-form-item>

        <el-form-item label="配送费（元）" prop="feeYuan" :error="serverFieldError('feeCents')">
          <el-input
            v-model="form.feeYuan"
            inputmode="decimal"
            maxlength="16"
            placeholder="例如 6.00"
            autocomplete="off"
            aria-label="配送费（元）"
            @input="clearFeedback"
          >
            <template #suffix>元</template>
          </el-input>
          <p class="settings-field-hint">
            对应后端整数分 feeCents；按元输入，最多两位小数，提交时精确转换为整数分（0 元合法，不自动改写）。
            <template v-if="isEdit && region">
              当前后端值：{{ formatCentsDetail(region.feeCents) }}。
            </template>
          </p>
        </el-form-item>

        <el-form-item
          label="容量扣减 capacityReduction（0–1000 整数）"
          prop="capacityReduction"
          :error="serverFieldError('capacityReduction')"
        >
          <el-input
            v-model="form.capacityReduction"
            inputmode="numeric"
            maxlength="4"
            placeholder="0–1000 的整数"
            autocomplete="off"
            aria-label="容量扣减"
            @input="clearFeedback"
          >
            <template #suffix>个</template>
          </el-input>
          <p class="settings-field-hint">
            这是影响时段容量的真实参数：会从该片区可预约时段容量中扣减对应数量，最终可预约数以后端 availability 为准。
          </p>
        </el-form-item>

        <el-form-item label="片区描述（选填）" prop="description" class="span-2" :error="serverFieldError('description')">
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="2"
            maxlength="255"
            show-word-limit
            placeholder="说明片区覆盖范围（可留空）"
            aria-label="片区描述"
            @input="clearFeedback"
          />
          <p class="settings-field-hint">对应 deliveryRegions[].description，可留空；保存空描述会传空字符串。</p>
        </el-form-item>

        <el-form-item label="启用状态">
          <div class="settings-switch-row">
            <el-switch
              v-model="form.isActive"
              aria-label="片区是否启用"
              :disabled="saving"
              @change="clearFeedback"
            />
            <span class="settings-switch-row__label" :class="form.isActive ? 'is-on' : 'is-off'">
              {{ form.isActive ? '启用（对顾客开放）' : '停用（公共配置与新订单不可用）' }}
            </span>
          </div>
          <p class="settings-field-hint">
            启用片区会出现在顾客端 /checkout/options 并可用于新报价；停用后公共配置不返回，新 Quote 返回 REGION_INVALID 且新订单会被拒绝；历史订单保留片区快照。
          </p>
        </el-form-item>
      </div>

      <p class="settings-form-note">
        请求 {{ isEdit && region ? `PATCH /admin/settings/delivery-regions/${region.id}` : 'POST /admin/settings/delivery-regions' }}，只提交
        id（仅创建）、name、shortName、description、feeCents、capacityReduction、sortOrder、isActive 等允许字段；编辑时不发送
        id。配送片区不支持物理删除，停用后记录仍保留。
      </p>

      <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">保存片区</button>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSubmit">
          {{
            saving
              ? '正在保存…'
              : isEdit
                ? '保存修改'
                : '创建片区'
          }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.mono-input :deep(.el-input__inner) {
  font-family: var(--font-mono);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 640px) {
  .dialog-footer {
    flex-direction: row-reverse;
  }
  .dialog-footer .el-button {
    flex: 1;
    margin-left: 0;
  }
}
</style>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { ArrowDown, ArrowUp, Delete, Plus } from '@element-plus/icons-vue'
import { CUSTOMIZATION_GROUPS } from '@/types'
import type {
  CustomizationGroup,
  CustomizationOption,
  CustomizationOptionInput,
  CustomizationType,
  Product,
  ProductSku,
} from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import {
  fetchSkuCustomizations,
  replaceSkuCustomizations,
} from '@/services/catalogService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { showErrorToast } from '@/utils/feedback'
import { CUSTOMIZATION_GROUP_OPTIONS } from '@/utils/labels'
import { centsToYuanInput, formatMoney, parseYuanToCents } from '@/utils/money'
import { OPTION_ID_PATTERN, OPTION_VALUE_PATTERN, parseIntegerInput } from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  product: Product | null
  sku: ProductSku | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [skuId: string, options: CustomizationOption[]]
}>()

interface ChoiceForm {
  key: string
  value: string
  label: string
  priceYuan: string
  hint: string
  isExisting: boolean
}

interface OptionForm {
  key: string
  id: string
  isExisting: boolean
  type: CustomizationType
  label: string
  group: CustomizationGroup
  helpText: string
  required: boolean
  maxLength: string
  placeholder: string
  defaultValue: string
  choices: ChoiceForm[]
}

interface ChoiceErrors {
  value: string
  label: string
  priceYuan: string
  hint: string
}

interface OptionErrors {
  id: string
  label: string
  helpText: string
  maxLength: string
  placeholder: string
  defaultValue: string
  choices: string
  choiceErrors: Record<string, ChoiceErrors>
}

const MAX_OPTIONS = 20
const MAX_CHOICES = 50
const MAX_PRICE_DELTA_CENTS = 1_000_000

const gate = createLatestGate()

const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const saving = ref(false)
const submitError = ref('')
const showErrors = ref(false)
const touched = reactive<Record<string, boolean>>({})

const options = ref<OptionForm[]>([])
const originalIds = ref<string[]>([])
const originalLabels = ref<Record<string, string>>({})

let keySeq = 0
function nextKey(prefix: string): string {
  keySeq += 1
  return `${prefix}-${keySeq}`
}

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

function normalizeGroup(value: string): CustomizationGroup {
  return (CUSTOMIZATION_GROUPS as readonly string[]).includes(value)
    ? (value as CustomizationGroup)
    : 'cake'
}

function createChoice(): ChoiceForm {
  return {
    key: nextKey('ch'),
    value: '',
    label: '',
    priceYuan: '0.00',
    hint: '',
    isExisting: false,
  }
}

function toOptionForm(option: CustomizationOption): OptionForm {
  const type: CustomizationType = option.type === 'choice' ? 'choice' : 'text'
  return {
    key: nextKey('opt'),
    id: option.id,
    isExisting: true,
    type,
    label: option.label ?? '',
    group: normalizeGroup(option.group ?? 'cake'),
    helpText: option.helpText ?? '',
    required: Boolean(option.required),
    maxLength: option.maxLength != null ? String(option.maxLength) : '',
    placeholder: option.placeholder ?? '',
    defaultValue: option.defaultValue ?? '',
    choices:
      type === 'choice'
        ? (option.choices ?? []).map((choice) => ({
            key: nextKey('ch'),
            value: choice.value,
            label: choice.label,
            priceYuan: centsToYuanInput(choice.priceDeltaCents),
            hint: choice.hint ?? '',
            isExisting: true,
          }))
        : [],
  }
}

function resetDialogState(): void {
  options.value = []
  originalIds.value = []
  originalLabels.value = {}
  loadError.value = ''
  submitError.value = ''
  showErrors.value = false
  loading.value = false
  loaded.value = false
  for (const key of Object.keys(touched)) delete touched[key]
}

async function loadCustomizations(skuId: string): Promise<void> {
  const token = gate.begin()
  loading.value = true
  loaded.value = false
  loadError.value = ''
  submitError.value = ''
  try {
    const result = await fetchSkuCustomizations(skuId, token.signal)
    if (!token.isLatest()) return
    // 使用后端返回数据深拷贝到表单，未保存的编辑不会污染列表
    options.value = result.map((option) => toOptionForm(option))
    originalIds.value = result.map((option) => option.id)
    const labels: Record<string, string> = {}
    for (const option of result) labels[option.id] = option.label
    originalLabels.value = labels
    loaded.value = true
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    loadError.value = getAdminErrorMessage(error, '定制项读取失败，请稍后重试')
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

watch(
  [() => props.modelValue, () => props.sku?.id],
  ([open, skuId]) => {
    if (!open) {
      gate.cancel()
      return
    }
    if (!skuId) return
    resetDialogState()
    void loadCustomizations(skuId)
  },
)

function retryLoad(): void {
  if (!props.sku) return
  resetDialogState()
  void loadCustomizations(props.sku.id)
}

function handleBeforeClose(done: () => void): void {
  if (saving.value) return
  done()
}

function markTouched(key: string): void {
  touched[key] = true
}

function suggestOptionId(): string {
  const used = new Set(options.value.map((option) => option.id.trim()))
  let index = options.value.length + 1
  let candidate = `option_${index}`
  while (used.has(candidate)) {
    index += 1
    candidate = `option_${index}`
  }
  return candidate
}

function addOption(type: CustomizationType): void {
  if (saving.value || options.value.length >= MAX_OPTIONS) return
  const choiceType = type === 'choice'
  options.value = [
    ...options.value,
    {
      key: nextKey('opt'),
      id: suggestOptionId(),
      isExisting: false,
      type,
      label: '',
      group: 'cake',
      helpText: '',
      required: false,
      maxLength: '',
      placeholder: '',
      defaultValue: '',
      choices: choiceType ? [createChoice()] : [],
    },
  ]
}

function removeOption(index: number): void {
  if (saving.value) return
  options.value = options.value.filter((_, itemIndex) => itemIndex !== index)
}

function moveOption(index: number, delta: number): void {
  if (saving.value) return
  const target = index + delta
  if (target < 0 || target >= options.value.length) return
  const list = [...options.value]
  const current = list[index]!
  list[index] = list[target]!
  list[target] = current
  options.value = list
}

function ensureChoiceDefault(option: OptionForm): void {
  const values = option.choices
    .map((choice) => choice.value.trim())
    .filter((value) => value !== '')
  if (!values.includes(option.defaultValue.trim())) {
    option.defaultValue = values[0] ?? ''
  } else {
    option.defaultValue = option.defaultValue.trim()
  }
}

function setOptionType(option: OptionForm, type: CustomizationType): void {
  if (saving.value || option.type === type) return
  option.type = type
  if (type === 'choice') {
    option.maxLength = ''
    option.placeholder = ''
    if (option.choices.length === 0) option.choices.push(createChoice())
    ensureChoiceDefault(option)
  } else {
    option.choices = []
    option.defaultValue = ''
  }
}

function addChoice(option: OptionForm): void {
  if (saving.value || option.choices.length >= MAX_CHOICES) return
  option.choices.push(createChoice())
}

function removeChoice(option: OptionForm, index: number): void {
  if (saving.value || option.choices.length <= 1) return
  option.choices.splice(index, 1)
  ensureChoiceDefault(option)
}

function setChoiceValue(option: OptionForm, choice: ChoiceForm, raw: string): void {
  if (choice.isExisting) return
  const oldTrimmed = choice.value.trim()
  const wasDefault = oldTrimmed !== '' && option.defaultValue === oldTrimmed
  choice.value = raw
  if (wasDefault) {
    option.defaultValue = raw.trim()
  } else {
    ensureChoiceDefault(option)
  }
}

function validChoiceOptions(option: OptionForm): ChoiceForm[] {
  const seen = new Set<string>()
  const result: ChoiceForm[] = []
  for (const choice of option.choices) {
    const value = choice.value.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(choice)
  }
  return result
}

function choicePriceHint(choice: ChoiceForm): string {
  const parsed = parseYuanToCents(choice.priceYuan)
  if (!parsed.ok) return '按元填写，最多两位小数；精确转换为整数分提交（非负）。'
  if (parsed.cents > MAX_PRICE_DELTA_CENTS) {
    return `= ${parsed.cents} 分，超过后端上限 ${MAX_PRICE_DELTA_CENTS} 分（¥10,000.00）`
  }
  return `= ${parsed.cents} 分（${formatMoney(parsed.cents)}）`
}

const validation = computed(() => {
  const errors: Record<string, OptionErrors> = {}
  const messages: string[] = []
  if (options.value.length > MAX_OPTIONS) {
    messages.push(`单个 SKU 最多配置 ${MAX_OPTIONS} 个定制项`)
  }

  const idCounts = new Map<string, number>()
  for (const option of options.value) {
    const id = option.id.trim()
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
  }

  options.value.forEach((option, optionIndex) => {
    const optionErrors: OptionErrors = {
      id: '',
      label: '',
      helpText: '',
      maxLength: '',
      placeholder: '',
      defaultValue: '',
      choices: '',
      choiceErrors: {},
    }
    const prefix = option.label.trim() || `第 ${optionIndex + 1} 项`

    const id = option.id.trim()
    if (!id) {
      optionErrors.id = '请填写定制项 id'
    } else if (!OPTION_ID_PATTERN.test(id)) {
      optionErrors.id =
        'id 需以小写字母开头，仅含小写字母、数字、下划线、连字符，最长 64 位'
    } else if ((idCounts.get(id) ?? 0) > 1) {
      optionErrors.id = '同一 SKU 下定制项 id 不能重复'
    }
    if (optionErrors.id) messages.push(`${prefix}：${optionErrors.id}`)

    const label = option.label.trim()
    if (!label) {
      optionErrors.label = '请填写定制项标题'
    } else if (label.length > 128) {
      optionErrors.label = '定制项标题最多 128 个字'
    }
    if (optionErrors.label) messages.push(`${prefix}：${optionErrors.label}`)

    if (option.helpText.trim().length > 255) {
      optionErrors.helpText = '辅助说明最多 255 个字'
      messages.push(`${prefix}：${optionErrors.helpText}`)
    }

    if (option.type === 'text') {
      const maxRaw = option.maxLength.trim()
      let maxLength: number | null = null
      if (maxRaw) {
        const parsed = parseIntegerInput(maxRaw, { min: 1, max: 255 })
        if (!parsed.ok) {
          optionErrors.maxLength = '最大字数需为 1–255 的整数（留空表示不限制）'
        } else {
          maxLength = parsed.value
        }
      }
      if (optionErrors.maxLength) messages.push(`${prefix}：${optionErrors.maxLength}`)

      if (option.placeholder.trim().length > 255) {
        optionErrors.placeholder = '占位提示最多 255 个字'
        messages.push(`${prefix}：${optionErrors.placeholder}`)
      }

      if (option.defaultValue.length > 255) {
        optionErrors.defaultValue = '默认值最多 255 个字'
      } else if (maxLength !== null && option.defaultValue.length > maxLength) {
        optionErrors.defaultValue = `默认值长度不能超过最大字数 ${maxLength}`
      }
      if (optionErrors.defaultValue) messages.push(`${prefix}：${optionErrors.defaultValue}`)
    } else {
      if (option.choices.length === 0) {
        optionErrors.choices = '选项型定制项至少需要 1 个选项'
      } else if (option.choices.length > MAX_CHOICES) {
        optionErrors.choices = `单个定制项最多 ${MAX_CHOICES} 个选项`
      }
      if (optionErrors.choices) messages.push(`${prefix}：${optionErrors.choices}`)

      const valueCounts = new Map<string, number>()
      for (const choice of option.choices) {
        const value = choice.value.trim()
        valueCounts.set(value, (valueCounts.get(value) ?? 0) + 1)
      }

      const choiceErrors: Record<string, ChoiceErrors> = {}
      option.choices.forEach((choice, choiceIndex) => {
        const errorsForChoice: ChoiceErrors = {
          value: '',
          label: '',
          priceYuan: '',
          hint: '',
        }
        const choiceLabel = choice.label.trim() || `第 ${choiceIndex + 1} 个选项`
        const value = choice.value.trim()
        if (!value) {
          errorsForChoice.value = '请填写选项 value'
        } else if (!OPTION_VALUE_PATTERN.test(value)) {
          errorsForChoice.value =
            'value 需以字母或数字开头，仅含字母、数字、下划线、连字符，最长 64 位'
        } else if ((valueCounts.get(value) ?? 0) > 1) {
          errorsForChoice.value = '同一选项下 value 不能重复'
        }
        if (errorsForChoice.value) messages.push(`${prefix} · ${choiceLabel}：${errorsForChoice.value}`)

        const choiceLabelText = choice.label.trim()
        if (!choiceLabelText) {
          errorsForChoice.label = '请填写选项标题'
        } else if (choiceLabelText.length > 128) {
          errorsForChoice.label = '选项标题最多 128 个字'
        }
        if (errorsForChoice.label) messages.push(`${prefix} · ${choiceLabel}：${errorsForChoice.label}`)

        const price = parseYuanToCents(choice.priceYuan)
        if (!price.ok) {
          errorsForChoice.priceYuan =
            price.reason === 'empty'
              ? '请输入价差（元），可为 0'
              : price.reason === 'range'
                ? '价差超出范围'
                : '请输入正确的价差（元），最多两位小数，不可为负'
        } else if (price.cents > MAX_PRICE_DELTA_CENTS) {
          errorsForChoice.priceYuan = '价差不能超过 ¥10,000.00（1000000 分）'
        }
        if (errorsForChoice.priceYuan) {
          messages.push(`${prefix} · ${choiceLabel}：${errorsForChoice.priceYuan}`)
        }

        if (choice.hint.trim().length > 128) {
          errorsForChoice.hint = '选项提示最多 128 个字'
          messages.push(`${prefix} · ${choiceLabel}：${errorsForChoice.hint}`)
        }
        choiceErrors[choice.key] = errorsForChoice
      })
      optionErrors.choiceErrors = choiceErrors

      const validValues = option.choices
        .map((choice) => choice.value.trim())
        .filter((value) => value !== '')
      if (
        option.choices.length > 0 &&
        !validValues.includes(option.defaultValue.trim())
      ) {
        optionErrors.defaultValue = '默认选项必须是某个合法选项的 value'
        messages.push(`${prefix}：${optionErrors.defaultValue}`)
      }
    }

    errors[option.key] = optionErrors
  })

  return { errors, messages }
})

function optionError(
  option: OptionForm,
  field: 'id' | 'label' | 'helpText' | 'maxLength' | 'placeholder' | 'defaultValue' | 'choices',
): string {
  if (!showErrors.value && !touched[`${option.key}:${field}`]) return ''
  return validation.value.errors[option.key]?.[field] ?? ''
}

function choiceError(
  option: OptionForm,
  choice: ChoiceForm,
  field: 'value' | 'label' | 'priceYuan' | 'hint',
): string {
  if (!showErrors.value && !touched[`${choice.key}:${field}`]) return ''
  return validation.value.errors[option.key]?.choiceErrors[choice.key]?.[field] ?? ''
}

function buildPayload(): CustomizationOptionInput[] {
  return options.value.map((option) => {
    const base = {
      id: option.id.trim(),
      label: option.label.trim(),
      group: option.group,
      helpText: option.helpText.trim() || null,
      required: option.required,
    }
    if (option.type === 'text') {
      const maxRaw = option.maxLength.trim()
      let maxLength: number | null = null
      if (maxRaw) {
        const parsed = parseIntegerInput(maxRaw, { min: 1, max: 255 })
        if (parsed.ok) maxLength = parsed.value
      }
      // 文本项：不发送 choices；placeholder / maxLength 允许 null
      return {
        ...base,
        type: 'text' as const,
        maxLength,
        placeholder: option.placeholder.trim() || null,
        defaultValue: option.defaultValue,
      }
    }
    // 选项项：不发送 maxLength / placeholder
    return {
      ...base,
      type: 'choice' as const,
      defaultValue: option.defaultValue.trim(),
      choices: option.choices.map((choice) => {
        const parsed = parseYuanToCents(choice.priceYuan)
        return {
          value: choice.value.trim(),
          label: choice.label.trim(),
          priceDeltaCents: parsed.ok ? parsed.cents : 0,
          hint: choice.hint.trim() || null,
        }
      }),
    }
  })
}

async function confirmSoftDisable(): Promise<boolean> {
  const currentIds = new Set(options.value.map((option) => option.id.trim()))
  const removedIds = originalIds.value.filter((id) => !currentIds.has(id))
  if (removedIds.length === 0) return true
  const removedText = removedIds
    .map((id) => `「${originalLabels.value[id] || id}」(${id})`)
    .join('、')
  const emptying = options.value.length === 0
  try {
    await ElMessageBox.confirm(
      emptying
        ? `保存后该 SKU 的定制项模板将全部停用（${removedText}）。这只是停用模板：不影响历史订单中的定制快照；顾客端之后的结算试算与新订单不再提供这些定制项，已存在的未完成购物袋再次试算时会按新规则校验。`
        : `保存后将停用以下定制项模板：${removedText}。这只是停用模板：不影响历史订单中的定制快照；顾客端之后的结算试算与新订单不再提供这些定制项，已存在的未完成购物袋再次试算时会按新规则校验。`,
      emptying ? '确认保存空的定制项模板？' : '确认停用被移除的定制项？',
      {
        confirmButtonText: '确认保存并停用',
        cancelButtonText: '返回检查',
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
  if (saving.value || !loaded.value || !props.sku) return
  showErrors.value = true
  if (validation.value.messages.length > 0) {
    submitError.value = ''
    const firstFew = validation.value.messages.slice(0, 3).join('；')
    const more =
      validation.value.messages.length > 3
        ? ` 等共 ${validation.value.messages.length} 处`
        : ''
    showErrorToast(`请先修正定制项中的填写问题：${firstFew}${more}`)
    return
  }

  if (!(await confirmSoftDisable())) return

  const payload = buildPayload()
  const skuId = props.sku.id
  saving.value = true
  submitError.value = ''
  try {
    // PUT 整组有序数组；返回最新定义，父页面据此更新对应 SKU
    const latest = await replaceSkuCustomizations(skuId, payload)
    emit('saved', skuId, latest)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    // 后端拒绝：保留当前全部表单输入与滚动位置（错误在固定 footer 与浮层提示中展示）
    const message = getAdminErrorMessage(error, '定制项保存失败，请稍后重试')
    const field = isAdminApiError(error) ? error.field ?? '' : ''
    submitError.value = field ? `${message}（字段：${field}）` : message
    showErrorToast(`定制项保存失败：${submitError.value}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="sku ? `定制项 · ${sku.specLabel}` : '定制项'"
    width="980px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <div v-if="product && sku" class="identity-strip">
      <span>所属商品 · {{ product.name }}</span>
      <span>SKU 规格 · {{ sku.specLabel }}</span>
      <span>SKU 编码 · <span class="mono">{{ sku.code }}</span></span>
      <span>SKU ID · <span class="mono">{{ sku.id }}</span></span>
      <span>当前 {{ loaded ? options.length : '—' }} / 20 项</span>
    </div>

    <div v-if="loading" class="loading-box" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在读取定制项…</span>
      <el-skeleton animated :rows="6" />
    </div>

    <div v-else-if="loadError" class="load-error">
      <ErrorState
        title="定制项读取失败"
        :message="loadError"
        retry-label="重新读取定制项"
        @retry="retryLoad"
      />
    </div>

    <el-form
      v-else-if="loaded"
      label-position="top"
      class="editor-form"
      @submit.prevent
    >
      <el-alert type="info" :closable="false" show-icon class="dialog-alert">
        <template #title>
          保存会整组替换该 SKU 的定制项，数组顺序即顾客端展示顺序。
        </template>
        删除已有模板项或整体保存空数组只会停用模板，不影响历史订单中的定制快照；规则变化立即用于顾客端后续试算与新报价，已存在的未完成购物袋再次试算时会按新规则校验。
      </el-alert>

      <div class="editor-toolbar">
        <div class="editor-toolbar__meta">
          <span class="count-chip">{{ options.length }} / {{ MAX_OPTIONS }} 项</span>
          <span class="editor-toolbar__hint">
            使用上移 / 下移调整顺序；最多 20 项，选项项最多 50 个 choice
          </span>
        </div>
        <div class="editor-toolbar__actions">
          <el-button
            :icon="Plus"
            :disabled="saving || options.length >= MAX_OPTIONS"
            @click="addOption('text')"
          >
            添加文本项
          </el-button>
          <el-button
            :icon="Plus"
            :disabled="saving || options.length >= MAX_OPTIONS"
            @click="addOption('choice')"
          >
            添加选项项
          </el-button>
        </div>
      </div>

      <div v-if="options.length === 0" class="empty-box">
        <p class="empty-box__title">该 SKU 还没有定制项模板</p>
        <p class="empty-box__text">
          可添加文本项（例如生日牌文字）或选项项（例如蜡烛、礼盒）。保存空数组是合法操作，表示不提供任何定制项；保存后顾客端后续试算与新报价按新规则校验。
        </p>
        <div class="empty-box__actions">
          <el-button
            type="primary"
            plain
            :icon="Plus"
            :disabled="saving || options.length >= MAX_OPTIONS"
            @click="addOption('text')"
          >
            添加文本项
          </el-button>
          <el-button
            type="primary"
            plain
            :icon="Plus"
            :disabled="saving || options.length >= MAX_OPTIONS"
            @click="addOption('choice')"
          >
            添加选项项
          </el-button>
        </div>
      </div>

      <div v-else class="option-list">
        <article
          v-for="(option, index) in options"
          :key="option.key"
          class="option-card"
          :aria-label="`定制项 ${index + 1} ${option.label || option.id}`"
        >
          <header class="option-card__head">
            <div class="option-card__title">
              <span class="option-index num">#{{ index + 1 }}</span>
              <el-tag
                size="small"
                :type="option.isExisting ? 'info' : 'success'"
                effect="plain"
              >
                {{ option.isExisting ? '已有模板项' : '新增项' }}
              </el-tag>
              <el-radio-group
                :model-value="option.type"
                size="small"
                :disabled="saving"
                :aria-label="`第 ${index + 1} 个定制项类型`"
                @update:model-value="(value: string | number | boolean | undefined) => setOptionType(option, value === 'choice' ? 'choice' : 'text')"
              >
                <el-radio-button value="text">文本项 text</el-radio-button>
                <el-radio-button value="choice">选项项 choice</el-radio-button>
              </el-radio-group>
              <span v-if="option.isExisting" class="option-card__id-hint">
                已有项 id / value 只读
              </span>
            </div>
            <div class="option-card__ops">
              <el-button
                size="small"
                :icon="ArrowUp"
                :disabled="saving || index === 0"
                :aria-label="`上移第 ${index + 1} 个定制项`"
                title="上移"
                @click="moveOption(index, -1)"
              />
              <el-button
                size="small"
                :icon="ArrowDown"
                :disabled="saving || index === options.length - 1"
                :aria-label="`下移第 ${index + 1} 个定制项`"
                title="下移"
                @click="moveOption(index, 1)"
              />
              <el-button
                size="small"
                type="danger"
                plain
                :icon="Delete"
                :disabled="saving"
                @click="removeOption(index)"
              >
                删除项
              </el-button>
            </div>
          </header>

          <div class="form-grid">
            <el-form-item label="定制项 id" required :error="optionError(option, 'id')">
              <el-input
                :model-value="option.id"
                :readonly="option.isExisting"
                :disabled="saving"
                maxlength="64"
                placeholder="例如 birthday_plaque"
                class="mono-input"
                :aria-label="`第 ${index + 1} 个定制项 id`"
                @update:model-value="(value: string) => { if (!option.isExisting) option.id = value }"
                @blur="markTouched(`${option.key}:id`)"
              />
              <p class="field-hint">
                新项 id 正则 <span class="mono">^[a-z][a-z0-9_-]{0,63}$</span>，同一 SKU 内唯一。已有项 id 只读，避免被后端视为移除旧项再新增。
              </p>
            </el-form-item>
            <el-form-item label="标题 label" required :error="optionError(option, 'label')">
              <el-input
                v-model="option.label"
                maxlength="128"
                :disabled="saving"
                placeholder="例如：生日牌文字"
                :aria-label="`第 ${index + 1} 个定制项标题`"
                @blur="markTouched(`${option.key}:label`)"
              />
              <p class="field-hint">标题必填，最多 128 个字。</p>
            </el-form-item>
            <el-form-item label="分组 group" required>
              <el-select
                v-model="option.group"
                :disabled="saving"
                style="width: 100%"
                :aria-label="`第 ${index + 1} 个定制项分组`"
              >
                <el-option
                  v-for="group in CUSTOMIZATION_GROUP_OPTIONS"
                  :key="group.value"
                  :value="group.value"
                  :label="`${group.label}（${group.value}）`"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="是否必填 required">
              <div class="switch-box">
                <el-switch
                  v-model="option.required"
                  :disabled="saving"
                  :aria-label="`第 ${index + 1} 个定制项是否必填`"
                />
                <span class="switch-box__label" :class="option.required ? 'is-on' : 'is-off'">
                  {{ option.required ? '必填' : '选填' }}
                </span>
              </div>
            </el-form-item>
            <el-form-item
              label="辅助说明 helpText（选填，最多 255 字）"
              :error="optionError(option, 'helpText')"
              class="span-2"
            >
              <el-input
                v-model="option.helpText"
                maxlength="255"
                :disabled="saving"
                placeholder="展示给顾客的补充说明"
                @blur="markTouched(`${option.key}:helpText`)"
              />
            </el-form-item>
          </div>

          <template v-if="option.type === 'text'">
            <div class="form-grid form-grid--three">
              <el-form-item
                label="最大字数 maxLength（1–255，可留空）"
                :error="optionError(option, 'maxLength')"
              >
                <el-input
                  v-model="option.maxLength"
                  inputmode="numeric"
                  maxlength="3"
                  :disabled="saving"
                  placeholder="留空表示不限制"
                  @blur="markTouched(`${option.key}:maxLength`)"
                >
                  <template #suffix>字</template>
                </el-input>
                <p class="field-hint">留空不提交 maxLength；填写时需为 1–255。</p>
              </el-form-item>
              <el-form-item
                label="占位提示 placeholder（选填，最多 255 字）"
                :error="optionError(option, 'placeholder')"
              >
                <el-input
                  v-model="option.placeholder"
                  maxlength="255"
                  :disabled="saving"
                  placeholder="例如：小满 生日快乐"
                  @blur="markTouched(`${option.key}:placeholder`)"
                />
              </el-form-item>
              <el-form-item
                label="默认值 defaultValue（可留空）"
                :error="optionError(option, 'defaultValue')"
              >
                <el-input
                  v-model="option.defaultValue"
                  maxlength="255"
                  :disabled="saving"
                  placeholder="默认文字，不得超过最大字数"
                  @blur="markTouched(`${option.key}:defaultValue`)"
                />
                <p class="field-hint">默认值长度不能超过 maxLength；未设 maxLength 时最多 255 字。</p>
              </el-form-item>
            </div>
          </template>

          <template v-else>
            <div class="choices-block">
              <div class="choices-block__head">
                <span class="choices-block__title">
                  选项列表（至少 1 个，最多 {{ MAX_CHOICES }} 个）
                  <span class="count-chip">{{ option.choices.length }}</span>
                </span>
                <el-button
                  size="small"
                  plain
                  type="primary"
                  :icon="Plus"
                  :disabled="saving || option.choices.length >= MAX_CHOICES"
                  @click="addChoice(option)"
                >
                  添加选项
                </el-button>
              </div>
              <p v-if="optionError(option, 'choices')" class="field-error" role="alert">
                {{ optionError(option, 'choices') }}
              </p>

              <div class="choice-list">
                <div
                  v-for="(choice, choiceIndex) in option.choices"
                  :key="choice.key"
                  class="choice-card"
                >
                  <div class="choice-card__head">
                    <span class="choice-card__title">
                      选项 {{ choiceIndex + 1 }}
                      <el-tag v-if="choice.isExisting" size="small" type="info" effect="plain">
                        已有选项
                      </el-tag>
                    </span>
                    <el-button
                      size="small"
                      type="danger"
                      plain
                      :icon="Delete"
                      :disabled="saving || option.choices.length <= 1"
                      :title="option.choices.length <= 1 ? '至少保留一个选项' : ''"
                      @click="removeChoice(option, choiceIndex)"
                    >
                      删除选项
                    </el-button>
                  </div>
                  <div class="form-grid">
                    <el-form-item
                      label="选项 value（唯一标识）"
                      required
                      :error="choiceError(option, choice, 'value')"
                    >
                      <el-input
                        :model-value="choice.value"
                        :readonly="choice.isExisting"
                        :disabled="saving"
                        maxlength="64"
                        class="mono-input"
                        placeholder="例如 classic"
                        :aria-label="`第 ${choiceIndex + 1} 个选项 value`"
                        @update:model-value="(value: string) => setChoiceValue(option, choice, value)"
                        @blur="markTouched(`${choice.key}:value`)"
                      />
                      <p class="field-hint">
                        {{
                          choice.isExisting
                            ? '已有选项 value 只读，避免被后端视为删除旧选项再新增。'
                            : '正则 ^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$，同一选项内唯一。'
                        }}
                      </p>
                    </el-form-item>
                    <el-form-item
                      label="选项标题 label"
                      required
                      :error="choiceError(option, choice, 'label')"
                    >
                      <el-input
                        v-model="choice.label"
                        maxlength="128"
                        :disabled="saving"
                        placeholder="例如：原色细蜡烛 · 6 支"
                        :aria-label="`第 ${choiceIndex + 1} 个选项标题`"
                        @blur="markTouched(`${choice.key}:label`)"
                      />
                    </el-form-item>
                    <el-form-item
                      label="价差（元，非负）"
                      required
                      :error="choiceError(option, choice, 'priceYuan')"
                    >
                      <el-input
                        v-model="choice.priceYuan"
                        inputmode="decimal"
                        maxlength="12"
                        :disabled="saving"
                        placeholder="例如 0.00 或 3.00"
                        :aria-label="`第 ${choiceIndex + 1} 个选项价差（元）`"
                        @blur="markTouched(`${choice.key}:priceYuan`)"
                      >
                        <template #suffix>元</template>
                      </el-input>
                      <p class="field-hint">{{ choicePriceHint(choice) }}</p>
                    </el-form-item>
                    <el-form-item
                      label="提示 hint（选填，最多 128 字）"
                      :error="choiceError(option, choice, 'hint')"
                    >
                      <el-input
                        v-model="choice.hint"
                        maxlength="128"
                        :disabled="saving"
                        placeholder="展示给顾客的补充提示"
                        @blur="markTouched(`${choice.key}:hint`)"
                      />
                    </el-form-item>
                  </div>
                </div>
              </div>

              <el-form-item
                label="默认选项 defaultValue（必须是上面某个合法 value）"
                :error="optionError(option, 'defaultValue')"
              >
                <el-select
                  v-model="option.defaultValue"
                  :disabled="saving || validChoiceOptions(option).length === 0"
                  placeholder="先填写选项 value"
                  style="width: 100%; max-width: 420px"
                  :aria-label="`第 ${index + 1} 个定制项默认选项`"
                >
                  <el-option
                    v-for="choice in validChoiceOptions(option)"
                    :key="choice.key"
                    :value="choice.value.trim()"
                    :label="`${choice.label.trim() || '未命名选项'}（${choice.value.trim()}）`"
                  />
                </el-select>
                <p class="field-hint">
                  选项型必须有默认值，且必须是某个现有选项的 value；删除默认选项时会自动改选第一个合法选项。
                </p>
              </el-form-item>
            </div>
          </template>
        </article>
      </div>

      <p class="form-note">
        仅提交后端允许的字段：{ id, type, label, group, helpText, required, defaultValue, maxLength?, placeholder?（仅 text）, choices?（仅 choice）}；文本项不发送 choices，选项项不发送 maxLength / placeholder；价差按元填写后精确转换为整数分。已有 id / value 只读；最多 20 项。
      </p>
    </el-form>

    <template #footer>
      <div class="footer-wrap">
        <el-alert
          v-if="submitError"
          class="footer-alert"
          type="error"
          show-icon
          :title="submitError"
          @close="submitError = ''"
        />
        <div class="dialog-footer">
          <el-button :disabled="saving" @click="visible = false">取消</el-button>
          <el-button
            type="primary"
            :loading="saving"
            :disabled="saving || !loaded"
            @click="handleSubmit"
          >
            {{ saving ? '正在保存…' : '保存定制项' }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.identity-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 8px;
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--text-soft);
}

.identity-strip > span {
  padding: 2px 8px;
  border-radius: 5px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.loading-box {
  padding: 6px 4px 14px;
}

.load-error {
  padding: 4px 0 12px;
}

.dialog-alert {
  margin-bottom: 12px;
}

.editor-form :deep(.el-form-item) {
  margin-bottom: 12px;
}

.editor-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 10px;
}

.editor-toolbar__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12px;
  font-weight: 650;
}

.editor-toolbar__hint {
  font-size: 12px;
  color: var(--text-soft);
}

.editor-toolbar__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.empty-box {
  padding: 16px 14px;
  border-radius: 12px;
  border: 1px dashed var(--line);
  background: var(--surface-muted);
}

.empty-box__title {
  font-size: 14px;
  font-weight: 650;
  color: var(--text);
}

.empty-box__text {
  margin-top: 4px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.empty-box__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.option-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.option-card {
  padding: 12px 14px 4px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.option-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 10px;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px dashed var(--line);
}

.option-card__title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}

.option-index {
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 24px;
  padding: 0 6px;
  border-radius: 7px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12.5px;
  font-weight: 700;
}

.option-card__id-hint {
  font-size: 11.5px;
  color: var(--text-soft);
}

.option-card__ops {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;
}

.form-grid--three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.span-2 {
  grid-column: 1 / -1;
}

.field-hint {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.field-error {
  margin-bottom: 8px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--danger-ink);
}

.mono-input :deep(.el-input__inner) {
  font-family: var(--font-mono);
}

.switch-box {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
}

.switch-box__label {
  font-size: 13px;
  font-weight: 600;
}

.switch-box__label.is-on {
  color: var(--success-ink);
}

.switch-box__label.is-off {
  color: var(--muted-ink);
}

.choices-block {
  margin-top: 4px;
  padding: 10px 12px 2px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
}

.choices-block__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-bottom: 8px;
}

.choices-block__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 650;
  color: var(--text-regular);
}

.choice-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 10px;
}

.choice-card {
  padding: 10px 12px 0;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
}

.choice-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-bottom: 8px;
}

.choice-card__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-regular);
}

.form-note {
  margin-top: 12px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px dashed var(--line);
  overflow-wrap: anywhere;
}

.footer-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.footer-alert {
  text-align: left;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 760px) {
  .form-grid,
  .form-grid--three {
    grid-template-columns: 1fr;
  }
  .option-card {
    padding: 10px 10px 2px;
  }
  .choices-block {
    padding: 8px 8px 2px;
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

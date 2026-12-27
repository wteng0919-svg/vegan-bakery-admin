<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { FULFILLMENTS } from '@/types'
import type {
  Fulfillment,
  Product,
  ProductSku,
  SkuUpdatePayload,
} from '@/types'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { updateAdminSku } from '@/services/catalogService'
import {
  availableFulfillmentsForChannels,
  orderFulfillments,
} from '@/utils/catalog'
import { getChannelLabel } from '@/utils/labels'
import {
  centsToYuanInput,
  formatMoney,
  formatSignedMoney,
  parseYuanToCents,
  yuanParseErrorMessage,
} from '@/utils/money'
import {
  SKU_CODE_PATTERN,
  integerErrorText,
  parseIntegerInput,
  sameStringSet,
} from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  product: Product | null
  sku: ProductSku | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [product: Product, skuId: string, trackInventoryChanged: boolean]
  'edit-customizations': [product: Product, sku: ProductSku]
}>()

const SORT_MIN = -2_147_483_648
const SORT_MAX = 2_147_483_647

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitError = ref('')
const noChanges = ref(false)

const form = reactive({
  specLabel: '',
  code: '',
  priceYuan: '',
  maxPerOrder: '',
  fulfillments: [] as Fulfillment[],
  isActive: true,
  trackInventory: false,
  sortOrder: '0',
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const priceParse = computed(() => parseYuanToCents(form.priceYuan))

const priceHint = computed<{ tone: 'muted' | 'ok' | 'warn' | 'error'; text: string }>(() => {
  const result = priceParse.value
  if (!result.ok) {
    if (result.reason === 'empty') {
      return { tone: 'error', text: '请输入售价（元），最多两位小数，提交时会转换为整数分。' }
    }
    return { tone: 'error', text: yuanParseErrorMessage(result) }
  }
  const original = props.sku?.priceCents
  if (original !== undefined && result.cents === original) {
    return {
      tone: 'muted',
      text: `与当前价格一致：${result.cents} 分（${formatMoney(result.cents)}），不会提交 priceCents。`,
    }
  }
  if (result.cents === 0) {
    return {
      tone: 'warn',
      text: '0 元将原样提交为 0 分；是否允许由后端校验，前端不会悄悄改写为其他价格。',
    }
  }
  return {
    tone: 'ok',
    text: `将精确提交 ${result.cents} 分（${formatMoney(result.cents)}）：按元字符串换算整数分，不使用浮点乘法。`,
  }
})

const trackInventoryChanged = computed(
  () => Boolean(props.sku) && form.trackInventory !== Boolean(props.sku?.trackInventory),
)

const trackInventoryWarning = computed(() => {
  if (!trackInventoryChanged.value || !props.sku) return ''
  return form.trackInventory
    ? '库存管理将开启（尚未保存）：该 SKU 从「制作产能」改为「库存管理」，会影响库存页展示以及下单时的库存预占/扣减。后端会创建库存记录（初始为 0）；库存具体数量请保存后到「产能与库存 → 可售库存」调整，本弹窗不提交 stockQuantity，避免覆盖已有预占与已售出。'
    : '库存管理将关闭（尚未保存）：该 SKU 从「库存管理」改为「制作产能」，不再按库存预占和扣减下单；已有库存记录保留但不再参与校验。请到「产能与库存 → SKU 每日制作能力」确认每日制作上限；本弹窗不提交 stockQuantity。'
})

const availableFulfillments = computed(() =>
  availableFulfillmentsForChannels(props.product?.channels ?? []),
)

const incompatibleFulfillments = computed(() =>
  form.fulfillments.filter((fulfillment) => !availableFulfillments.value.includes(fulfillment)),
)

const fulfillmentOptions = computed(() => {
  const options: { value: Fulfillment; allowed: boolean }[] = []
  for (const option of FULFILLMENTS) {
    const allowed = availableFulfillments.value.includes(option)
    if (allowed || form.fulfillments.includes(option)) {
      options.push({ value: option, allowed })
    }
  }
  return options
})

function fulfillmentName(value: Fulfillment): string {
  if (value === 'pickup') return '到店自取'
  if (value === 'local_delivery') return '同城配送'
  return '全国快递'
}

const specRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const text = (value ?? '').trim()
    if (!text) {
      callback(new Error('请填写 SKU 规格'))
      return
    }
    if (text.length > 128) {
      callback(new Error('SKU 规格最多 128 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const codeRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const text = (value ?? '').trim()
    if (!text) {
      callback(new Error('请填写 SKU 编码'))
      return
    }
    if (!SKU_CODE_PATTERN.test(text)) {
      callback(
        new Error(
          'SKU 编码只能使用字母、数字、点、下划线、连字符，须以字母或数字开头，最多 64 位（全局唯一）',
        ),
      )
      return
    }
    callback()
  },
  trigger: 'blur',
}

const priceRule = {
  validator: (_rule: unknown, _value: unknown, callback: (error?: Error) => void): void => {
    const result = priceParse.value
    if (!result.ok) {
      callback(new Error(yuanParseErrorMessage(result)))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const maxPerOrderRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseIntegerInput(value ?? '', { min: 1, max: 99 })
    if (!result.ok) {
      callback(new Error(integerErrorText(result, '每单限购', ' 1–99 的整数')))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const fulfillmentsRule = {
  validator: (_rule: unknown, _value: unknown, callback: (error?: Error) => void): void => {
    if (form.fulfillments.length === 0) {
      callback(new Error('至少保留一种履约方式'))
      return
    }
    // 通道与履约方式的最终兼容性以后端校验为准（前端已限制可选组合并在不匹配时给出警告）
    callback()
  },
  trigger: 'change',
}

const sortOrderRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if (!(value ?? '').trim()) {
      callback(new Error('请填写排序值（整数）'))
      return
    }
    const result = parseIntegerInput(value, { min: SORT_MIN, max: SORT_MAX })
    if (!result.ok) {
      callback(new Error('排序需为整数'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const rules: FormRules = {
  specLabel: [specRule],
  code: [codeRule],
  priceYuan: [priceRule],
  maxPerOrder: [maxPerOrderRule],
  fulfillments: [fulfillmentsRule],
  sortOrder: [sortOrderRule],
}

function initFrom(sku: ProductSku): void {
  form.specLabel = sku.specLabel
  form.code = sku.code
  form.priceYuan = centsToYuanInput(sku.priceCents)
  form.maxPerOrder = String(sku.maxPerOrder)
  form.fulfillments = orderFulfillments([...sku.fulfillments])
  form.isActive = Boolean(sku.isActive)
  form.trackInventory = Boolean(sku.trackInventory)
  form.sortOrder = String(sku.sortOrder ?? 0)
}

watch(
  [() => props.modelValue, () => props.sku?.id],
  ([open]) => {
    if (!open || !props.sku) return
    initFrom(props.sku)
    submitError.value = ''
    noChanges.value = false
    void nextTick(() => formRef.value?.clearValidate())
  },
)

function handleBeforeClose(done: () => void): void {
  if (saving.value) return
  done()
}

function onFieldInput(): void {
  if (submitError.value) submitError.value = ''
  if (noChanges.value) noChanges.value = false
}

function toggleFulfillment(fulfillment: Fulfillment, checked: boolean): void {
  const next = new Set(form.fulfillments)
  if (checked) {
    if (fulfillment === 'express') {
      next.clear()
      next.add('express')
    } else {
      next.delete('express')
      next.add(fulfillment)
    }
  } else {
    next.delete(fulfillment)
  }
  form.fulfillments = orderFulfillments([...next])
  onFieldInput()
  void formRef.value?.validateField('fulfillments').catch(() => undefined)
}

function handleEditCustomizations(): void {
  if (saving.value || !props.product || !props.sku) return
  emit('edit-customizations', props.product, props.sku)
}

function buildPayload(sku: ProductSku): SkuUpdatePayload | null {
  const payload: SkuUpdatePayload = {}

  const specLabel = form.specLabel.trim()
  if (specLabel !== sku.specLabel) payload.specLabel = specLabel

  const code = form.code.trim()
  if (code !== sku.code) payload.code = code

  const price = priceParse.value
  if (!price.ok) return null
  if (price.cents !== sku.priceCents) payload.priceCents = price.cents

  const maxPerOrder = parseIntegerInput(form.maxPerOrder, { min: 1, max: 99 })
  if (!maxPerOrder.ok) return null
  if (maxPerOrder.value !== sku.maxPerOrder) payload.maxPerOrder = maxPerOrder.value

  const orderedFulfillments = orderFulfillments(form.fulfillments)
  if (!sameStringSet(orderedFulfillments, sku.fulfillments)) {
    payload.fulfillments = orderedFulfillments
  }

  if (form.isActive !== Boolean(sku.isActive)) payload.isActive = form.isActive
  if (form.trackInventory !== Boolean(sku.trackInventory)) {
    payload.trackInventory = form.trackInventory
  }

  const sortOrder = parseIntegerInput(form.sortOrder, { min: SORT_MIN, max: SORT_MAX })
  if (!sortOrder.ok) return null
  if (sortOrder.value !== (sku.sortOrder ?? 0)) payload.sortOrder = sortOrder.value

  return payload
}

async function confirmTrackInventoryIfNeeded(): Promise<boolean> {
  if (!trackInventoryChanged.value || !props.sku) return true
  const enabling = form.trackInventory
  try {
    await ElMessageBox.confirm(
      enabling
        ? `开启「${props.sku.specLabel}」的库存管理后：该 SKU 将改为按可售库存校验与预占，会影响库存页展示和下单库存扣减；后端会创建库存记录（初始 0）。请保存后到「产能与库存 → 可售库存」设置库存数量。本弹窗不会提交 stockQuantity，避免覆盖已有预占与已售出。`
        : `关闭「${props.sku.specLabel}」的库存管理后：该 SKU 不再按可售库存校验与预占，改为按制作产能方式售卖；已有库存记录保留但不再参与下单校验。请到「产能与库存 → SKU 每日制作能力」确认每日制作上限。本弹窗不会提交 stockQuantity。`,
      enabling ? '确认开启库存管理并保存？' : '确认关闭库存管理并保存？',
      {
        confirmButtonText: enabling ? '确认开启并保存' : '确认关闭并保存',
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
  if (saving.value || !props.sku) return
  if (!formRef.value) return
  let valid = false
  try {
    valid = await formRef.value.validate()
  } catch {
    valid = false
  }
  if (!valid) return

  const payload = buildPayload(props.sku)
  if (!payload) return
  if (Object.keys(payload).length === 0) {
    noChanges.value = true
    submitError.value = ''
    return
  }

  if (!(await confirmTrackInventoryIfNeeded())) return

  saving.value = true
  submitError.value = ''
  noChanges.value = false
  const trackChanged = trackInventoryChanged.value
  try {
    // 后端 PATCH /admin/skus/{skuId} 返回所属完整后台商品
    const updated = await updateAdminSku(props.sku.id, payload)
    emit('saved', updated, props.sku.id, trackChanged)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    // 后端拒绝时在弹窗中显示后端 message，保留用户输入便于修正
    submitError.value = getAdminErrorMessage(error, 'SKU 保存失败，请稍后重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="sku ? `编辑 SKU · ${sku.specLabel}` : '编辑 SKU'"
    width="740px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <template v-if="sku && product">
      <div class="identity-strip">
        <span>所属商品 · {{ product.name }}</span>
        <span>SKU ID · <span class="mono">{{ sku.id }}</span></span>
        <span>当前轨道 · {{ sku.trackInventory ? '库存管理' : '制作产能' }}</span>
        <span>当前状态 · {{ sku.isActive ? '销售中' : '已下架' }}</span>
      </div>

      <el-alert
        v-if="submitError"
        class="dialog-alert"
        type="error"
        show-icon
        :title="submitError"
        @close="submitError = ''"
      />
      <el-alert
        v-if="noChanges"
        class="dialog-alert"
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
        class="edit-form"
        @submit.prevent="handleSubmit"
      >
        <div class="form-grid">
          <el-form-item label="SKU 规格" prop="specLabel">
            <el-input
              v-model="form.specLabel"
              maxlength="128"
              placeholder="例如：6 英寸 · 约 4–6 人分享"
              autocomplete="off"
              @input="onFieldInput"
            />
          </el-form-item>
          <el-form-item label="SKU 编码（全局唯一）" prop="code">
            <el-input
              v-model="form.code"
              maxlength="64"
              placeholder="例如：SY-SEASON-6"
              autocomplete="off"
              class="mono-input"
              aria-label="SKU 编码"
              @input="onFieldInput"
            />
            <p class="field-hint">
              正则 <span class="mono">^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$</span>；编码冲突会在弹窗内显示后端 409 原因。
            </p>
          </el-form-item>

          <el-form-item label="售价（元）" prop="priceYuan">
            <el-input
              v-model="form.priceYuan"
              inputmode="decimal"
              maxlength="16"
              placeholder="例如 238.00"
              autocomplete="off"
              aria-label="售价（元）"
              @input="onFieldInput"
            >
              <template #suffix>元</template>
            </el-input>
            <p class="price-hint" :class="`price-hint--${priceHint.tone}`">
              {{ priceHint.text }}
            </p>
          </el-form-item>

          <el-form-item label="每单限购（件）" prop="maxPerOrder">
            <el-input
              v-model="form.maxPerOrder"
              inputmode="numeric"
              maxlength="4"
              placeholder="1–99 的整数"
              autocomplete="off"
              aria-label="每单限购件数"
              @input="onFieldInput"
            >
              <template #suffix>件</template>
            </el-input>
            <p class="field-hint">对应后端 maxPerOrder，1–99 的整数。</p>
          </el-form-item>

          <el-form-item label="排序值" prop="sortOrder">
            <el-input
              v-model="form.sortOrder"
              inputmode="numeric"
              placeholder="整数，数值越小越靠前"
              autocomplete="off"
              aria-label="SKU 排序值"
              @input="onFieldInput"
            />
            <p class="field-hint">对应后端 sortOrder，必须是整数。</p>
          </el-form-item>

          <el-form-item label="SKU 上架状态">
            <div class="switch-box">
              <el-switch v-model="form.isActive" aria-label="SKU 是否启用" @change="onFieldInput" />
              <span class="switch-box__label" :class="form.isActive ? 'is-on' : 'is-off'">
                {{ form.isActive ? '启用（销售中）' : '停用（已下架）' }}
              </span>
            </div>
            <p class="field-hint">停用后顾客端无法选择该 SKU，历史订单快照不受影响。</p>
          </el-form-item>
        </div>

        <el-form-item label="支持的履约方式" prop="fulfillments">
          <div v-if="fulfillmentOptions.length === 0" class="fulfillment-empty">
            商品尚未配置可用销售通道（local / express），请先到「编辑商品」勾选销售通道后再调整履约方式。
          </div>
          <div v-else class="fulfillment-group">
            <el-checkbox
              v-for="option in fulfillmentOptions"
              :key="option.value"
              :model-value="form.fulfillments.includes(option.value)"
              border
              @change="(checked: string | number | boolean) => toggleFulfillment(option.value, Boolean(checked))"
            >
              <span class="fulfillment-option">
                <span class="fulfillment-option__name">{{ fulfillmentName(option.value) }}</span>
                <span class="fulfillment-option__raw mono">
                  {{ option.value }} · {{ option.value === 'express' ? '仅 express' : '仅 local' }}
                  {{ option.allowed ? '' : ' · 与商品通道不匹配，请取消' }}
                </span>
              </span>
            </el-checkbox>
          </div>
          <p class="field-hint">
            必须与商品销售通道匹配：鲜作 local ↔ pickup / local_delivery；寄送 express ↔ express；同一 SKU 不能混选两类。至少保留一种。
          </p>
        </el-form-item>

        <el-alert
          v-if="incompatibleFulfillments.length > 0"
          class="dialog-alert mismatch-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="`所选履约方式「${incompatibleFulfillments.map((item) => fulfillmentName(item)).join('、')}」不在商品当前销售通道（${product.channels.map((channel) => getChannelLabel(channel)).join('、')}）的匹配范围内，保存前请取消或调整商品销售通道。`"
        />

        <div class="track-box">
          <div class="track-box__head">
            <div class="track-box__text">
              <span class="track-box__title">库存管理 trackInventory</span>
              <span class="track-box__hint">
                开启后该 SKU 使用可售库存校验与下单预占；关闭则使用制作产能。库存具体数量请在「产能与库存 → 可售库存」调整，本弹窗不提交 stockQuantity。
              </span>
            </div>
            <el-switch
              v-model="form.trackInventory"
              aria-label="是否启用库存管理"
              @change="onFieldInput"
            />
          </div>
          <p class="track-box__state">
            当前保存值：{{ sku.trackInventory ? '启用库存管理' : '关闭（使用制作产能）' }}
            <template v-if="trackInventoryChanged">
              → 待保存：{{ form.trackInventory ? '启用库存管理' : '关闭（使用制作产能）' }}
            </template>
          </p>
        </div>

        <el-alert
          v-if="trackInventoryWarning"
          class="dialog-alert track-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="trackInventoryWarning"
        />

        <div class="customs-box">
          <div class="customs-box__head">
            <p class="customs-box__title">
              定制项
              <span>
                共 {{ sku.customizations?.length ?? 0 }} 项 · 使用独立编辑器维护，保存后对新报价生效，不影响历史订单快照
              </span>
            </p>
            <el-button
              type="primary"
              plain
              size="small"
              :disabled="saving"
              @click="handleEditCustomizations"
            >
              编辑定制项
            </el-button>
          </div>
          <ul v-if="sku.customizations?.length" class="customs-list">
            <li v-for="option in sku.customizations" :key="option.id" class="custom-row">
              <span class="custom-row__label">{{ option.label }}</span>
              <span class="custom-row__type">
                {{ option.type === 'choice' ? '选项' : '文本' }} · {{ option.required ? '必填' : '选填' }}
              </span>
              <span v-if="option.type === 'choice' && option.choices?.length" class="custom-row__extra">
                {{
                  option.choices
                    .map(
                      (choice) =>
                        `${choice.label}${choice.priceDeltaCents ? `（${formatSignedMoney(choice.priceDeltaCents)}）` : ''}`,
                    )
                    .join('、')
                }}
              </span>
              <span v-else-if="option.maxLength" class="custom-row__extra">
                最多 {{ option.maxLength }} 字
              </span>
            </li>
          </ul>
          <p v-else class="text-soft customs-empty">
            该 SKU 还没有定制项。需要生日牌文字、蜡烛/礼盒选项时，点击「编辑定制项」添加。
          </p>
        </div>

        <p class="form-note">
          仅提交后端 PATCH /admin/skus/{skuId} 允许且发生变化的字段：code、specLabel、priceCents、maxPerOrder、fulfillments、isActive、trackInventory、sortOrder。库存数量不在此弹窗提交，请到「产能与库存 → 可售库存」调整。
        </p>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">保存 SKU</button>
      </el-form>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSubmit">
          {{ saving ? '正在保存…' : '保存修改' }}
        </el-button>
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

.dialog-alert {
  margin-bottom: 12px;
}

.mismatch-alert,
.track-alert {
  margin-top: -4px;
}

.edit-form :deep(.el-form-item) {
  margin-bottom: 15px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;
}

.field-hint {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.mono-input :deep(.el-input__inner) {
  font-family: var(--font-mono);
}

.price-hint {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.55;
}

.price-hint--muted {
  color: var(--text-soft);
}

.price-hint--ok {
  color: var(--success-ink);
}

.price-hint--warn {
  color: var(--warn-ink);
}

.price-hint--error {
  color: var(--danger-ink);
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

.fulfillment-empty {
  font-size: 12.5px;
  color: var(--warn-ink);
  padding: 6px 9px;
  border-radius: 8px;
  background: var(--warn-bg);
  border: 1px solid var(--warn-line);
  width: 100%;
}

.fulfillment-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
}

.fulfillment-group :deep(.el-checkbox) {
  height: auto;
  min-height: 42px;
  margin-right: 0;
  padding: 7px 11px;
  flex: 1 1 170px;
  align-items: flex-start;
  white-space: normal;
}

.fulfillment-group :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.45;
  padding-left: 8px;
}

.fulfillment-group :deep(.el-checkbox.is-checked) {
  background: var(--brand-tint);
}

.fulfillment-option {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fulfillment-option__name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}

.fulfillment-option__raw {
  font-size: 11.5px;
  color: var(--text-soft);
}

.track-box {
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line-soft);
  background: var(--surface-muted);
}

.track-box__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.track-box__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.track-box__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.track-box__hint {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.track-box__state {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--line);
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-regular);
}

.customs-box {
  margin: 2px 0 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
}

.customs-box__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.customs-box__title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-regular);
  flex: 1 1 240px;
  min-width: 0;
}

.customs-box__title span {
  font-weight: 400;
  color: var(--text-soft);
  margin-left: 4px;
  line-height: 1.5;
}

.customs-list {
  margin-top: 7px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.custom-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 8px;
  font-size: 12.5px;
  line-height: 1.6;
}

.custom-row__label {
  font-weight: 600;
  color: var(--text-regular);
}

.custom-row__type {
  color: var(--text-soft);
  font-size: 12px;
  white-space: nowrap;
}

.custom-row__extra {
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

.customs-empty {
  margin-top: 6px;
  font-size: 12.5px;
  line-height: 1.6;
}

.form-note {
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px dashed var(--line);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 640px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
  .track-box__head {
    align-items: flex-start;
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

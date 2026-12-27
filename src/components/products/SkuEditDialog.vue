<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import type {
  Channel,
  Fulfillment,
  Product,
  ProductSku,
  SkuUpdatePayload,
} from '@/types'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { updateAdminSku } from '@/services/catalogService'
import { getChannelLabel } from '@/utils/labels'
import {
  centsToYuanInput,
  formatMoney,
  formatSignedMoney,
  parseYuanToCents,
  yuanParseErrorMessage,
} from '@/utils/money'
import {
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
  saved: [product: Product]
}>()

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitError = ref('')
const noChanges = ref(false)

const form = reactive({
  specLabel: '',
  priceYuan: '',
  maxPerOrder: '',
  fulfillments: [] as Fulfillment[],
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

function mappedChannel(fulfillment: Fulfillment): Channel {
  return fulfillment === 'express' ? 'express' : 'local'
}

const selectedChannels = computed<Channel[]>(() => {
  const set = new Set<Channel>()
  for (const fulfillment of form.fulfillments) set.add(mappedChannel(fulfillment))
  return (['local', 'express'] as Channel[]).filter((channel) => set.has(channel))
})

const mismatchWarning = computed(() => {
  const product = props.product
  if (!product || form.fulfillments.length === 0) return ''
  const productChannels = new Set(product.channels)
  const selected = new Set(selectedChannels.value)
  const missing = product.channels.filter((channel) => !selected.has(channel))
  const extra = selectedChannels.value.filter((channel) => !productChannels.has(channel))
  if (missing.length === 0 && extra.length === 0) return ''
  const productText = product.channels.map((c) => getChannelLabel(c)).join('、') || '未配置'
  const selectedText = selectedChannels.value.map((c) => getChannelLabel(c)).join('、') || '无'
  return `所选履约方式与商品当前销售通道不完全匹配：商品通道为「${productText}」，所选履约方式对应「${selectedText}」。必须匹配的规则：鲜作 local ↔ 到店自取 / 同城配送；寄送 express ↔ 全国快递。如确需变更通道，请保存后到「编辑商品」同步调整销售通道。`
})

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
    callback()
  },
  trigger: 'change',
}

const rules: FormRules = {
  specLabel: [specRule],
  priceYuan: [priceRule],
  maxPerOrder: [maxPerOrderRule],
  fulfillments: [fulfillmentsRule],
}

function initFrom(sku: ProductSku): void {
  form.specLabel = sku.specLabel
  form.priceYuan = centsToYuanInput(sku.priceCents)
  form.maxPerOrder = String(sku.maxPerOrder)
  form.fulfillments = [...sku.fulfillments]
}

watch(
  () => [props.modelValue, props.sku?.id] as const,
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

function buildPayload(sku: ProductSku): SkuUpdatePayload | null {
  const payload: SkuUpdatePayload = {}

  const specLabel = form.specLabel.trim()
  if (specLabel !== sku.specLabel) payload.specLabel = specLabel

  const price = priceParse.value
  if (!price.ok) return null
  if (price.cents !== sku.priceCents) payload.priceCents = price.cents

  const maxPerOrder = parseIntegerInput(form.maxPerOrder, { min: 1, max: 99 })
  if (!maxPerOrder.ok) return null
  if (maxPerOrder.value !== sku.maxPerOrder) payload.maxPerOrder = maxPerOrder.value

  if (!sameStringSet(form.fulfillments, sku.fulfillments)) {
    // 按固定顺序提交，避免仅顺序不同造成无意义修改
    payload.fulfillments = (['pickup', 'local_delivery', 'express'] as Fulfillment[]).filter(
      (fulfillment) => form.fulfillments.includes(fulfillment),
    )
  }

  return payload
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

  saving.value = true
  submitError.value = ''
  noChanges.value = false
  try {
    // 后端 PATCH /admin/skus/{skuId} 返回所属商品的完整 ProductOut
    const updated = await updateAdminSku(props.sku.id, payload)
    emit('saved', updated)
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
    width="680px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <template v-if="sku && product">
      <div class="identity-strip">
        <span>所属商品 · {{ product.name }}</span>
        <span>SKU 编码 · <span class="mono">{{ sku.code }}</span></span>
        <span>SKU ID · <span class="mono">{{ sku.id }}</span></span>
        <span>状态 · {{ sku.isActive ? '销售中' : '已下架' }}（由列表开关维护）</span>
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
        <el-form-item label="SKU 规格" prop="specLabel">
          <el-input
            v-model="form.specLabel"
            maxlength="128"
            placeholder="例如：6 英寸 · 约 4–6 人分享"
            autocomplete="off"
            @input="onFieldInput"
          />
        </el-form-item>

        <div class="form-grid">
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
              maxlength="6"
              placeholder="1–99 的整数"
              autocomplete="off"
              aria-label="每单限购件数"
              @input="onFieldInput"
            >
              <template #suffix>件</template>
            </el-input>
            <p class="field-hint">对应后端 maxPerOrder，范围 1–99 的整数，不会自动改写输入。</p>
          </el-form-item>
        </div>

        <el-form-item label="支持的履约方式" prop="fulfillments">
          <el-checkbox-group
            v-model="form.fulfillments"
            class="fulfillment-group"
            @change="onFieldInput"
          >
            <el-checkbox value="pickup" border>
              <span class="fulfillment-option">
                <span class="fulfillment-option__name">到店自取</span>
                <span class="fulfillment-option__raw mono">pickup · 仅 local</span>
              </span>
            </el-checkbox>
            <el-checkbox value="local_delivery" border>
              <span class="fulfillment-option">
                <span class="fulfillment-option__name">同城配送</span>
                <span class="fulfillment-option__raw mono">local_delivery · 仅 local</span>
              </span>
            </el-checkbox>
            <el-checkbox value="express" border>
              <span class="fulfillment-option">
                <span class="fulfillment-option__name">全国快递</span>
                <span class="fulfillment-option__raw mono">express · 仅 express</span>
              </span>
            </el-checkbox>
          </el-checkbox-group>
          <p class="field-hint">
            必须与商品销售通道匹配：鲜作 local ↔ pickup / local_delivery；寄送 express ↔ express。至少保留一种。
          </p>
        </el-form-item>

        <el-alert
          v-if="mismatchWarning"
          class="dialog-alert mismatch-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="mismatchWarning"
        />

        <div class="customs-box">
          <p class="customs-box__title">
            定制项（只读）
            <span>共 {{ sku.customizations.length }} 项 · 本轮不支持编辑</span>
          </p>
          <ul v-if="sku.customizations.length > 0" class="customs-list">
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
          <p v-else class="text-soft customs-empty">该 SKU 没有定制项。</p>
        </div>

        <p class="form-note">
          仅提交后端 PATCH /admin/skus/{skuId} 允许修改的字段：specLabel、priceCents、maxPerOrder、fulfillments（isActive 由列表开关维护）。trackInventory 未在后台商品接口中返回，且属于敏感的库存管理设置，本弹窗不展示也不修改。
        </p>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">保存 SKU</button>
      </el-form>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSubmit">
          {{ saving ? '正在保存…' : '保存 SKU' }}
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

.mismatch-alert {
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

.customs-box {
  margin: 2px 0 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
}

.customs-box__title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-regular);
}

.customs-box__title span {
  font-weight: 400;
  color: var(--text-soft);
  margin-left: 4px;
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
  margin-top: 5px;
  font-size: 12.5px;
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
  .dialog-footer {
    flex-direction: row-reverse;
  }
  .dialog-footer .el-button {
    flex: 1;
    margin-left: 0;
  }
}
</style>

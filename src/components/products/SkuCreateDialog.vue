<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import type { Fulfillment, Product, ProductSku, SkuCreatePayload } from '@/types'
import { createAdminSku } from '@/services/catalogService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import {
  availableFulfillmentsForChannels,
  isSkuFulfillmentCompatibleWithChannels,
  orderFulfillments,
} from '@/utils/catalog'
import { getChannelLabel } from '@/utils/labels'
import {
  formatMoney,
  parseYuanToCents,
  yuanParseErrorMessage,
} from '@/utils/money'
import {
  SKU_CODE_PATTERN,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  product: Product | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [product: Product, createdSku: ProductSku | null]
}>()

const SORT_MIN = -2_147_483_648
const SORT_MAX = 2_147_483_647

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitError = ref('')

const form = reactive({
  specLabel: '',
  code: '',
  priceYuan: '',
  maxPerOrder: '1',
  fulfillments: [] as Fulfillment[],
  isActive: true,
  trackInventory: false,
  initialStock: '0',
  sortOrder: '',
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
      return { tone: 'error', text: '请输入售价（元），最多两位小数，提交时转换为整数分。' }
    }
    return { tone: 'error', text: yuanParseErrorMessage(result) }
  }
  if (result.cents === 0) {
    return {
      tone: 'warn',
      text: '0 元将原样提交为 0 分；是否允许由后端校验，前端不会悄悄改写。',
    }
  }
  return {
    tone: 'ok',
    text: `将精确提交 ${result.cents} 分（${formatMoney(result.cents)}）：按元字符串换算整数分，不使用浮点乘法。`,
  }
})

const availableFulfillments = computed(() =>
  availableFulfillmentsForChannels(props.product?.channels ?? []),
)

const channelsText = computed(() => {
  const channels = props.product?.channels ?? []
  if (channels.length === 0) return '未配置销售通道'
  return channels.map((channel) => `${getChannelLabel(channel)}（${channel}）`).join('、')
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
      callback(
        new Error(result.reason === 'empty' ? '请输入售价（元）' : yuanParseErrorMessage(result)),
      )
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
    if (availableFulfillments.value.length === 0) {
      callback(
        new Error('商品当前销售通道没有可用的履约组合，请先到「编辑商品」调整销售通道后再新增 SKU'),
      )
      return
    }
    if (form.fulfillments.length === 0) {
      callback(new Error('至少选择一种履约方式'))
      return
    }
    if (
      props.product &&
      !isSkuFulfillmentCompatibleWithChannels(form.fulfillments, props.product.channels)
    ) {
      callback(
        new Error(
          '所选履约方式必须与商品销售通道匹配：local 可选 pickup / local_delivery，express 只能 express，且同一 SKU 不能混选',
        ),
      )
      return
    }
    callback()
  },
  trigger: 'change',
}

const initialStockRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if (!form.trackInventory) {
      callback()
      return
    }
    const result = parseIntegerInput(value ?? '', { min: 0, max: 1_000_000 })
    if (!result.ok) {
      callback(
        new Error(
          result.reason === 'empty'
            ? '请输入初始库存（可填 0）'
            : integerErrorText(result, '初始库存', ' 0–1000000 的整数'),
        ),
      )
      return
    }
    callback()
  },
  trigger: 'blur',
}

const sortOrderRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if (!(value ?? '').trim()) {
      callback()
      return
    }
    const result = parseIntegerInput(value, { min: SORT_MIN, max: SORT_MAX })
    if (!result.ok) {
      callback(new Error('排序需为整数（留空表示由后端按顺序追加）'))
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
  initialStock: [initialStockRule],
  sortOrder: [sortOrderRule],
}

function resetForm(): void {
  form.specLabel = ''
  form.code = ''
  form.priceYuan = ''
  form.maxPerOrder = '1'
  form.fulfillments = []
  form.isActive = true
  form.trackInventory = false
  form.initialStock = '0'
  form.sortOrder = ''
  submitError.value = ''
}

watch(
  [() => props.modelValue, () => props.product?.id],
  ([open]) => {
    if (!open) return
    resetForm()
    void nextTick(() => formRef.value?.clearValidate())
  },
)

function handleBeforeClose(done: () => void): void {
  if (saving.value) return
  done()
}

function onFieldInput(): void {
  if (submitError.value) submitError.value = ''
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

function buildPayload(): SkuCreatePayload | null {
  const price = priceParse.value
  if (!price.ok) return null
  const maxPerOrder = parseIntegerInput(form.maxPerOrder, { min: 1, max: 99 })
  if (!maxPerOrder.ok) return null

  const payload: SkuCreatePayload = {
    specLabel: form.specLabel.trim(),
    code: form.code.trim(),
    priceCents: price.cents,
    maxPerOrder: maxPerOrder.value,
    fulfillments: orderFulfillments(form.fulfillments),
    isActive: form.isActive,
    trackInventory: form.trackInventory,
  }
  if (form.trackInventory) {
    const stock = parseIntegerInput(form.initialStock, { min: 0, max: 1_000_000 })
    if (!stock.ok) return null
    payload.initialStock = stock.value
  }
  if (form.sortOrder.trim()) {
    const sort = parseIntegerInput(form.sortOrder, { min: SORT_MIN, max: SORT_MAX })
    if (!sort.ok) return null
    payload.sortOrder = sort.value
  }
  return payload
}

async function handleSubmit(): Promise<void> {
  if (saving.value || !props.product) return
  if (!formRef.value) return
  let valid = false
  try {
    valid = await formRef.value.validate()
  } catch {
    valid = false
  }
  if (!valid) return

  const payload = buildPayload()
  if (!payload) {
    submitError.value = '表单内容尚未通过校验，请检查后再保存。'
    return
  }

  saving.value = true
  submitError.value = ''
  const previousIds = new Set(props.product.skus.map((sku) => sku.id))
  try {
    // POST /admin/products/{productId}/skus 返回更新后的完整后台商品
    const updated = await createAdminSku(props.product.id, payload)
    const createdSku = updated.skus.find((sku) => !previousIds.has(sku.id)) ?? null
    emit('saved', updated, createdSku)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    submitError.value = getAdminErrorMessage(error, 'SKU 新增失败，请稍后重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="product ? `新增 SKU · ${product.name}` : '新增 SKU'"
    width="720px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <template v-if="product">
      <div class="identity-strip">
        <span>所属商品 · {{ product.name }}</span>
        <span>商品 ID · <span class="mono">{{ product.id }}</span></span>
        <span>销售通道 · {{ channelsText }}</span>
        <span>商品状态 · {{ product.isActive ? '已上架' : '草稿 / 已下架' }}</span>
      </div>

      <el-alert
        v-if="product.categoryIsActive === false"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        title="该商品所属分类当前已停用：仍可新增 SKU，但上架前需要先到「商品分类」启用分类或改选启用分类。"
      />
      <el-alert
        v-if="submitError"
        class="dialog-alert"
        type="error"
        show-icon
        :title="submitError"
        @close="submitError = ''"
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
          <el-form-item label="SKU 规格（必填）" prop="specLabel">
            <el-input
              v-model="form.specLabel"
              maxlength="128"
              placeholder="例如：6 英寸 · 约 4–6 人分享"
              autocomplete="off"
              aria-label="SKU 规格"
              @input="onFieldInput"
            />
          </el-form-item>
          <el-form-item label="SKU 编码（必填，全局唯一）" prop="code">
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
              正则 <span class="mono">^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$</span>。编码重复时后端返回 409，原因会显示在弹窗内。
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
            <p class="price-hint" :class="`price-hint--${priceHint.tone}`">{{ priceHint.text }}</p>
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
        </div>

        <el-form-item label="支持的履约方式（必填）" prop="fulfillments">
          <div v-if="availableFulfillments.length === 0" class="fulfillment-empty">
            商品当前销售通道（{{ channelsText }}）没有可用的履约组合，请先到「编辑商品」调整销售通道后再新增 SKU。
          </div>
          <div v-else class="fulfillment-group">
            <el-checkbox
              v-for="option in availableFulfillments"
              :key="option"
              :model-value="form.fulfillments.includes(option)"
              border
              @change="(checked: string | number | boolean) => toggleFulfillment(option, Boolean(checked))"
            >
              <span class="fulfillment-option">
                <span class="fulfillment-option__name">
                  {{ option === 'pickup' ? '到店自取' : option === 'local_delivery' ? '同城配送' : '全国快递' }}
                </span>
                <span class="fulfillment-option__raw mono">
                  {{ option }} · {{ option === 'express' ? '仅 express' : '仅 local' }}
                </span>
              </span>
            </el-checkbox>
          </div>
          <p class="field-hint">
            根据商品销售通道给出合法选项：local 可选到店自取 / 同城配送，express 只能全国快递；同一 SKU 不能同时混选鲜作与寄送履约。至少保留一种。
          </p>
        </el-form-item>

        <div class="form-grid">
          <el-form-item label="SKU 状态">
            <div class="switch-box">
              <el-switch v-model="form.isActive" aria-label="新 SKU 是否启用" />
              <span class="switch-box__label" :class="form.isActive ? 'is-on' : 'is-off'">
                {{ form.isActive ? '启用（默认，保存后可售）' : '暂不启用（保存为已下架）' }}
              </span>
            </div>
            <p class="field-hint">新 SKU 默认启用；停用后可稍后在 SKU 行重新上架。</p>
          </el-form-item>
          <el-form-item label="排序（选填）" prop="sortOrder">
            <el-input
              v-model="form.sortOrder"
              inputmode="numeric"
              placeholder="留空由后端按顺序追加"
              autocomplete="off"
              aria-label="SKU 排序"
              @input="onFieldInput"
            />
          </el-form-item>
        </div>

        <div class="track-box">
          <div class="track-box__head">
            <div class="track-box__text">
              <span class="track-box__title">启用库存管理 trackInventory</span>
              <span class="track-box__hint">
                默认关闭：按制作产能售卖（鲜作 SKU 需到产能页配置每日制作能力/时段）。开启后后端会在同一事务创建库存记录，初始库存 = 下方填写的数量（默认 0）；之后请到「产能与库存 → 可售库存」调整。
              </span>
            </div>
            <el-switch
              v-model="form.trackInventory"
              aria-label="新 SKU 是否启用库存管理"
              @change="onFieldInput"
            />
          </div>
          <el-form-item
            v-if="form.trackInventory"
            label="初始库存（非负整数，默认 0）"
            prop="initialStock"
            class="stock-item"
          >
            <el-input
              v-model="form.initialStock"
              inputmode="numeric"
              maxlength="7"
              placeholder="0–1000000 的整数"
              autocomplete="off"
              aria-label="初始库存"
              @input="onFieldInput"
            >
              <template #suffix>件</template>
            </el-input>
            <p class="field-hint">
              仅开启库存管理时提交 initialStock；关闭时不会提交大于 0 的库存。
            </p>
          </el-form-item>
        </div>

        <p class="form-note">
          请求 POST /admin/products/{{ product.id }}/skus，字段：specLabel、code、priceCents、maxPerOrder、fulfillments、isActive、trackInventory、initialStock（仅开启库存管理时）、sortOrder（选填）。保存成功后用后端返回的完整商品替换当前商品，不自动修改产能或库存数量。
        </p>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">新增 SKU</button>
      </el-form>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSubmit">
          {{ saving ? '正在保存…' : '新增 SKU' }}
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

.track-box {
  margin-bottom: 14px;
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

.stock-item {
  margin: 10px 0 0 !important;
}

.form-note {
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px dashed var(--line);
  overflow-wrap: anywhere;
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

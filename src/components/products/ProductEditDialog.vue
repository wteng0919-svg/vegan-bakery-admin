<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import type {
  Channel,
  Fulfillment,
  Product,
  ProductUpdatePayload,
} from '@/types'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { updateAdminProduct } from '@/services/catalogService'
import {
  getCategoryLabel,
  getChannelLabel,
  getFulfillmentLabel,
} from '@/utils/labels'
import { integerErrorText, parseIntegerInput, sameStringSet } from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  product: Product | null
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
  name: '',
  tagline: '',
  badge: '',
  leadTimeDays: '',
  channels: [] as Channel[],
  storage: '',
  shelfLife: '',
  description: '',
  story: '',
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

function mappedChannel(fulfillment: Fulfillment): Channel {
  return fulfillment === 'express' ? 'express' : 'local'
}

const channelsChanged = computed(() => {
  if (!props.product) return false
  return !sameStringSet(form.channels, props.product.channels)
})

const supportedChannels = computed<Channel[]>(() => {
  if (!props.product) return []
  const set = new Set<Channel>()
  for (const sku of props.product.skus) {
    for (const fulfillment of sku.fulfillments) {
      set.add(mappedChannel(fulfillment))
    }
  }
  return [...set]
})

const missingChannels = computed(() =>
  form.channels.filter((channel) => !supportedChannels.value.includes(channel)),
)

const orphanFulfillments = computed<Fulfillment[]>(() => {
  if (!props.product) return []
  const selected = new Set<Channel>(form.channels)
  const orphans = new Set<Fulfillment>()
  for (const sku of props.product.skus) {
    for (const fulfillment of sku.fulfillments) {
      if (!selected.has(mappedChannel(fulfillment))) orphans.add(fulfillment)
    }
  }
  return [...orphans]
})

const channelBlockMessage = computed(() => {
  if (!channelsChanged.value) return ''
  if (form.channels.length === 0) return '至少保留一个销售通道。'
  if (missingChannels.value.length > 0) {
    const names = missingChannels.value
      .map((channel) => `${getChannelLabel(channel)}（${channel}）`)
      .join('、')
    return `销售通道与 SKU 履约方式不匹配：所选通道「${names}」没有支持对应履约方式的 SKU（鲜作 local 需支持到店自取 / 同城配送，寄送 express 需支持全国快递）。请先到「编辑 SKU」调整履约方式，或取消勾选该通道。`
  }
  return ''
})

const orphanWarning = computed(() => {
  if (!channelsChanged.value || orphanFulfillments.value.length === 0) return ''
  const names = orphanFulfillments.value.map((f) => getFulfillmentLabel(f)).join('、')
  return `当前 SKU 含有履约方式「${names}」，不在所选销售通道的匹配范围内。保存后这些履约方式不会在对应通道销售，请同步核对 SKU。`
})

function trimmedRequiredRule(label: string, maxLength: number) {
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

function maxTrimmedRule(label: string, maxLength: number) {
  return {
    validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
      if ((value ?? '').trim().length > maxLength) {
        callback(new Error(`${label}最多 ${maxLength} 个字符`))
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const leadTimeRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseIntegerInput(value ?? '', { min: 0, max: 30 })
    if (!result.ok) {
      callback(new Error(integerErrorText(result, '提前预订天数', ' 0–30 的整数')))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const channelRule = {
  validator: (_rule: unknown, _value: unknown, callback: (error?: Error) => void): void => {
    if (form.channels.length === 0) {
      callback(new Error('至少保留一个销售通道'))
      return
    }
    if (channelBlockMessage.value) {
      callback(new Error(channelBlockMessage.value))
      return
    }
    callback()
  },
  trigger: 'change',
}

const rules: FormRules = {
  name: [trimmedRequiredRule('商品名称', 128)],
  tagline: [maxTrimmedRule('一句话卖点', 255)],
  badge: [maxTrimmedRule('角标', 64)],
  leadTimeDays: [leadTimeRule],
  channels: [channelRule],
  storage: [maxTrimmedRule('储存方式', 255)],
  shelfLife: [maxTrimmedRule('保质期', 255)],
}

function initFrom(product: Product): void {
  form.name = product.name
  form.tagline = product.tagline ?? ''
  form.badge = product.badge ?? ''
  form.leadTimeDays = String(product.leadTimeDays)
  form.channels = [...product.channels]
  form.storage = product.storage ?? ''
  form.shelfLife = product.shelfLife ?? ''
  form.description = product.description ?? ''
  form.story = product.story ?? ''
}

watch(
  () => [props.modelValue, props.product?.id] as const,
  ([open]) => {
    if (!open || !props.product) return
    initFrom(props.product)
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

function buildPayload(product: Product): ProductUpdatePayload {
  const payload: ProductUpdatePayload = {}

  const name = form.name.trim()
  if (name !== product.name) payload.name = name

  const tagline = form.tagline.trim()
  if (tagline !== (product.tagline ?? '')) payload.tagline = tagline

  const badge = form.badge.trim()
  const nextBadge = badge || null
  if (nextBadge !== (product.badge ?? null)) payload.badge = nextBadge

  const leadTime = parseIntegerInput(form.leadTimeDays, { min: 0, max: 30 })
  if (leadTime.ok && leadTime.value !== product.leadTimeDays) {
    payload.leadTimeDays = leadTime.value
  }

  if (!sameStringSet(form.channels, product.channels)) {
    payload.channels = (['local', 'express'] as Channel[]).filter((channel) =>
      form.channels.includes(channel),
    )
  }

  const storage = form.storage.trim()
  if (storage !== (product.storage ?? '')) payload.storage = storage

  const shelfLife = form.shelfLife.trim()
  if (shelfLife !== (product.shelfLife ?? '')) payload.shelfLife = shelfLife

  const description = form.description.trim()
  if (description !== (product.description ?? '')) payload.description = description

  const story = form.story.trim()
  if (story !== (product.story ?? '')) payload.story = story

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

  const payload = buildPayload(props.product)
  if (Object.keys(payload).length === 0) {
    noChanges.value = true
    submitError.value = ''
    return
  }

  saving.value = true
  submitError.value = ''
  noChanges.value = false
  try {
    // 后端返回更新后的 ProductOut，父页面直接以返回值替换，不做本地拼装
    const updated = await updateAdminProduct(props.product.id, payload)
    emit('saved', updated)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    // 保存失败：保留弹窗与用户输入，展示后端 message
    submitError.value = getAdminErrorMessage(error, '商品信息保存失败，请稍后重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="product ? `编辑商品 · ${product.name}` : '编辑商品'"
    width="720px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <template v-if="product">
      <div class="identity-strip">
        <span>slug <span class="mono">{{ product.slug }}</span></span>
        <span>分类 · {{ getCategoryLabel(product.category) }}</span>
        <span>商品 ID · <span class="mono">{{ product.id }}</span></span>
        <span>当前状态 · {{ product.isActive ? '已上架' : '已下架' }}</span>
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
          <el-form-item label="商品名称" prop="name">
            <el-input
              v-model="form.name"
              maxlength="128"
              placeholder="请输入商品名称"
              autocomplete="off"
              @input="onFieldInput"
            />
          </el-form-item>
          <el-form-item label="角标（选填）" prop="badge">
            <el-input
              v-model="form.badge"
              maxlength="64"
              placeholder="例如：人气生日款；留空保存为 null"
              autocomplete="off"
              @input="onFieldInput"
            />
          </el-form-item>

          <el-form-item label="一句话卖点" prop="tagline">
            <el-input
              v-model="form.tagline"
              maxlength="255"
              placeholder="展示在商品名下方的一句话描述"
              autocomplete="off"
              @input="onFieldInput"
            />
          </el-form-item>
          <el-form-item label="提前预订天数" prop="leadTimeDays">
            <el-input
              v-model="form.leadTimeDays"
              inputmode="numeric"
              placeholder="0–30 的整数，例如 2"
              autocomplete="off"
              @input="onFieldInput"
            >
              <template #suffix>天</template>
            </el-input>
            <p class="field-hint">对应后端 leadTimeDays，非负整数，最多 30 天。</p>
          </el-form-item>
        </div>

        <el-form-item label="销售通道" prop="channels">
          <el-checkbox-group
            v-model="form.channels"
            class="channel-group"
            @change="onFieldInput"
          >
            <el-checkbox value="local" border>
              <span class="channel-option">
                <span class="channel-option__name">西安鲜作 <span class="mono">local</span></span>
                <span class="channel-option__desc">对应到店自取（pickup）/ 同城配送（local_delivery）</span>
              </span>
            </el-checkbox>
            <el-checkbox value="express" border>
              <span class="channel-option">
                <span class="channel-option__name">全国寄送 <span class="mono">express</span></span>
                <span class="channel-option__desc">对应全国快递（express）</span>
              </span>
            </el-checkbox>
          </el-checkbox-group>
          <p class="field-hint">
            通道与履约方式必须匹配：鲜作 local ↔ 到店自取 / 同城配送；寄送 express ↔ 全国快递。修改销售通道后，请核对各 SKU 的履约方式。
          </p>
        </el-form-item>

        <el-alert
          v-if="channelBlockMessage"
          class="dialog-alert channel-alert"
          type="error"
          :closable="false"
          show-icon
          :title="channelBlockMessage"
        />
        <el-alert
          v-else-if="orphanWarning"
          class="dialog-alert channel-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="orphanWarning"
        />

        <div class="form-grid">
          <el-form-item label="储存方式" prop="storage">
            <el-input
              v-model="form.storage"
              maxlength="255"
              placeholder="例如：0–4℃ 冷藏保存"
              autocomplete="off"
              @input="onFieldInput"
            />
          </el-form-item>
          <el-form-item label="保质期" prop="shelfLife">
            <el-input
              v-model="form.shelfLife"
              maxlength="255"
              placeholder="例如：冷藏建议 2 日内享用"
              autocomplete="off"
              @input="onFieldInput"
            />
          </el-form-item>
        </div>

        <el-form-item label="商品描述" prop="description">
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="3"
            placeholder="商品详情页展示的描述文案"
            @input="onFieldInput"
          />
        </el-form-item>

        <el-form-item label="品牌故事" prop="story">
          <el-input
            v-model="form.story"
            type="textarea"
            :rows="3"
            placeholder="商品详情页展示的故事文案"
            @input="onFieldInput"
          />
        </el-form-item>

        <p class="form-note">
          仅展示并提交后端 PATCH /admin/products/{productId} 确实能保存的字段：name、tagline、description、story、storage、shelfLife、leadTimeDays、badge、isActive、channels。此处不包含 isActive（由商品卡片开关维护），不发送未修改字段。配料、过敏原、定制项、图片与 slug / 分类为只读或待后端扩展。
        </p>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">保存修改</button>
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

.channel-alert {
  margin-top: -4px;
}

.edit-form {
  margin-top: 2px;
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

.channel-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
}

.channel-group :deep(.el-checkbox) {
  height: auto;
  min-height: 44px;
  margin-right: 0;
  padding: 8px 12px;
  flex: 1 1 240px;
  align-items: flex-start;
  white-space: normal;
}

.channel-group :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.45;
  padding-left: 8px;
}

.channel-group :deep(.el-checkbox.is-checked) {
  background: var(--brand-tint);
}

.channel-option {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.channel-option__name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}

.channel-option__desc {
  font-size: 12px;
  color: var(--text-soft);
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

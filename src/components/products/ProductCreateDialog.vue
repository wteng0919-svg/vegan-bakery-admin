<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import type {
  AdminCategory,
  Channel,
  Fulfillment,
  Product,
  ProductCreatePayload,
  SkuCreatePayload,
} from '@/types'
import StringListEditor from '@/components/common/StringListEditor.vue'
import { createAdminProduct } from '@/services/catalogService'
import { getAdminErrorMessage, isAbortedError, isAdminApiError } from '@/services/http'
import {
  availableFulfillmentsForChannels,
  isSkuFulfillmentCompatibleWithChannels,
  orderFulfillments,
} from '@/utils/catalog'
import { getFulfillmentLabel } from '@/utils/labels'
import {
  parseYuanToCents,
  yuanParseErrorMessage,
} from '@/utils/money'
import {
  SKU_CODE_PATTERN,
  SLUG_PATTERN,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  categories: AdminCategory[]
  categoriesLoading?: boolean
  categoriesError?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  created: [product: Product]
  'retry-categories': []
}>()

const INT_MIN = -100_000
const INT_MAX = 100_000
const SKU_SORT_MIN = -2_147_483_648
const SKU_SORT_MAX = 2_147_483_647

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitError = ref('')
const slugError = ref('')
const includeSku = ref(false)
const skuErrors = reactive<Record<string, string>>({})

const form = reactive({
  name: '',
  slug: '',
  categoryId: '',
  tagline: '',
  description: '',
  story: '',
  storage: '',
  shelfLife: '',
  leadTimeDays: '0',
  badge: '',
  channels: [] as Channel[],
  sortOrder: '0',
  demoNote: '',
  ingredients: [] as string[],
  allergens: [] as string[],
  highlights: [] as string[],
})

const skuForm = reactive({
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

const selectedCategory = computed(
  () => props.categories.find((category) => category.id === form.categoryId) ?? null,
)

const categoryWarning = computed(() => {
  const category = selectedCategory.value
  if (!category || category.isActive) return ''
  return `所选分类「${category.name}」当前已停用：商品仍可保存为草稿，但上架前需要先到「商品分类」启用该分类或改选启用分类；后端也会拒绝在停用分类下上架。`
})

const availableFulfillments = computed(() => availableFulfillmentsForChannels(form.channels))

const priceParse = computed(() => parseYuanToCents(skuForm.priceYuan))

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
    text: `将精确提交 ${result.cents} 分：按元字符串换算整数分，不使用浮点乘法。`,
  }
})

function slugRule() {
  return {
    validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
      const text = (value ?? '').trim()
      if (!text) {
        callback()
        return
      }
      if (text.length > 128 || !SLUG_PATTERN.test(text)) {
        callback(
          new Error(
            'slug 只能使用小写字母、数字和连字符，不能以连字符开头或结尾（例如 seasonal-cake）；留空由后端自动生成',
          ),
        )
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const rules: FormRules = {
  name: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        const text = (value ?? '').trim()
        if (!text) {
          callback(new Error('请填写商品名称'))
          return
        }
        if (text.length > 128) {
          callback(new Error('商品名称最多 128 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  slug: [slugRule()],
  categoryId: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if (!(value ?? '').trim()) {
          callback(new Error('请选择商品分类（分类来自后台 GET /admin/categories）'))
          return
        }
        callback()
      },
      trigger: 'change',
    },
  ],
  tagline: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if ((value ?? '').trim().length > 255) {
          callback(new Error('一句话卖点最多 255 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  description: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        const text = (value ?? '').trim()
        if (!text) {
          callback(new Error('请填写商品描述（后端要求至少 1 个字符）'))
          return
        }
        if (text.length > 10000) {
          callback(new Error('商品描述最多 10000 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  story: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if ((value ?? '').trim().length > 10000) {
          callback(new Error('品牌故事最多 10000 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  storage: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if ((value ?? '').trim().length > 255) {
          callback(new Error('储存方式最多 255 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  shelfLife: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if ((value ?? '').trim().length > 255) {
          callback(new Error('保质期最多 255 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  leadTimeDays: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        const result = parseIntegerInput(value ?? '', { min: 0, max: 30 })
        if (!result.ok) {
          callback(new Error(integerErrorText(result, '提前预订天数', ' 0–30 的整数')))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  badge: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if ((value ?? '').trim().length > 64) {
          callback(new Error('角标最多 64 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  channels: [
    {
      validator: (_rule: unknown, _value: unknown, callback: (error?: Error) => void): void => {
        if (form.channels.length === 0) {
          callback(new Error('至少勾选一个销售通道（local / express）'))
          return
        }
        callback()
      },
      trigger: 'change',
    },
  ],
  sortOrder: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        const result = parseIntegerInput(value ?? '', { min: INT_MIN, max: INT_MAX })
        if (!result.ok) {
          callback(new Error(integerErrorText(result, '排序值', ' -100000–100000 的整数')))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  demoNote: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
        if ((value ?? '').trim().length > 2000) {
          callback(new Error('后台备注最多 2000 个字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  ingredients: [listRule('配料')],
  allergens: [listRule('过敏原')],
  highlights: [listRule('商品亮点')],
}

function listRule(label: string) {
  return {
    validator: (_rule: unknown, value: string[], callback: (error?: Error) => void): void => {
      const list = Array.isArray(value) ? value : []
      if (list.length > 50) {
        callback(new Error(`${label}最多 50 项`))
        return
      }
      for (const item of list) {
        const text = typeof item === 'string' ? item : ''
        if (!text.trim()) {
          callback(new Error(`${label}不能包含空内容`))
          return
        }
        if (text.trim().length > 200) {
          callback(new Error(`${label}单项最多 200 个字`))
          return
        }
      }
      callback()
    },
    trigger: 'change',
  }
}

watch(
  () => [...form.channels],
  (channels) => {
    const allowed = availableFulfillmentsForChannels(channels)
    const next = orderFulfillments(
      skuForm.fulfillments.filter((fulfillment) => allowed.includes(fulfillment)),
    )
    if (next.join('|') !== skuForm.fulfillments.join('|')) {
      skuForm.fulfillments = next
    }
  },
)

function resetSkuErrors(): void {
  for (const key of Object.keys(skuErrors)) delete skuErrors[key]
}

function clearSkuError(field: string): void {
  if (skuErrors[field]) delete skuErrors[field]
  if (submitError.value) submitError.value = ''
}

function resetForm(): void {
  form.name = ''
  form.slug = ''
  form.categoryId = ''
  form.tagline = ''
  form.description = ''
  form.story = ''
  form.storage = ''
  form.shelfLife = ''
  form.leadTimeDays = '0'
  form.badge = ''
  form.channels = []
  form.sortOrder = '0'
  form.demoNote = ''
  form.ingredients = []
  form.allergens = []
  form.highlights = []

  includeSku.value = false
  skuForm.specLabel = ''
  skuForm.code = ''
  skuForm.priceYuan = ''
  skuForm.maxPerOrder = '1'
  skuForm.fulfillments = []
  skuForm.isActive = true
  skuForm.trackInventory = false
  skuForm.initialStock = '0'
  skuForm.sortOrder = ''

  submitError.value = ''
  slugError.value = ''
  resetSkuErrors()
}

watch(
  () => props.modelValue,
  (open) => {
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

function onSlugInput(): void {
  if (slugError.value) slugError.value = ''
  if (submitError.value) submitError.value = ''
}

function onIncludeSkuChange(): void {
  resetSkuErrors()
  if (submitError.value) submitError.value = ''
}

function toggleFulfillment(fulfillment: Fulfillment, checked: boolean): void {
  const next = new Set(skuForm.fulfillments)
  if (checked) {
    if (fulfillment === 'express') {
      // 同一 SKU 不能混选鲜作与寄送履约：选择全国快递时清掉本地履约
      next.clear()
      next.add('express')
    } else {
      next.delete('express')
      next.add(fulfillment)
    }
  } else {
    next.delete(fulfillment)
  }
  skuForm.fulfillments = orderFulfillments([...next])
  clearSkuError('fulfillments')
}

function validateSkuSection(): boolean {
  resetSkuErrors()
  if (!includeSku.value) return true
  const errors: Record<string, string> = {}

  const specLabel = skuForm.specLabel.trim()
  if (!specLabel) errors.specLabel = '请填写 SKU 规格'
  else if (specLabel.length > 128) errors.specLabel = 'SKU 规格最多 128 个字符'

  const code = skuForm.code.trim()
  if (!code) errors.code = '请填写 SKU 编码'
  else if (!SKU_CODE_PATTERN.test(code)) {
    errors.code =
      'SKU 编码只能使用字母、数字、点、下划线、连字符，须以字母或数字开头，最多 64 位（全局唯一）'
  }

  const price = priceParse.value
  if (!price.ok) {
    errors.priceYuan =
      price.reason === 'empty' ? '请输入售价（元）' : yuanParseErrorMessage(price)
  }

  const maxPerOrder = parseIntegerInput(skuForm.maxPerOrder, { min: 1, max: 99 })
  if (!maxPerOrder.ok) {
    errors.maxPerOrder = integerErrorText(maxPerOrder, '每单限购', ' 1–99 的整数')
  }

  if (form.channels.length === 0) {
    errors.fulfillments = '请先勾选商品销售通道，再选择该 SKU 的履约方式'
  } else if (skuForm.fulfillments.length === 0) {
    errors.fulfillments = '至少选择一种履约方式'
  } else if (!isSkuFulfillmentCompatibleWithChannels(skuForm.fulfillments, form.channels)) {
    errors.fulfillments =
      '所选履约方式与商品销售通道不匹配：local 可选 pickup / local_delivery，express 只能 express，且同一 SKU 不能混选'
  }

  if (skuForm.trackInventory) {
    const stock = parseIntegerInput(skuForm.initialStock, { min: 0, max: 1_000_000 })
    if (!stock.ok) {
      errors.initialStock = integerErrorText(stock, '初始库存', ' 0–1000000 的整数')
    }
  }

  if (skuForm.sortOrder.trim()) {
    const sort = parseIntegerInput(skuForm.sortOrder, {
      min: SKU_SORT_MIN,
      max: SKU_SORT_MAX,
    })
    if (!sort.ok) errors.sortOrder = '排序需为整数'
  }

  Object.assign(skuErrors, errors)
  return Object.keys(errors).length === 0
}

function buildSkuPayload(): SkuCreatePayload | null {
  const price = priceParse.value
  if (!price.ok) return null
  const maxPerOrder = parseIntegerInput(skuForm.maxPerOrder, { min: 1, max: 99 })
  if (!maxPerOrder.ok) return null

  const payload: SkuCreatePayload = {
    specLabel: skuForm.specLabel.trim(),
    code: skuForm.code.trim(),
    priceCents: price.cents,
    maxPerOrder: maxPerOrder.value,
    fulfillments: orderFulfillments(skuForm.fulfillments),
    isActive: skuForm.isActive,
    trackInventory: skuForm.trackInventory,
  }
  if (skuForm.trackInventory) {
    const stock = parseIntegerInput(skuForm.initialStock, { min: 0, max: 1_000_000 })
    if (stock.ok) payload.initialStock = stock.value
  }
  if (skuForm.sortOrder.trim()) {
    const sort = parseIntegerInput(skuForm.sortOrder, {
      min: SKU_SORT_MIN,
      max: SKU_SORT_MAX,
    })
    if (sort.ok) payload.sortOrder = sort.value
  }
  return payload
}

function buildPayload(): ProductCreatePayload | null {
  const leadTime = parseIntegerInput(form.leadTimeDays, { min: 0, max: 30 })
  const sortOrder = parseIntegerInput(form.sortOrder, { min: INT_MIN, max: INT_MAX })
  if (!leadTime.ok || !sortOrder.ok) return null

  const payload: ProductCreatePayload = {
    name: form.name.trim(),
    categoryId: form.categoryId,
    tagline: form.tagline.trim(),
    description: form.description.trim(),
    story: form.story.trim(),
    ingredients: form.ingredients.map((item) => item.trim()),
    allergens: form.allergens.map((item) => item.trim()),
    highlights: form.highlights.map((item) => item.trim()),
    storage: form.storage.trim(),
    shelfLife: form.shelfLife.trim(),
    leadTimeDays: leadTime.value,
    channels: (['local', 'express'] as Channel[]).filter((channel) =>
      form.channels.includes(channel),
    ),
    sortOrder: sortOrder.value,
  }

  const slug = form.slug.trim()
  if (slug) payload.slug = slug
  const badge = form.badge.trim()
  if (badge) payload.badge = badge
  const demoNote = form.demoNote.trim()
  if (demoNote) payload.demoNote = demoNote

  if (includeSku.value) {
    const sku = buildSkuPayload()
    if (!sku) return null
    payload.skus = [sku]
  }
  return payload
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
  const skuValid = validateSkuSection()
  if (!valid || !skuValid) {
    submitError.value = !valid
      ? '请先修正商品基本信息中的必填项与格式问题。'
      : '请先修正首个 SKU 中的填写问题。'
    return
  }

  const payload = buildPayload()
  if (!payload) {
    submitError.value = '表单内容尚未通过校验，请检查后再保存。'
    return
  }

  saving.value = true
  submitError.value = ''
  slugError.value = ''
  try {
    // POST /admin/products：后端强制保存为下架草稿，返回完整后台商品
    const created = await createAdminProduct(payload)
    emit('created', created)
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    submitError.value = getAdminErrorMessage(error, '商品创建失败，请稍后重试')
    if (isAdminApiError(error) && error.field) {
      if (error.field === 'slug') slugError.value = error.message
      if (
        includeSku.value &&
        ['specLabel', 'code', 'priceCents', 'maxPerOrder', 'fulfillments', 'initialStock', 'sortOrder'].includes(
          error.field,
        )
      ) {
        skuErrors[error.field] = error.message
      }
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="新建商品（保存为下架草稿）"
    width="900px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <el-alert type="info" :closable="false" show-icon class="dialog-alert">
      <template #title>
        新商品保存后默认是下架草稿（isActive=false），不会直接上架。
      </template>
      可先只填基本信息保存为无 SKU 草稿，再回到商品卡继续「新增 SKU」「定制项」「管理图片」，准备好后手动上架。创建弹窗不上传图片；无图时使用品牌占位图，上架前建议上传真实图片。
    </el-alert>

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
      class="create-form"
      @submit.prevent="handleSubmit"
    >
      <h3 class="form-section-title">基本信息</h3>
      <div class="form-grid">
        <el-form-item label="商品名称（必填）" prop="name">
          <el-input
            v-model="form.name"
            maxlength="128"
            placeholder="请输入商品名称"
            autocomplete="off"
            aria-label="商品名称"
            @input="onFieldInput"
          />
        </el-form-item>
        <el-form-item label="slug（选填，创建后不可修改）" prop="slug">
          <el-input
            v-model="form.slug"
            maxlength="128"
            placeholder="留空由后端生成 product-xxxxxxxx"
            autocomplete="off"
            class="mono-input"
            aria-label="商品 slug"
            @input="onSlugInput"
          />
          <p class="field-hint">
            正则 <span class="mono">^[a-z0-9]+(?:-[a-z0-9]+)*$</span>，例如 seasonal-cake；创建后不可修改。
          </p>
          <p v-if="slugError" class="field-error" role="alert">{{ slugError }}</p>
        </el-form-item>

        <el-form-item label="商品分类（必填）" prop="categoryId">
          <el-select
            v-model="form.categoryId"
            placeholder="请选择分类"
            filterable
            :loading="Boolean(categoriesLoading)"
            style="width: 100%"
            aria-label="商品分类"
            @change="onFieldInput"
          >
            <el-option
              v-for="category in categories"
              :key="category.id"
              :value="category.id"
              :label="category.isActive ? category.name : `${category.name}（已停用）`"
            >
              <span class="category-option">
                <span>{{ category.name }}</span>
                <span class="category-option__meta mono">
                  {{ category.id }}{{ category.isActive ? '' : ' · 已停用' }}
                </span>
              </span>
            </el-option>
          </el-select>
          <p class="field-hint">分类下拉来自后台 GET /admin/categories，包含停用分类。</p>
          <div v-if="categoriesError" class="inline-category-error">
            <span>分类加载失败：{{ categoriesError }}</span>
            <el-button
              link
              type="primary"
              size="small"
              :loading="Boolean(categoriesLoading)"
              @click="emit('retry-categories')"
            >
              重试加载分类
            </el-button>
          </div>
        </el-form-item>

        <el-form-item label="角标（选填）" prop="badge">
          <el-input
            v-model="form.badge"
            maxlength="64"
            placeholder="例如：季节限定"
            autocomplete="off"
            @input="onFieldInput"
          />
        </el-form-item>
        <el-form-item label="一句话卖点（选填）" prop="tagline">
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
            placeholder="0–30 的整数"
            autocomplete="off"
            aria-label="提前预订天数"
            @input="onFieldInput"
          >
            <template #suffix>天</template>
          </el-input>
          <p class="field-hint">0–30 的整数，默认 0。</p>
        </el-form-item>
        <el-form-item label="商品排序" prop="sortOrder">
          <el-input
            v-model="form.sortOrder"
            inputmode="numeric"
            placeholder="-100000–100000 的整数"
            autocomplete="off"
            aria-label="商品排序"
            @input="onFieldInput"
          />
          <p class="field-hint">数值越小越靠前，默认 0。</p>
        </el-form-item>
      </div>

      <el-alert
        v-if="categoryWarning"
        class="dialog-alert category-alert"
        type="warning"
        :closable="false"
        show-icon
        :title="categoryWarning"
      />

      <el-form-item label="销售通道（必填，至少一个）" prop="channels">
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
          通道与履约方式必须匹配：鲜作 local ↔ 到店自取 / 同城配送；寄送 express ↔ 全国快递。
        </p>
      </el-form-item>

      <h3 class="form-section-title">文案与储存</h3>
      <el-form-item label="商品描述（必填）" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          maxlength="10000"
          show-word-limit
          placeholder="商品详情页展示的描述文案，至少 1 个字符"
          aria-label="商品描述"
          @input="onFieldInput"
        />
      </el-form-item>
      <el-form-item label="品牌故事（选填）" prop="story">
        <el-input
          v-model="form.story"
          type="textarea"
          :rows="2"
          maxlength="10000"
          show-word-limit
          placeholder="商品详情页展示的故事文案"
          @input="onFieldInput"
        />
      </el-form-item>
      <div class="form-grid">
        <el-form-item label="储存方式（选填）" prop="storage">
          <el-input
            v-model="form.storage"
            maxlength="255"
            placeholder="例如：0–4℃ 冷藏保存"
            autocomplete="off"
            @input="onFieldInput"
          />
        </el-form-item>
        <el-form-item label="保质期（选填）" prop="shelfLife">
          <el-input
            v-model="form.shelfLife"
            maxlength="255"
            placeholder="例如：冷藏建议 2 日内享用"
            autocomplete="off"
            @input="onFieldInput"
          />
        </el-form-item>
      </div>
      <el-form-item label="后台备注 demoNote（选填）" prop="demoNote">
        <el-input
          v-model="form.demoNote"
          type="textarea"
          :rows="2"
          maxlength="2000"
          show-word-limit
          placeholder="仅后台/演示使用，不展示在顾客端主流程"
          @input="onFieldInput"
        />
      </el-form-item>

      <h3 class="form-section-title">卖点、配料与过敏原</h3>
      <el-form-item label="商品亮点（字符串数组，可增删）" prop="highlights">
        <StringListEditor
          v-model="form.highlights"
          item-label="亮点"
          placeholder="例如：低糖配方；逐条添加，不会按逗号拆分"
          :disabled="saving"
          @update:model-value="onFieldInput"
        />
      </el-form-item>
      <el-form-item label="配料（字符串数组，可增删）" prop="ingredients">
        <StringListEditor
          v-model="form.ingredients"
          item-label="配料"
          placeholder="例如：低筋面粉；逐项添加，不会按逗号拆分"
          :disabled="saving"
          @update:model-value="onFieldInput"
        />
      </el-form-item>
      <el-form-item label="过敏原提示（字符串数组，可增删）" prop="allergens">
        <StringListEditor
          v-model="form.allergens"
          item-label="过敏原"
          placeholder="例如：含麸质谷物；逐项添加"
          :disabled="saving"
          @update:model-value="onFieldInput"
        />
      </el-form-item>

      <h3 class="form-section-title">初始 SKU（可选）</h3>
      <div class="sku-toggle-box">
        <div class="sku-toggle-box__text">
          <span class="sku-toggle-box__title">同时创建首个 SKU</span>
          <span class="sku-toggle-box__hint">
            不开启时保存为无 SKU 草稿（后端支持的合法状态），之后可在商品卡点击「新增 SKU」创建多个 SKU。
          </span>
        </div>
        <el-switch
          v-model="includeSku"
          aria-label="同时创建首个 SKU"
          @change="onIncludeSkuChange"
        />
      </div>

      <div v-if="includeSku" class="sku-panel">
        <div class="form-grid">
          <el-form-item label="SKU 规格（必填）" :error="skuErrors.specLabel">
            <el-input
              v-model="skuForm.specLabel"
              maxlength="128"
              placeholder="例如：6 英寸 · 约 4–6 人分享"
              autocomplete="off"
              aria-label="SKU 规格"
              @input="clearSkuError('specLabel')"
            />
          </el-form-item>
          <el-form-item label="SKU 编码（必填，全局唯一）" :error="skuErrors.code">
            <el-input
              v-model="skuForm.code"
              maxlength="64"
              placeholder="例如：SY-SEASON-6"
              autocomplete="off"
              class="mono-input"
              aria-label="SKU 编码"
              @input="clearSkuError('code')"
            />
            <p class="field-hint">
              正则 <span class="mono">^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$</span>，重复编码会返回 409。
            </p>
          </el-form-item>

          <el-form-item label="售价（元）" :error="skuErrors.priceYuan">
            <el-input
              v-model="skuForm.priceYuan"
              inputmode="decimal"
              maxlength="16"
              placeholder="例如 88.00"
              autocomplete="off"
              aria-label="SKU 售价（元）"
              @input="clearSkuError('priceYuan')"
            >
              <template #suffix>元</template>
            </el-input>
            <p class="price-hint" :class="`price-hint--${priceHint.tone}`">{{ priceHint.text }}</p>
          </el-form-item>
          <el-form-item label="每单限购（件）" :error="skuErrors.maxPerOrder">
            <el-input
              v-model="skuForm.maxPerOrder"
              inputmode="numeric"
              maxlength="4"
              placeholder="1–99 的整数"
              autocomplete="off"
              aria-label="SKU 每单限购"
              @input="clearSkuError('maxPerOrder')"
            >
              <template #suffix>件</template>
            </el-input>
            <p class="field-hint">1–99 的整数，默认 1。</p>
          </el-form-item>

          <el-form-item label="排序（选填）" :error="skuErrors.sortOrder">
            <el-input
              v-model="skuForm.sortOrder"
              inputmode="numeric"
              placeholder="留空按顺序追加"
              autocomplete="off"
              aria-label="SKU 排序"
              @input="clearSkuError('sortOrder')"
            />
          </el-form-item>
          <el-form-item label="SKU 状态">
            <div class="switch-box">
              <el-switch v-model="skuForm.isActive" aria-label="首个 SKU 是否启用" />
              <span class="switch-box__label" :class="skuForm.isActive ? 'is-on' : 'is-off'">
                {{ skuForm.isActive ? '启用（默认）' : '暂不启用' }}
              </span>
            </div>
            <p class="field-hint">新 SKU 默认启用；停用后不可售，可稍后在 SKU 行重新上架。</p>
          </el-form-item>
        </div>

        <el-form-item label="支持的履约方式（必填）" :error="skuErrors.fulfillments">
          <div v-if="form.channels.length === 0" class="fulfillment-empty">
            请先在上方勾选商品销售通道，再选择该 SKU 的履约方式。
          </div>
          <div v-else class="fulfillment-group">
            <el-checkbox
              v-for="option in availableFulfillments"
              :key="option"
              :model-value="skuForm.fulfillments.includes(option)"
              border
              @change="(checked: string | number | boolean) => toggleFulfillment(option, Boolean(checked))"
            >
              <span class="fulfillment-option">
                <span class="fulfillment-option__name">{{ getFulfillmentLabel(option) }}</span>
                <span class="fulfillment-option__raw mono">
                  {{ option }} · {{ option === 'express' ? '仅 express' : '仅 local' }}
                </span>
              </span>
            </el-checkbox>
          </div>
          <p class="field-hint">
            根据商品销售通道给出合法选项：local 可选到店自取 / 同城配送，express 只能全国快递。同一 SKU 不能同时混选鲜作与寄送履约；商品同时启用两个通道时，请分两个 SKU 分别设置。至少保留一种。
          </p>
        </el-form-item>

        <div class="track-box">
          <div class="track-box__head">
            <div class="track-box__text">
              <span class="track-box__title">启用库存管理 trackInventory</span>
              <span class="track-box__hint">
                默认关闭（按制作产能）。开启后后端会在同一事务创建库存记录，初始库存 = 下方填写的数量（默认 0）；之后可在「产能与库存 → 可售库存」调整。
              </span>
            </div>
            <el-switch
              v-model="skuForm.trackInventory"
              aria-label="首个 SKU 是否启用库存管理"
              @change="clearSkuError('initialStock')"
            />
          </div>
          <el-form-item
            v-if="skuForm.trackInventory"
            label="初始库存（非负整数，默认 0）"
            :error="skuErrors.initialStock"
            class="stock-item"
          >
            <el-input
              v-model="skuForm.initialStock"
              inputmode="numeric"
              maxlength="7"
              placeholder="0–1000000 的整数"
              autocomplete="off"
              aria-label="首个 SKU 初始库存"
              @input="clearSkuError('initialStock')"
            >
              <template #suffix>件</template>
            </el-input>
            <p class="field-hint">仅开启库存管理时提交 initialStock；关闭时不会提交大于 0 的库存。</p>
          </el-form-item>
        </div>
      </div>

      <p class="form-note">
        创建请求 POST /admin/products 只提交：name、slug（选填）、categoryId、tagline、description、story、ingredients、allergens、highlights、storage、shelfLife、leadTimeDays、badge、channels、sortOrder、demoNote，以及可选的初始 skus 数组（最多 1 个，其余 SKU 请在商品卡继续新增）。保存后返回完整后台商品，后端会强制 isActive=false。
      </p>

      <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">保存草稿</button>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSubmit">
          {{ saving ? '正在创建…' : '保存为草稿' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-alert {
  margin-bottom: 12px;
}

.category-alert {
  margin-top: -4px;
}

.create-form :deep(.el-form-item) {
  margin-bottom: 15px;
}

.form-section-title {
  margin: 4px 0 10px;
  padding-bottom: 5px;
  border-bottom: 1px dashed var(--line);
  font-size: 13px;
  font-weight: 650;
  color: var(--text-regular);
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

.field-error {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--danger-ink);
}

.mono-input :deep(.el-input__inner) {
  font-family: var(--font-mono);
}

.inline-category-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--danger-ink);
  line-height: 1.5;
}

.category-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.category-option__meta {
  font-size: 11.5px;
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

.sku-toggle-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
}

.sku-toggle-box__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sku-toggle-box__title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}

.sku-toggle-box__hint {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.sku-panel {
  margin-top: 12px;
  padding: 14px 14px 2px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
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
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line-soft);
  background: var(--surface);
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
  margin-top: 12px;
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
  .sku-toggle-box,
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

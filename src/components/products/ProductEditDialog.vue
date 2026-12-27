<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import { Picture } from '@element-plus/icons-vue'
import type {
  AdminCategory,
  Channel,
  Fulfillment,
  Product,
  ProductUpdatePayload,
} from '@/types'
import StringListEditor from '@/components/common/StringListEditor.vue'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { updateAdminProduct } from '@/services/catalogService'
import { productImageUrl, resolveProductImageUrl } from '@/utils/assets'
import { getChannelLabel, getFulfillmentLabel } from '@/utils/labels'
import {
  integerErrorText,
  parseIntegerInput,
  sameStringArray,
  sameStringSet,
} from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  product: Product | null
  categories: AdminCategory[]
  categoriesLoading?: boolean
  categoriesError?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [product: Product]
  'manage-images': [product: Product]
  'retry-categories': []
}>()

const INT_MIN = -100_000
const INT_MAX = 100_000

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitError = ref('')
const noChanges = ref(false)

const form = reactive({
  name: '',
  categoryId: '',
  tagline: '',
  badge: '',
  leadTimeDays: '',
  channels: [] as Channel[],
  storage: '',
  shelfLife: '',
  description: '',
  story: '',
  sortOrder: '0',
  demoNote: '',
  ingredients: [] as string[],
  allergens: [] as string[],
  highlights: [] as string[],
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const categoryOptions = computed(() => {
  const list = (props.categories ?? []).map((category) => ({
    id: category.id,
    name: category.name,
    isActive: category.isActive,
  }))
  const product = props.product
  if (product && !list.some((category) => category.id === product.category)) {
    list.unshift({
      id: product.category,
      name: product.categoryName || product.category,
      isActive: product.categoryIsActive !== false,
    })
  }
  return list
})

const selectedCategory = computed(
  () => categoryOptions.value.find((category) => category.id === form.categoryId) ?? null,
)

const categoryWarning = computed(() => {
  const category = selectedCategory.value
  if (!category || category.isActive) return ''
  return `所选分类「${category.name}」当前已停用：商品仍可保存为草稿，但上架前需要先到「商品分类」启用该分类或改选启用分类；后端也会拒绝在停用分类下上架商品。`
})

const imagePreviewUrl = computed(() =>
  props.product ? resolveProductImageUrl(props.product) : null,
)
const imageCount = computed(() => props.product?.images?.length ?? 0)
const hasRealImage = computed(
  () => Boolean(props.product?.imageUrl) || imageCount.value > 0,
)
const imageSourceLabel = computed(() => {
  if (imageCount.value > 0) return `真实展示图片 ${imageCount.value} 张`
  if (hasRealImage.value) return '真实主图'
  if (productImageUrl(props.product?.imageKey)) return '内置演示插画（可上传真实图片替换）'
  return '品牌占位图（上架前建议上传真实图片）'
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
    if (sku.isActive === false) continue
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
    if (sku.isActive === false) continue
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
    return `销售通道与启用的 SKU 履约方式不匹配：所选通道「${names}」没有支持对应履约方式的启用 SKU（鲜作 local 需支持到店自取 / 同城配送，寄送 express 需支持全国快递）。请先到「编辑 SKU」调整履约方式，或取消勾选该通道。`
  }
  return ''
})

const orphanWarning = computed(() => {
  if (!channelsChanged.value || orphanFulfillments.value.length === 0) return ''
  const names = orphanFulfillments.value.map((f) => getFulfillmentLabel(f)).join('、')
  return `当前启用的 SKU 含有履约方式「${names}」，不在所选销售通道的匹配范围内。保存后这些履约方式不会在对应通道销售，请同步核对 SKU。`
})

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

const nameRule = {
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
}

const categoryRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if (!(value ?? '').trim()) {
      callback(new Error('请选择商品分类'))
      return
    }
    callback()
  },
  trigger: 'change',
}

const descriptionRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const text = (value ?? '').trim()
    if (text.length > 10000) {
      callback(new Error('商品描述最多 10000 个字符'))
      return
    }
    if (!text && (props.product?.description ?? '') !== '') {
      callback(new Error('请填写商品描述（后端要求至少 1 个字符）'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const storyRule = maxTrimmedRule('品牌故事', 10000)
storyRule.trigger = 'blur'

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

const sortOrderRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseIntegerInput(value ?? '', { min: INT_MIN, max: INT_MAX })
    if (!result.ok) {
      callback(new Error(integerErrorText(result, '排序值', ' -100000–100000 的整数')))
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

function stringListRule(label: string) {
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

const rules: FormRules = {
  name: [nameRule],
  categoryId: [categoryRule],
  tagline: [maxTrimmedRule('一句话卖点', 255)],
  badge: [maxTrimmedRule('角标', 64)],
  leadTimeDays: [leadTimeRule],
  sortOrder: [sortOrderRule],
  channels: [channelRule],
  storage: [maxTrimmedRule('储存方式', 255)],
  shelfLife: [maxTrimmedRule('保质期', 255)],
  description: [descriptionRule],
  story: [storyRule],
  demoNote: [maxTrimmedRule('后台备注', 2000)],
  ingredients: [stringListRule('配料')],
  allergens: [stringListRule('过敏原')],
  highlights: [stringListRule('商品亮点')],
}

function initFrom(product: Product): void {
  form.name = product.name
  form.categoryId = product.category
  form.tagline = product.tagline ?? ''
  form.badge = product.badge ?? ''
  form.leadTimeDays = String(product.leadTimeDays)
  form.channels = [...product.channels]
  form.storage = product.storage ?? ''
  form.shelfLife = product.shelfLife ?? ''
  form.description = product.description ?? ''
  form.story = product.story ?? ''
  form.sortOrder = String(product.sortOrder ?? 0)
  form.demoNote = product.demoNote ?? ''
  form.ingredients = [...(product.ingredients ?? [])]
  form.allergens = [...(product.allergens ?? [])]
  form.highlights = [...(product.highlights ?? [])]
}

watch(
  [() => props.modelValue, () => props.product?.id],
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

function handleManageImages(): void {
  if (saving.value || !props.product) return
  emit('manage-images', props.product)
}

function buildPayload(product: Product): ProductUpdatePayload {
  const payload: ProductUpdatePayload = {}

  const name = form.name.trim()
  if (name !== product.name) payload.name = name

  if (form.categoryId !== product.category) payload.categoryId = form.categoryId

  const tagline = form.tagline.trim()
  if (tagline !== (product.tagline ?? '')) payload.tagline = tagline

  const badge = form.badge.trim()
  const nextBadge = badge || null
  if (nextBadge !== (product.badge ?? null)) payload.badge = nextBadge

  const leadTime = parseIntegerInput(form.leadTimeDays, { min: 0, max: 30 })
  if (leadTime.ok && leadTime.value !== product.leadTimeDays) {
    payload.leadTimeDays = leadTime.value
  }

  const sortOrder = parseIntegerInput(form.sortOrder, { min: INT_MIN, max: INT_MAX })
  if (sortOrder.ok && sortOrder.value !== product.sortOrder) {
    payload.sortOrder = sortOrder.value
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

  const ingredients = form.ingredients.map((item) => item.trim())
  if (!sameStringArray(ingredients, product.ingredients ?? [])) {
    payload.ingredients = ingredients
  }

  const allergens = form.allergens.map((item) => item.trim())
  if (!sameStringArray(allergens, product.allergens ?? [])) {
    payload.allergens = allergens
  }

  const highlights = form.highlights.map((item) => item.trim())
  if (!sameStringArray(highlights, product.highlights ?? [])) {
    payload.highlights = highlights
  }

  const demoNote = form.demoNote.trim() || null
  if (demoNote !== (product.demoNote ?? null)) payload.demoNote = demoNote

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
    width="820px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <template v-if="product">
      <div class="identity-strip">
        <span>slug <span class="mono">{{ product.slug }}</span>（创建后不可修改）</span>
        <span>分类 · {{ product.categoryName || selectedCategory?.name || product.category }}</span>
        <span>商品 ID · <span class="mono">{{ product.id }}</span></span>
        <span>当前状态 · {{ product.isActive ? '已上架' : '草稿 / 已下架' }}</span>
      </div>

      <div class="image-strip">
        <div class="image-strip__thumb" :class="{ 'is-placeholder': !imagePreviewUrl }">
          <img
            v-if="imagePreviewUrl"
            :src="imagePreviewUrl"
            :alt="hasRealImage ? `${product.name} 商品图` : `${product.name} 演示插画`"
          />
          <span v-else class="image-strip__mark" aria-hidden="true">素</span>
        </div>
        <div class="image-strip__text">
          <p class="image-strip__title">商品展示图</p>
          <p class="image-strip__desc">{{ imageSourceLabel }}</p>
        </div>
        <el-button :icon="Picture" size="small" :disabled="saving" @click="handleManageImages">
          管理图片
        </el-button>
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
        <h3 class="form-section-title">基本信息</h3>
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

          <el-form-item label="商品分类" prop="categoryId">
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
                v-for="category in categoryOptions"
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
            <p class="field-hint">
              分类下拉来自后台分类接口（含停用分类）。slug 只读展示，不会提交到 PATCH。
            </p>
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
            <p class="field-hint">对应后端 leadTimeDays，0–30 的整数。</p>
          </el-form-item>
          <el-form-item label="商品排序" prop="sortOrder">
            <el-input
              v-model="form.sortOrder"
              inputmode="numeric"
              placeholder="-100000–100000 的整数"
              autocomplete="off"
              @input="onFieldInput"
            />
            <p class="field-hint">数值越小越靠前；保存后商品列表按「排序, id」展示。</p>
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
            通道与履约方式必须匹配：鲜作 local ↔ 到店自取 / 同城配送；寄送 express ↔ 全国快递。修改销售通道后，请核对各启用 SKU 的履约方式。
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

        <h3 class="form-section-title">文案与储存</h3>
        <el-form-item label="商品描述（必填）" prop="description">
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="3"
            maxlength="10000"
            show-word-limit
            placeholder="商品详情页展示的描述文案，至少 1 个字符"
            @input="onFieldInput"
          />
        </el-form-item>

        <el-form-item label="品牌故事" prop="story">
          <el-input
            v-model="form.story"
            type="textarea"
            :rows="3"
            maxlength="10000"
            show-word-limit
            placeholder="商品详情页展示的故事文案"
            @input="onFieldInput"
          />
        </el-form-item>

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

        <h3 class="form-section-title">其他</h3>
        <el-form-item label="后台备注 demoNote（选填）" prop="demoNote">
          <el-input
            v-model="form.demoNote"
            type="textarea"
            :rows="2"
            maxlength="2000"
            show-word-limit
            placeholder="仅后台/演示使用的备注，不会展示在顾客端主流程；留空保存为 null"
            @input="onFieldInput"
          />
        </el-form-item>

        <p class="form-note">
          仅提交真正发生变化的字段：name、categoryId、tagline、description、story、ingredients、allergens、storage、shelfLife、leadTimeDays、badge、channels、highlights、sortOrder、demoNote。slug、图片、SKU、定制项不通过此表单提交（slug 只读；图片由「管理图片」维护；SKU / 定制项由商品卡入口维护）；isActive 由商品卡片开关维护；badge / demoNote 清空传 null，数组清空传 []。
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
  margin-bottom: 10px;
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

.image-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--line-soft);
  background: var(--surface-muted);
}

.image-strip__thumb {
  width: 54px;
  height: 44px;
  flex: none;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface-warm);
  display: grid;
  place-items: center;
}

.image-strip__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.image-strip__mark {
  color: var(--brand-dark);
  font-weight: 700;
  font-size: 16px;
}

.image-strip__text {
  flex: 1;
  min-width: 0;
}

.image-strip__title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-regular);
}

.image-strip__desc {
  font-size: 12px;
  color: var(--text-soft);
  line-height: 1.5;
}

.dialog-alert {
  margin-bottom: 12px;
}

.channel-alert,
.category-alert {
  margin-top: -4px;
}

.edit-form {
  margin-top: 2px;
}

.edit-form :deep(.el-form-item) {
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
  .image-strip {
    flex-wrap: wrap;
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

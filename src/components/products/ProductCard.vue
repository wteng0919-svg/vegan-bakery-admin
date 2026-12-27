<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDown, EditPen, Picture, Plus } from '@element-plus/icons-vue'
import type { AdminCategory, Product, ProductSku } from '@/types'
import StatusTag from '@/components/common/StatusTag.vue'
import { resolveProductImageUrl } from '@/utils/assets'
import { buildProductReadiness, getProductCategoryName, isProductCategoryActive } from '@/utils/catalog'
import {
  getChannelLabel,
  getFulfillmentLabel,
} from '@/utils/labels'
import { formatMoney } from '@/utils/money'

const props = defineProps<{
  product: Product
  categories?: AdminCategory[]
  busyProduct?: boolean
  busySkuId?: string | null
}>()

const emit = defineEmits<{
  'edit-product': [product: Product]
  'create-sku': [product: Product]
  'edit-sku': [product: Product, sku: ProductSku]
  'edit-customizations': [product: Product, sku: ProductSku]
  'manage-images': [product: Product]
  'toggle-product': [product: Product, nextActive: boolean]
  'toggle-sku': [product: Product, sku: ProductSku, nextActive: boolean]
}>()

const detailsOpen = ref(false)

const detailsId = computed(() => `product-details-${props.product.id}`)
const imageUrl = computed(() => resolveProductImageUrl(props.product))
const imageCount = computed(() => props.product.images?.length ?? 0)
const hasRealImage = computed(() => Boolean(props.product.imageUrl) || imageCount.value > 0)
const productActive = computed(() => Boolean(props.product.isActive))
const categoryName = computed(() =>
  getProductCategoryName(props.product, props.categories),
)
const categoryActive = computed(() =>
  isProductCategoryActive(props.product, props.categories),
)
const readiness = computed(() => buildProductReadiness(props.product, props.categories))

const productStatusMeta = computed(() => {
  if (productActive.value) return { label: '已上架', tone: 'success' as const }
  if (!readiness.value.complete) return { label: '草稿 · 待完善', tone: 'warn' as const }
  return { label: '已下架', tone: 'muted' as const }
})

const switchHint = computed(() => {
  if (productActive.value) return '关闭后顾客端不可见，不删除任何记录'
  if (!readiness.value.ready) return '请先完成下方上架准备检查'
  return '打开开关并确认后即可上架'
})

const activeSkuCount = computed(
  () => props.product.skus.filter((sku) => Boolean(sku.isActive)).length,
)
const hasReadonlyContent = computed(
  () =>
    Boolean(
      props.product.description ||
        props.product.story ||
        props.product.highlights?.length ||
        props.product.ingredients?.length ||
        props.product.allergens?.length ||
        props.product.storage ||
        props.product.shelfLife ||
        props.product.demoNote,
    ),
)

function onProductSwitchChange(value: string | number | boolean): void {
  emit('toggle-product', props.product, Boolean(value))
}

function onSkuSwitchChange(sku: ProductSku, value: string | number | boolean): void {
  emit('toggle-sku', props.product, sku, Boolean(value))
}
</script>

<template>
  <article class="product-card panel" :aria-label="`商品 ${product.name}`">
    <div class="product-head">
      <div class="product-thumb" :class="{ 'is-placeholder': !imageUrl }">
        <img
          v-if="imageUrl"
          :src="imageUrl"
          :alt="hasRealImage ? `${product.name} 商品图` : `${product.name} 演示插画`"
          loading="lazy"
        />
        <span v-else class="thumb-placeholder">
          <span class="thumb-placeholder__mark" aria-hidden="true">素</span>
          <span class="thumb-placeholder__text">暂无图片</span>
        </span>
      </div>

      <div class="product-title-block">
        <div class="product-title-row">
          <h2 class="product-name">{{ product.name }}</h2>
          <span v-if="product.badge" class="badge-chip">{{ product.badge }}</span>
          <StatusTag :meta="productStatusMeta" />
          <span v-if="!categoryActive" class="category-off-chip">分类已停用</span>
        </div>
        <p class="product-tagline">{{ product.tagline || '暂无一句话卖点' }}</p>
        <div class="product-meta">
          <span class="meta-chip">
            slug <span class="mono">{{ product.slug }}</span>
          </span>
          <span class="meta-chip">分类 · {{ categoryName }}</span>
          <span class="meta-chip">提前预订 {{ product.leadTimeDays }} 天</span>
          <span class="meta-chip">图片 {{ imageCount }} 张</span>
          <span class="meta-chip">排序 <span class="num">{{ product.sortOrder }}</span></span>
          <span class="meta-chip">商品 ID · <span class="mono">{{ product.id }}</span></span>
        </div>
        <div class="product-channels">
          <span class="product-channels__label">销售通道</span>
          <span v-for="channel in product.channels" :key="channel" class="channel-chip">
            {{ getChannelLabel(channel) }}
            <span class="channel-chip__raw mono">{{ channel }}</span>
          </span>
          <span v-if="product.channels.length === 0" class="text-soft">未配置销售通道</span>
        </div>

        <div
          v-if="!productActive"
          class="readiness-strip"
          aria-label="上架准备检查"
        >
          <span class="readiness-strip__label">上架准备</span>
          <span
            v-for="item in readiness.items"
            :key="item.key"
            class="ready-chip"
            :class="
              item.ok
                ? 'is-ok'
                : item.blocking
                  ? 'is-bad'
                  : 'is-suggest'
            "
            :title="item.detail"
          >
            <span class="ready-chip__mark" aria-hidden="true">{{ item.ok ? '✓' : '!' }}</span>
            {{ item.label }}
          </span>
        </div>
        <p v-if="!productActive && !readiness.ready" class="readiness-detail">
          暂不能上架：{{ readiness.blockers[0] }}
        </p>
      </div>

      <div class="product-side">
        <div class="product-switch">
          <span class="switch-title">{{ productActive ? '商品上下架' : '上架开关（当前为草稿/下架）' }}</span>
          <div class="switch-line">
            <el-switch
              :model-value="productActive"
              :loading="Boolean(busyProduct)"
              :disabled="Boolean(busyProduct)"
              :aria-label="`${product.name} 商品上下架开关`"
              @change="onProductSwitchChange"
            />
            <span class="switch-label" :class="productActive ? 'is-on' : 'is-off'">
              {{ productActive ? '已上架' : '未上架' }}
            </span>
          </div>
          <p class="switch-hint">{{ switchHint }}</p>
        </div>
        <div class="product-side__actions">
          <el-button
            :icon="EditPen"
            :disabled="Boolean(busyProduct)"
            @click="emit('edit-product', product)"
          >
            编辑商品
          </el-button>
          <el-button
            :icon="Picture"
            :disabled="Boolean(busyProduct)"
            @click="emit('manage-images', product)"
          >
            管理图片
          </el-button>
        </div>
      </div>
    </div>

    <div class="product-body">
      <div class="sku-section">
        <div class="sku-section__head">
          <h3 class="sku-section__title">
            SKU 规格
            <span class="count-chip">{{ product.skus.length }}</span>
            <span class="sku-section__on">{{ activeSkuCount }} 个销售中</span>
          </h3>
          <div class="sku-section__actions">
            <span class="sku-section__hint">SKU 可独立上下架；定制项在 SKU 行单独编辑</span>
            <el-button
              type="primary"
              plain
              size="small"
              :icon="Plus"
              :disabled="Boolean(busyProduct)"
              @click="emit('create-sku', product)"
            >
              新增 SKU
            </el-button>
          </div>
        </div>

        <div v-if="product.skus.length === 0" class="sku-empty">
          该商品还没有 SKU。草稿允许暂时没有 SKU；点击右上角「新增 SKU」添加规格后才能上架（至少保留一个启用且履约方式匹配的 SKU）。
        </div>
        <div v-else class="sku-table-wrap">
          <el-table :data="product.skus" row-key="id" class="sku-table">
            <el-table-column label="SKU 规格" min-width="236">
              <template #default="scope">
                <div class="sku-spec">
                  <span class="sku-spec__label">{{ scope.row.specLabel }}</span>
                  <span class="sku-spec__meta">
                    <span class="mono">{{ scope.row.code }}</span>
                    <span class="mono sku-spec__id">{{ scope.row.id }}</span>
                  </span>
                  <span class="sku-spec__meta">
                    排序 {{ scope.row.sortOrder ?? '—' }}
                  </span>
                </div>
              </template>
            </el-table-column>

            <el-table-column label="价格" min-width="104">
              <template #default="scope">
                <div class="sku-price">
                  <span class="sku-price__value num">{{ formatMoney(scope.row.priceCents) }}</span>
                  <span class="sku-price__cents num">{{ scope.row.priceCents }} 分</span>
                </div>
              </template>
            </el-table-column>

            <el-table-column label="每单限购" min-width="86">
              <template #default="scope">
                <span class="num">{{ scope.row.maxPerOrder }} 件</span>
              </template>
            </el-table-column>

            <el-table-column label="支持履约方式" min-width="176">
              <template #default="scope">
                <div class="sku-ful">
                  <span
                    v-for="fulfillment in scope.row.fulfillments"
                    :key="fulfillment"
                    class="ful-chip"
                  >
                    {{ getFulfillmentLabel(fulfillment) }}
                  </span>
                  <span v-if="scope.row.fulfillments.length === 0" class="text-soft">—</span>
                </div>
              </template>
            </el-table-column>

            <el-table-column label="库存方式" min-width="104">
              <template #default="scope">
                <span
                  v-if="typeof scope.row.trackInventory === 'boolean'"
                  class="track-chip"
                  :class="scope.row.trackInventory ? 'is-inventory' : 'is-capacity'"
                >
                  {{ scope.row.trackInventory ? '库存管理' : '制作产能' }}
                </span>
                <span v-else class="text-soft">—</span>
              </template>
            </el-table-column>

            <el-table-column label="定制项" min-width="136">
              <template #default="scope">
                <div class="sku-custom">
                  <span class="sku-custom__count">
                    {{ scope.row.customizations?.length ? `${scope.row.customizations.length} 项` : '未配置' }}
                  </span>
                  <el-button
                    link
                    type="primary"
                    size="small"
                    :disabled="busySkuId === scope.row.id || Boolean(busyProduct)"
                    @click="emit('edit-customizations', product, scope.row)"
                  >
                    定制项
                  </el-button>
                </div>
              </template>
            </el-table-column>

            <el-table-column label="SKU 状态" min-width="152">
              <template #default="scope">
                <div class="sku-status">
                  <el-switch
                    :model-value="Boolean(scope.row.isActive)"
                    :loading="busySkuId === scope.row.id"
                    :disabled="busySkuId === scope.row.id"
                    :aria-label="`${scope.row.specLabel} SKU 上下架开关`"
                    @change="(value: string | number | boolean) => onSkuSwitchChange(scope.row, value)"
                  />
                  <span class="switch-label" :class="scope.row.isActive ? 'is-on' : 'is-off'">
                    {{ scope.row.isActive ? '销售中' : '已下架' }}
                  </span>
                </div>
              </template>
            </el-table-column>

            <el-table-column label="操作" width="100" fixed="right">
              <template #default="scope">
                <el-button
                  link
                  type="primary"
                  size="small"
                  :disabled="busySkuId === scope.row.id || Boolean(busyProduct)"
                  @click="emit('edit-sku', product, scope.row)"
                >
                  编辑 SKU
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <div class="product-readonly">
        <button
          type="button"
          class="readonly-toggle"
          :aria-expanded="detailsOpen"
          :aria-controls="detailsId"
          @click="detailsOpen = !detailsOpen"
        >
          <span>商品文案、配料、过敏原与亮点</span>
          <el-icon class="readonly-toggle__icon" :class="{ 'is-open': detailsOpen }">
            <ArrowDown />
          </el-icon>
        </button>
        <el-collapse-transition>
          <div v-show="detailsOpen" :id="detailsId" class="readonly-body">
            <p v-if="!hasReadonlyContent" class="text-soft">暂无更多商品文案信息。</p>
            <template v-else>
              <div class="readonly-grid">
                <div v-if="product.description" class="readonly-block readonly-block--wide">
                  <span class="readonly-block__label">商品描述</span>
                  <p class="readonly-block__text">{{ product.description }}</p>
                </div>
                <div v-if="product.story" class="readonly-block readonly-block--wide">
                  <span class="readonly-block__label">品牌故事</span>
                  <p class="readonly-block__text">{{ product.story }}</p>
                </div>
                <div v-if="product.highlights?.length" class="readonly-block">
                  <span class="readonly-block__label">商品亮点</span>
                  <ul class="readonly-list">
                    <li v-for="(highlight, index) in product.highlights" :key="index">
                      {{ highlight }}
                    </li>
                  </ul>
                </div>
                <div v-if="product.ingredients?.length" class="readonly-block">
                  <span class="readonly-block__label">配料（{{ product.ingredients.length }} 项）</span>
                  <div class="readonly-chips">
                    <span
                      v-for="(ingredient, index) in product.ingredients"
                      :key="index"
                      class="readonly-chip"
                    >
                      {{ ingredient }}
                    </span>
                  </div>
                </div>
                <div v-if="product.allergens?.length" class="readonly-block">
                  <span class="readonly-block__label">过敏原提示</span>
                  <div class="readonly-chips">
                    <span
                      v-for="(allergen, index) in product.allergens"
                      :key="index"
                      class="readonly-chip readonly-chip--warn"
                    >
                      {{ allergen }}
                    </span>
                  </div>
                </div>
                <div class="readonly-block">
                  <span class="readonly-block__label">储存与保质期</span>
                  <p class="readonly-block__text">
                    储存：{{ product.storage || '—' }}<br />
                    保质期：{{ product.shelfLife || '—' }}
                  </p>
                  <p v-if="product.demoNote" class="readonly-block__demo">{{ product.demoNote }}</p>
                </div>
              </div>
              <p class="readonly-note">
                文案、配料、过敏原、亮点与排序可在「编辑商品」修改；定制项点击 SKU 行的「定制项」；图片点击「管理图片」上传、设主图与排序。
              </p>
            </template>
          </div>
        </el-collapse-transition>
      </div>
    </div>
  </article>
</template>

<style scoped>
.product-card {
  overflow: hidden;
}

.product-head {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 16px 18px 14px;
  background:
    linear-gradient(110deg, #fbf6ef 0%, rgba(255, 253, 249, 0) 46%),
    var(--surface);
}

.product-thumb {
  width: 82px;
  height: 66px;
  flex: none;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface-warm);
  display: grid;
  place-items: center;
  color: var(--brand-dark);
  font-size: 20px;
  font-weight: 650;
}

.product-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.thumb-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  width: 100%;
  height: 100%;
  background:
    radial-gradient(circle at 50% 34%, rgba(222, 153, 84, 0.16), transparent 62%),
    var(--surface-warm);
}

.thumb-placeholder__mark {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 14px;
  font-weight: 700;
}

.thumb-placeholder__text {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-soft);
  line-height: 1.3;
}

.product-title-block {
  flex: 1;
  min-width: 0;
}

.product-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
}

.product-name {
  font-size: 17px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.4;
  margin-right: 2px;
}

.badge-chip {
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--wheat-soft);
  color: var(--wheat-ink);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.6;
}

.category-off-chip {
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--warn-bg);
  border: 1px solid var(--warn-line);
  color: var(--warn-ink);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.6;
}

.product-tagline {
  margin-top: 4px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.product-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  margin-top: 9px;
}

.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.meta-chip .mono,
.meta-chip .num {
  color: var(--text-regular);
}

.product-channels {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  margin-top: 8px;
  font-size: 12.5px;
}

.product-channels__label {
  color: var(--text-soft);
}

.channel-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--green-line);
  background: var(--green-soft);
  color: var(--green-ink);
  font-weight: 600;
  font-size: 12px;
  line-height: 1.65;
}

.channel-chip__raw {
  font-weight: 400;
  opacity: 0.78;
  font-size: 11px;
}

.readiness-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px dashed var(--line-soft);
}

.readiness-strip__label {
  font-size: 11.5px;
  color: var(--text-soft);
  margin-right: 2px;
}

.ready-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  border: 1px solid var(--line);
  font-size: 11.5px;
  line-height: 1.65;
  font-weight: 600;
}

.ready-chip__mark {
  display: inline-grid;
  place-items: center;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  font-size: 9.5px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.65);
}

.ready-chip.is-ok {
  background: var(--success-bg);
  border-color: var(--success-line);
  color: var(--success-ink);
}

.ready-chip.is-bad {
  background: var(--danger-bg);
  border-color: var(--danger-line);
  color: var(--danger-ink);
}

.ready-chip.is-suggest {
  background: var(--warn-bg);
  border-color: var(--warn-line);
  color: var(--warn-ink);
}

.readiness-detail {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--danger-ink);
  overflow-wrap: anywhere;
}

.product-side {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  padding-left: 16px;
  border-left: 1px solid var(--line-soft);
  min-width: 172px;
}

.product-side__actions {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  width: 100%;
}

.product-side__actions .el-button {
  margin-left: 0;
}

.product-switch {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}

.switch-title {
  font-size: 12px;
  color: var(--text-soft);
}

.switch-line {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.switch-label {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.switch-label.is-on {
  color: var(--success-ink);
}

.switch-label.is-off {
  color: var(--muted-ink);
}

.switch-hint {
  font-size: 11.5px;
  color: var(--text-faint);
  text-align: right;
  line-height: 1.5;
}

.product-body {
  border-top: 1px solid var(--line-soft);
}

.sku-section {
  padding: 14px 18px 4px;
}

.sku-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-bottom: 9px;
}

.sku-section__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 650;
  color: var(--text);
}

.sku-section__actions {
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
  padding: 0 6px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12px;
  font-weight: 650;
}

.sku-section__on {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-soft);
}

.sku-section__hint {
  font-size: 12px;
  color: var(--text-soft);
}

.sku-empty {
  padding: 10px 12px 14px;
  margin-bottom: 8px;
  color: var(--text-regular);
  font-size: 13px;
  line-height: 1.65;
  border-radius: 9px;
  border: 1px dashed var(--line);
  background: var(--surface-muted);
}

.sku-table-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
}

.sku-table {
  min-width: 1140px;
}

.sku-spec {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.45;
}

.sku-spec__label {
  font-weight: 600;
  color: var(--text);
}

.sku-spec__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 8px;
  font-size: 11.5px;
  color: var(--text-soft);
}

.sku-spec__id {
  opacity: 0.85;
}

.sku-price {
  display: flex;
  flex-direction: column;
  line-height: 1.4;
}

.sku-price__value {
  font-weight: 650;
  color: var(--text);
}

.sku-price__cents {
  font-size: 11.5px;
  color: var(--text-soft);
}

.sku-ful {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.ful-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--surface-warm);
  border: 1px solid var(--line);
  color: var(--text-regular);
  font-size: 12px;
  line-height: 1.6;
  white-space: nowrap;
}

.track-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
}

.track-chip.is-inventory {
  background: var(--green-soft);
  border: 1px solid var(--green-line);
  color: var(--green-ink);
}

.track-chip.is-capacity {
  background: var(--surface-muted);
  border: 1px solid var(--line);
  color: var(--text-regular);
}

.sku-custom {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 6px;
}

.sku-custom__count {
  font-size: 12.5px;
  color: var(--text-regular);
}

.sku-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.product-readonly {
  padding: 8px 18px 14px;
}

.readonly-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 2px;
  border: 0;
  background: transparent;
  color: var(--brand);
  font-size: 13px;
  font-weight: 600;
}

.readonly-toggle:hover {
  color: var(--brand-dark);
}

.readonly-toggle__icon {
  transition: transform 0.18s ease;
}

.readonly-toggle__icon.is-open {
  transform: rotate(180deg);
}

.readonly-body {
  margin-top: 6px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--line-soft);
  background: var(--surface-muted);
}

.readonly-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 20px;
}

.readonly-block {
  min-width: 0;
}

.readonly-block--wide {
  grid-column: 1 / -1;
}

.readonly-block__label {
  display: block;
  margin-bottom: 3px;
  font-size: 12px;
  font-weight: 650;
  color: var(--text-regular);
}

.readonly-block__text {
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

.readonly-block__demo {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-faint);
}

.readonly-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-left: 16px;
  list-style: disc;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.readonly-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.readonly-chip {
  display: inline-flex;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--surface);
  border: 1px solid var(--line);
  color: var(--text-regular);
  font-size: 12px;
  line-height: 1.65;
}

.readonly-chip--warn {
  background: var(--warn-bg);
  border-color: var(--warn-line);
  color: var(--warn-ink);
}

.readonly-note {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-soft);
}

@media (max-width: 900px) {
  .product-head {
    flex-wrap: wrap;
  }
  .product-side {
    width: 100%;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding-left: 0;
    padding-top: 10px;
    border-left: 0;
    border-top: 1px dashed var(--line-soft);
  }
  .product-switch {
    align-items: flex-start;
  }
  .switch-hint {
    text-align: left;
  }
  .product-side__actions {
    width: auto;
    flex-direction: row;
    flex-wrap: wrap;
  }
}

@media (max-width: 640px) {
  .product-head {
    padding: 13px 12px 12px;
    gap: 10px;
  }
  .product-thumb {
    width: 60px;
    height: 48px;
    border-radius: 10px;
  }
  .thumb-placeholder__text {
    display: none;
  }
  .product-name {
    font-size: 16px;
  }
  .sku-section {
    padding: 12px 12px 4px;
  }
  .sku-section__hint {
    display: none;
  }
  .product-readonly {
    padding: 6px 12px 12px;
  }
  .readonly-grid {
    grid-template-columns: 1fr;
  }
  .product-side__actions {
    width: 100%;
  }
  .product-side__actions .el-button {
    flex: 1 1 120px;
  }
  .switch-hint {
    display: none;
  }
}
</style>

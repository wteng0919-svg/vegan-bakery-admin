<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDown, EditPen } from '@element-plus/icons-vue'
import type { Product, ProductSku } from '@/types'
import StatusTag from '@/components/common/StatusTag.vue'
import { productImageUrl } from '@/utils/assets'
import {
  getCategoryLabel,
  getChannelLabel,
  getFulfillmentLabel,
} from '@/utils/labels'
import { formatMoney } from '@/utils/money'

const props = defineProps<{
  product: Product
  busyProduct?: boolean
  busySkuId?: string | null
}>()

const emit = defineEmits<{
  'edit-product': [product: Product]
  'edit-sku': [product: Product, sku: ProductSku]
  'toggle-product': [product: Product, nextActive: boolean]
  'toggle-sku': [product: Product, sku: ProductSku, nextActive: boolean]
}>()

const detailsOpen = ref(false)

const detailsId = computed(() => `product-details-${props.product.id}`)
const imageUrl = computed(() => productImageUrl(props.product.imageKey))
const productActive = computed(() => Boolean(props.product.isActive))
const productStatusMeta = computed(() =>
  productActive.value
    ? { label: '已上架', tone: 'success' as const }
    : { label: '已下架', tone: 'muted' as const },
)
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
      <div class="product-thumb">
        <img
          v-if="imageUrl"
          :src="imageUrl"
          :alt="`${product.name} 演示插画`"
          loading="lazy"
        />
        <span v-else aria-hidden="true">{{ product.name.slice(0, 1) || '商' }}</span>
      </div>

      <div class="product-title-block">
        <div class="product-title-row">
          <h2 class="product-name">{{ product.name }}</h2>
          <span v-if="product.badge" class="badge-chip">{{ product.badge }}</span>
          <StatusTag :meta="productStatusMeta" />
        </div>
        <p class="product-tagline">{{ product.tagline || '暂无一句话卖点' }}</p>
        <div class="product-meta">
          <span class="meta-chip">
            slug <span class="mono">{{ product.slug }}</span>
          </span>
          <span class="meta-chip">分类 · {{ getCategoryLabel(product.category) }}</span>
          <span class="meta-chip">提前预订 {{ product.leadTimeDays }} 天</span>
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
      </div>

      <div class="product-side">
        <div class="product-switch">
          <span class="switch-title">商品上下架</span>
          <div class="switch-line">
            <el-switch
              :model-value="productActive"
              :loading="Boolean(busyProduct)"
              :disabled="Boolean(busyProduct)"
              :aria-label="`${product.name} 商品上下架开关`"
              @change="onProductSwitchChange"
            />
            <span class="switch-label" :class="productActive ? 'is-on' : 'is-off'">
              {{ productActive ? '已上架' : '已下架' }}
            </span>
          </div>
          <p class="switch-hint">下架后顾客端不可见，不删除任何记录</p>
        </div>
        <el-button :icon="EditPen" @click="emit('edit-product', product)">编辑商品</el-button>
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
          <span class="sku-section__hint">SKU 可独立上下架；价格、限购、履约方式在「编辑 SKU」中维护</span>
        </div>

        <div v-if="product.skus.length === 0" class="sku-empty">该商品暂时没有 SKU 记录。</div>
        <div v-else class="sku-table-wrap">
          <el-table :data="product.skus" row-key="id" class="sku-table">
            <el-table-column label="SKU 规格" min-width="230">
              <template #default="scope">
                <div class="sku-spec">
                  <span class="sku-spec__label">{{ scope.row.specLabel }}</span>
                  <span class="sku-spec__meta">
                    <span class="mono">{{ scope.row.code }}</span>
                    <span class="mono sku-spec__id">{{ scope.row.id }}</span>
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

            <el-table-column label="每单限购" min-width="92">
              <template #default="scope">
                <span class="num">{{ scope.row.maxPerOrder }} 件</span>
              </template>
            </el-table-column>

            <el-table-column label="支持履约方式" min-width="196">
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

            <el-table-column label="SKU 状态" min-width="156">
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

            <el-table-column label="操作" width="104" fixed="right">
              <template #default="scope">
                <el-button
                  link
                  type="primary"
                  size="small"
                  :disabled="busySkuId === scope.row.id"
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
          <span>文案、配料与过敏原（只读信息）</span>
          <el-icon class="readonly-toggle__icon" :class="{ 'is-open': detailsOpen }">
            <ArrowDown />
          </el-icon>
        </button>
        <el-collapse-transition>
          <div v-show="detailsOpen" :id="detailsId" class="readonly-body">
            <p v-if="!hasReadonlyContent" class="text-soft">暂无更多只读信息。</p>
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
                配料、过敏原、亮点与定制项当前为只读展示；编辑它们及上传图片待后端扩展。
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

.meta-chip .mono {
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
  gap: 4px 12px;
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
  padding: 10px 0 16px;
  color: var(--text-soft);
  font-size: 13px;
}

.sku-table-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
}

.sku-table {
  min-width: 880px;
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
  .product-name {
    font-size: 16px;
  }
  .sku-section {
    padding: 12px 12px 4px;
  }
  .product-readonly {
    padding: 6px 12px 12px;
  }
  .readonly-grid {
    grid-template-columns: 1fr;
  }
  .product-side {
    flex-wrap: wrap;
    gap: 8px;
  }
  .switch-hint {
    display: none;
  }
}
</style>

export type Channel = 'local' | 'express'
export type Fulfillment = 'pickup' | 'local_delivery' | 'express'
export type ProductCategory = 'cake' | 'dessert' | 'bakery'
export type CustomizationType = 'text' | 'choice'
export type CustomizationGroup = 'cake' | 'gift' | 'service' | 'note'

export const CHANNELS: readonly Channel[] = ['local', 'express']
export const FULFILLMENTS: readonly Fulfillment[] = ['pickup', 'local_delivery', 'express']
export const CUSTOMIZATION_GROUPS: readonly CustomizationGroup[] = [
  'cake',
  'gift',
  'service',
  'note',
]

/* ----------------------------- 定制项 ----------------------------- */

export interface CustomizationChoice {
  value: string
  label: string
  priceDeltaCents: number
  hint?: string | null
}

export interface CustomizationOption {
  id: string
  type: CustomizationType | string
  label: string
  group: CustomizationGroup | string
  helpText?: string | null
  required: boolean
  maxLength?: number | null
  placeholder?: string | null
  defaultValue: string
  choices?: CustomizationChoice[] | null
}

/** PUT /admin/skus/{skuId}/customizations 中的选项输入（只提交后端允许的字段） */
export interface CustomizationChoiceInput {
  value: string
  label: string
  priceDeltaCents: number
  hint?: string | null
}

export interface CustomizationOptionInput {
  id: string
  type: CustomizationType
  label: string
  group: CustomizationGroup
  helpText?: string | null
  required: boolean
  maxLength?: number | null
  placeholder?: string | null
  defaultValue: string
  choices?: CustomizationChoiceInput[]
}

/* ----------------------------- 图片 ----------------------------- */

export interface ProductImage {
  id: number
  url: string
  altText: string
  sortOrder: number
  isPrimary: boolean
}

/** 后台图片列表返回的完整元数据 */
export interface AdminProductImage extends ProductImage {
  contentType: string
  width: number
  height: number
  sizeBytes: number
}

export interface ProductImageUpdatePayload {
  altText?: string
  sortOrder?: number
  isPrimary?: boolean
}

export interface ProductImageUploadPayload {
  file: File
  altText?: string
  isPrimary?: boolean
}

export interface ProductImageOrderPayload {
  imageIds: number[]
}

/* ----------------------------- 分类 ----------------------------- */

export interface AdminCategory {
  id: string
  name: string
  description: string
  sortOrder: number
  isActive: boolean
  productCount: number
}

/** POST /admin/categories */
export interface CategoryCreatePayload {
  id?: string
  name: string
  description?: string
  sortOrder?: number
  isActive?: boolean
}

/** PATCH /admin/categories/{categoryId}：只提交修改字段 */
export interface CategoryUpdatePayload {
  name?: string
  description?: string
  sortOrder?: number
  isActive?: boolean
}

/* ----------------------------- SKU ----------------------------- */

export interface ProductSku {
  id: string
  code: string
  specLabel: string
  priceCents: number
  imageKey: string
  /** 后台接口返回：当前商品主图 URL（无图时为空） */
  imageUrl?: string | null
  fulfillments: Fulfillment[]
  maxPerOrder: number
  customizations: CustomizationOption[]
  /** 仅后台接口返回（response_model_exclude_none 下未下架/未返回时可能缺省） */
  isActive?: boolean | null
  /** 后台接口返回：是否启用库存管理 */
  trackInventory?: boolean
  /** 后台接口返回：SKU 排序 */
  sortOrder?: number
}

/** POST /admin/products/{productId}/skus 或新建商品时的初始 SKU */
export interface SkuCreatePayload {
  specLabel: string
  code: string
  priceCents: number
  maxPerOrder: number
  fulfillments: Fulfillment[]
  isActive?: boolean
  trackInventory?: boolean
  /** 仅 trackInventory=true 时可 > 0 */
  initialStock?: number
  sortOrder?: number
}

/** PATCH /admin/skus/{skuId}：只提交发生变化的字段 */
export interface SkuUpdatePayload {
  code?: string
  specLabel?: string
  priceCents?: number
  maxPerOrder?: number
  isActive?: boolean
  trackInventory?: boolean
  fulfillments?: Fulfillment[]
  sortOrder?: number
}

/* ----------------------------- 商品 ----------------------------- */

export interface Product {
  id: string
  slug: string
  name: string
  /** 分类 id（保持旧字段兼容） */
  category: ProductCategory | string
  categoryName: string
  categoryIsActive: boolean
  tagline: string
  description: string
  story: string
  ingredients: string[]
  allergens: string[]
  storage: string
  shelfLife: string
  leadTimeDays: number
  badge?: string | null
  channels: Channel[]
  /** 旧四款保持原值，新商品为 "" */
  imageKey: string
  /** 当前主图相对 URL（无图时省略 / null） */
  imageUrl?: string | null
  /** 当前展示图片（后台含完整元数据） */
  images: AdminProductImage[]
  highlights: string[]
  demoNote?: string | null
  isActive: boolean
  sortOrder: number
  skus: ProductSku[]
}

/** POST /admin/products（默认保存为下架草稿） */
export interface ProductCreatePayload {
  name: string
  slug?: string
  categoryId: string
  tagline?: string
  description: string
  story?: string
  ingredients?: string[]
  allergens?: string[]
  storage?: string
  shelfLife?: string
  leadTimeDays?: number
  badge?: string | null
  highlights?: string[]
  channels: Channel[]
  sortOrder?: number
  demoNote?: string | null
  skus?: SkuCreatePayload[]
}

/** PATCH /admin/products/{productId}：只提交发生变化的字段，badge / demoNote 清空传 null */
export interface ProductUpdatePayload {
  name?: string
  categoryId?: string
  tagline?: string
  description?: string
  story?: string
  ingredients?: string[]
  allergens?: string[]
  storage?: string
  shelfLife?: string
  leadTimeDays?: number
  badge?: string | null
  isActive?: boolean
  channels?: Channel[]
  highlights?: string[]
  sortOrder?: number
  demoNote?: string | null
}
